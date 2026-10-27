begin;

-- pg_net envía peticiones HTTP desde la base de forma asíncrona: la petición
-- sale después del commit y nunca bloquea ni revierte el guardado de la tarea.
create extension if not exists pg_net with schema extensions;

-- ─── Evento de Google de cada tarea por responsable ───────────────────────────
-- Permite actualizar (PATCH) el evento en vez de crear uno nuevo en cada cambio,
-- y descartar payloads que lleguen fuera de orden (synced_task_updated_at).
-- Solo la escribe la función google-calendar-sync; el cliente no tiene permisos.
create table public.task_calendar_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  user_id uuid not null,
  google_event_id text not null check (google_event_id ~ '^[A-Za-z0-9_-]{1,1024}$'),
  synced_task_updated_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id),
  unique (task_id, user_id)
);
create trigger task_calendar_events_updated_at before update on public.task_calendar_events
  for each row execute function oblicua_private.touch_updated_at();
alter table public.task_calendar_events enable row level security;
revoke all on public.task_calendar_events from public, anon, authenticated, service_role;
grant select, insert, update on public.task_calendar_events to service_role;

-- ─── Envío del payload a la Edge Function ─────────────────────────────────────
-- La URL y el secreto compartido viven en Supabase Vault (no en el código):
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/google-calendar-sync', 'google_calendar_sync_url');
--   select vault.create_secret('<mismo valor que GOOGLE_CALENDAR_SYNC_SECRET>', 'google_calendar_sync_secret');
-- Sin esos secretos no se envía nada: las tareas se guardan igual.
create function oblicua_private.send_task_to_calendar_sync(task public.tasks, event text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sync_url text;
  sync_secret text;
begin
  select decrypted_secret into sync_url from vault.decrypted_secrets where name = 'google_calendar_sync_url';
  select decrypted_secret into sync_secret from vault.decrypted_secrets where name = 'google_calendar_sync_secret';
  if sync_url is null or sync_secret is null then return; end if;
  perform net.http_post(
    url := sync_url,
    body := jsonb_build_object(
      'type', event,
      'table', 'tasks',
      'record', jsonb_build_object(
        'id', task.id, 'organization_id', task.organization_id, 'title', task.title,
        'description', task.description, 'due_at', task.due_at,
        'updated_at', task.updated_at, 'deleted_at', task.deleted_at
      )
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', sync_secret),
    timeout_milliseconds := 10000
  );
exception when others then
  -- Una falla de la sincronización nunca impide guardar la tarea.
  raise warning 'google-calendar-sync: no se encoló la petición (%)', sqlerrm;
end;
$$;
revoke all on function oblicua_private.send_task_to_calendar_sync(public.tasks, text) from public, anon, authenticated;

create function oblicua_private.notify_task_calendar_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform oblicua_private.send_task_to_calendar_sync(new, tg_op);
  return null;
end;
$$;
revoke all on function oblicua_private.notify_task_calendar_sync() from public, anon, authenticated;

-- INSERT y UPDATE de tareas, solo cuando cambia lo que se ve en el evento: el
-- recálculo del progreso (que también actualiza la fila) no dispara peticiones.
create trigger tasks_google_calendar_insert after insert on public.tasks
  for each row execute function oblicua_private.notify_task_calendar_sync();
create trigger tasks_google_calendar_update after update of title, description, due_at on public.tasks
  for each row
  when ((old.title, old.description, old.due_at) is distinct from (new.title, new.description, new.due_at))
  execute function oblicua_private.notify_task_calendar_sync();

-- Los responsables se guardan después de crear la tarea: al asignar a alguien
-- se reenvía la tarea para que el nuevo responsable reciba su evento. Es por
-- sentencia: asignar a varios a la vez envía una sola petición por tarea.
create function oblicua_private.notify_assignee_calendar_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  task public.tasks;
begin
  for task in select t.* from public.tasks t where t.id in (select distinct task_id from added) loop
    perform oblicua_private.send_task_to_calendar_sync(task, 'ASSIGNEE');
  end loop;
  return null;
end;
$$;
revoke all on function oblicua_private.notify_assignee_calendar_sync() from public, anon, authenticated;
create trigger task_assignees_google_calendar after insert on public.task_assignees
  referencing new table as added
  for each statement execute function oblicua_private.notify_assignee_calendar_sync();

commit;
