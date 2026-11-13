begin;

-- ─── Recordatorio de citas un día antes ───────────────────────────────────────
-- Como en HubSpot: una tarea de cita conserva como vencimiento la fecha real de
-- la cita y, un día antes, su responsable recibe un recordatorio para confirmar
-- la asistencia del cliente. Llega por dos vías:
--   · la campana del CRM (public.notifications, kind = 'task_reminder');
--   · un correo (public.task_notifications, kind = 'day_before'), que envía la
--     Edge Function task-notifications igual que los demás avisos de tareas.
-- Es cita toda tarea de tipo «Reunión» (system_key = 'meeting') o de un tipo cuyo
-- nombre contenga «cita». El aviso de 1 hora antes (due_soon) sigue igual.

-- 1. Campana: recordatorios de tareas.
alter table public.notifications add column task_id uuid references public.tasks(id) on delete cascade;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('mention', 'task_reminder'));
alter table public.notifications add constraint notifications_task_reminder_check check ((kind = 'task_reminder') = (task_id is not null));
create index notifications_task_idx on public.notifications(task_id) where task_id is not null;

-- 2. Correo: nuevo tipo de aviso con su fecha de vencimiento.
alter table public.task_notifications drop constraint task_notifications_kind_check;
alter table public.task_notifications add constraint task_notifications_kind_check
  check (kind in ('assigned', 'due_soon', 'day_before'));
do $$
declare
  v_name text;
begin
  -- La regla «due_at solo en due_soon» no tiene nombre propio: se busca por su definición.
  for v_name in
    select conname from pg_constraint
    where conrelid = 'public.task_notifications'::regclass and contype = 'c'
      and conname <> 'task_notifications_kind_check'
      and pg_get_constraintdef(oid) like '%due_soon%' and pg_get_constraintdef(oid) like '%due_at%'
  loop
    execute format('alter table public.task_notifications drop constraint %I', v_name);
  end loop;
end;
$$;
alter table public.task_notifications add constraint task_notifications_due_at_check
  check ((kind in ('due_soon', 'day_before')) = (due_at is not null));

-- 3. Qué tareas son citas.
create function oblicua_private.is_appointment_type(p_type_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.task_types tt
    where tt.id = p_type_id and (tt.system_key = 'meeting' or lower(tt.name) like '%cita%')
  )
$$;
revoke all on function oblicua_private.is_appointment_type(uuid) from public, anon, authenticated;

-- 4. Encola los recordatorios: un aviso por responsable que aún no completó su
-- parte, cuando la cita entra en las próximas 24 horas. No se avisa si la tarea
-- se creó con menos de un día de anticipación (ya está fresca) ni si faltan menos
-- de 1 hora (para eso está due_soon). Si la cita se reprograma, la nueva fecha
-- genera un recordatorio nuevo; la misma fecha nunca se recuerda dos veces.
create function oblicua_private.enqueue_appointment_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  with candidates as (
    select t.organization_id, t.id as task_id, t.title, t.due_at, a.user_id, u.email,
      (select tc.contact_id from public.task_contacts tc
        where tc.task_id = t.id and tc.deleted_at is null order by tc.created_at limit 1) as contact_id
    from public.tasks t
    join public.organizations o on o.id = t.organization_id and o.deleted_at is null
    join public.task_assignees a on a.task_id = t.id and a.deleted_at is null and not a.is_completed
    join public.profiles p on p.id = a.user_id and p.organization_id = t.organization_id and p.deleted_at is null
    join auth.users u on u.id = a.user_id and u.email is not null
    where t.deleted_at is null and t.status = 'todo' and t.due_at is not null
      and t.due_at > now() + interval '1 hour' and t.due_at <= now() + interval '1 day'
      and t.created_at <= t.due_at - interval '1 day'
      and oblicua_private.is_appointment_type(t.task_type_id)
  ), emails as (
    insert into public.task_notifications(organization_id, task_id, user_id, kind, dedupe_key, due_at, recipient_email)
    select c.organization_id, c.task_id, c.user_id, 'day_before',
      'day_before:' || c.task_id || ':' || c.user_id || ':' || extract(epoch from c.due_at)::bigint, c.due_at, c.email
    from candidates c
    on conflict (dedupe_key) do nothing
    returning task_id, user_id
  )
  insert into public.notifications(organization_id, user_id, actor_id, kind, task_id, object_type, object_id, excerpt)
  select c.organization_id, c.user_id, null, 'task_reminder', c.task_id,
    case when c.contact_id is not null then 'contact' end, c.contact_id,
    -- Título y hora de la cita (hora de Colombia), para la lista de la campana.
    left(c.title, 200) || ' · ' || to_char(c.due_at at time zone 'America/Bogota', 'DD/MM/YYYY HH12:MI')
      || case when extract(hour from c.due_at at time zone 'America/Bogota') < 12 then ' a. m.' else ' p. m.' end
  from candidates c
  join emails e on e.task_id = c.task_id and e.user_id = c.user_id;
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function oblicua_private.enqueue_appointment_reminders() from public, anon, authenticated;

-- 5. El mismo trabajo de cada 5 minutos también encola los recordatorios de citas.
select cron.schedule(
  'task-notifications',
  '*/5 * * * *',
  $$select oblicua_private.enqueue_task_due_reminders(); select oblicua_private.enqueue_appointment_reminders(); select oblicua_private.request_task_notifications();$$
);

commit;
