begin;

-- pg_cron evalúa los vencimientos cada 5 minutos (ningún trigger se dispara
-- solo porque pasa el tiempo). pg_net ya está habilitado por la sincronización
-- con Google Calendar.
create extension if not exists pg_cron with schema pg_catalog;

-- ─── Bandeja de salida de avisos de tareas ────────────────────────────────────
-- Los triggers y el cron no envían correos: escriben aquí y la Edge Function
-- task-notifications los envía. Así un aviso nunca se manda dos veces
-- (dedupe_key único) y los envíos fallidos se reintentan en la siguiente pasada.
-- Sin permisos para el cliente; solo la función (service_role) la procesa.
create table public.task_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  user_id uuid not null,
  -- assigned: te asignaron la tarea; due_soon: la tarea está por vencer.
  kind text not null check (kind in ('assigned', 'due_soon')),
  -- assigned:<id de la asignación> o due_soon:<tarea>:<usuario>:<vencimiento>.
  dedupe_key text not null unique,
  -- Quien asignó (solo en assigned).
  actor_id uuid references auth.users(id),
  -- Vencimiento avisado (solo en due_soon): si la tarea se reprograma, el aviso viejo se descarta.
  due_at timestamptz,
  recipient_email text not null check (recipient_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 1000),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id),
  check ((kind = 'due_soon') = (due_at is not null)),
  check ((status = 'sent') = (sent_at is not null))
);
create index task_notifications_pending_idx on public.task_notifications(next_attempt_at)
  where status in ('pending', 'failed', 'sending');
create index task_notifications_task_idx on public.task_notifications(task_id, user_id);
create trigger task_notifications_updated_at before update on public.task_notifications
  for each row execute function oblicua_private.touch_updated_at();
alter table public.task_notifications enable row level security;
revoke all on public.task_notifications from public, anon, authenticated, service_role;
grant select on public.task_notifications to service_role;

-- Tareas por hacer con fecha: lo que recorre el cron de vencimientos.
create index tasks_pending_due_idx on public.tasks(due_at) where deleted_at is null and status = 'todo' and due_at is not null;

-- ─── Petición a la Edge Function ──────────────────────────────────────────────
-- URL y secreto en Supabase Vault (no en el código):
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/task-notifications', 'task_notifications_url');
--   select vault.create_secret('<mismo valor que TASK_NOTIFICATIONS_SECRET>', 'task_notifications_secret');
-- Sin ellos no se llama a la función; los avisos quedan pendientes en la bandeja.
create function oblicua_private.request_task_notifications()
returns void language plpgsql security definer set search_path = '' as $$
declare
  notify_url text;
  notify_secret text;
begin
  select decrypted_secret into notify_url from vault.decrypted_secrets where name = 'task_notifications_url';
  select decrypted_secret into notify_secret from vault.decrypted_secrets where name = 'task_notifications_secret';
  if notify_url is null or notify_secret is null then return; end if;
  perform net.http_post(
    url := notify_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notifications-secret', notify_secret),
    timeout_milliseconds := 10000
  );
exception when others then
  -- Un problema al pedir el envío nunca impide guardar la tarea; el cron reintenta.
  raise warning 'task-notifications: no se encoló la petición (%)', sqlerrm;
end;
$$;
revoke all on function oblicua_private.request_task_notifications() from public, anon, authenticated;

-- ─── 1. Aviso de asignación ───────────────────────────────────────────────────
-- Al asignar a alguien distinto de quien hace la asignación (created_by, que la
-- RLS exige igual a auth.uid()). Asignarse a uno mismo no envía correo.
create function oblicua_private.enqueue_task_assignment_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is distinct from new.created_by then
    insert into public.task_notifications(organization_id, task_id, user_id, kind, dedupe_key, actor_id, recipient_email)
    select new.organization_id, new.task_id, new.user_id, 'assigned', 'assigned:' || new.id, new.created_by, u.email
    from auth.users u where u.id = new.user_id and u.email is not null
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.enqueue_task_assignment_notification() from public, anon, authenticated;
create trigger task_assignees_enqueue_notification after insert on public.task_assignees
  for each row execute function oblicua_private.enqueue_task_assignment_notification();

-- Una sola petición por sentencia (asignar a varios a la vez) y solo si hay a quién avisar.
create function oblicua_private.request_assignment_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from added where user_id is distinct from created_by) then
    perform oblicua_private.request_task_notifications();
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.request_assignment_notifications() from public, anon, authenticated;
create trigger task_assignees_request_notifications after insert on public.task_assignees
  referencing new table as added
  for each statement execute function oblicua_private.request_assignment_notifications();

-- ─── 2. Aviso de vencimiento ──────────────────────────────────────────────────
-- Un aviso por responsable que aún no completó su parte, cuando la tarea por
-- hacer vence dentro de p_lead (por defecto 1 hora). Si se reprograma, la nueva
-- fecha genera un aviso nuevo; la misma fecha nunca se avisa dos veces.
create function oblicua_private.enqueue_task_due_reminders(p_lead interval default interval '1 hour')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  insert into public.task_notifications(organization_id, task_id, user_id, kind, dedupe_key, due_at, recipient_email)
  select t.organization_id, t.id, a.user_id, 'due_soon',
    'due_soon:' || t.id || ':' || a.user_id || ':' || extract(epoch from t.due_at)::bigint, t.due_at, u.email
  from public.tasks t
  join public.organizations o on o.id = t.organization_id and o.deleted_at is null
  join public.task_assignees a on a.task_id = t.id and a.deleted_at is null and not a.is_completed
  join public.profiles p on p.id = a.user_id and p.deleted_at is null
  join auth.users u on u.id = a.user_id and u.email is not null
  where t.deleted_at is null and t.status = 'todo' and t.due_at is not null
    and t.due_at > now() and t.due_at <= now() + p_lead
  on conflict (dedupe_key) do nothing;
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function oblicua_private.enqueue_task_due_reminders(interval) from public, anon, authenticated;

-- Cada 5 minutos: encola los vencimientos próximos y pide el envío (que también
-- reintenta los fallidos). cron.schedule con el mismo nombre reemplaza el trabajo.
select cron.schedule(
  'task-notifications',
  '*/5 * * * *',
  $$select oblicua_private.enqueue_task_due_reminders(); select oblicua_private.request_task_notifications();$$
);

-- ─── Procesamiento (solo service_role, desde la Edge Function) ────────────────
-- Reserva hasta p_limit avisos: pendientes, fallidos con reintentos disponibles
-- (máx. 5) o reservados hace más de 5 minutos por una ejecución que no terminó.
-- SKIP LOCKED: dos ejecuciones simultáneas nunca reciben el mismo aviso.
create function public.claim_task_notifications(p_limit integer default 20)
returns setof public.task_notifications
language sql security definer set search_path = '' as $$
  update public.task_notifications n
  set status = 'sending', attempts = n.attempts + 1, locked_until = now() + interval '5 minutes'
  where n.id in (
    select q.id from public.task_notifications q
    where (q.status in ('pending', 'failed') and q.attempts < 5 and q.next_attempt_at <= now())
      or (q.status = 'sending' and q.locked_until < now())
    order by q.created_at
    limit greatest(1, least(p_limit, 100))
    for update skip locked
  )
  returning n.*
$$;

-- Cierra un aviso reservado: enviado, descartado (ya no aplica) o fallido (se
-- reintenta más tarde, con espera creciente).
create function public.complete_task_notification(p_id uuid, p_status text, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'skipped', 'failed') then raise exception 'Estado de aviso inválido'; end if;
  update public.task_notifications n
  set status = p_status,
    sent_at = case when p_status = 'sent' then now() end,
    last_error = left(p_error, 1000),
    locked_until = null,
    next_attempt_at = case when p_status = 'failed' then now() + n.attempts * interval '10 minutes' else n.next_attempt_at end
  where n.id = p_id and n.status = 'sending';
end;
$$;

revoke all on function public.claim_task_notifications(integer) from public, anon, authenticated;
revoke all on function public.complete_task_notification(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_task_notifications(integer) to service_role;
grant execute on function public.complete_task_notification(uuid, text, text) to service_role;

commit;
