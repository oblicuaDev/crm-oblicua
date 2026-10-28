begin;

-- ─── Una sola ejecución por tarea y responsable ───────────────────────────────
-- google-calendar-sync toma un bloqueo con vencimiento (locked_until) antes de
-- tocar el evento de un responsable. Si otra ejecución lo tiene, solo marca
-- `dirty` y termina: quien tiene el bloqueo repite con los datos más recientes.
-- Varias ediciones seguidas terminan en una sola actualización del evento.
alter table public.task_calendar_events
  alter column google_event_id drop not null,
  alter column synced_task_updated_at drop not null,
  add column locked_until timestamptz,
  add column dirty boolean not null default false;

-- Toma el bloqueo (crea la fila la primera vez). acquired = false si otra
-- ejecución lo tiene; en ese caso queda marcada para repetir.
create function public.claim_task_calendar_event(p_task uuid, p_user uuid)
returns table (id uuid, google_event_id text, synced_task_updated_at timestamptz, acquired boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  claimed public.task_calendar_events;
begin
  insert into public.task_calendar_events as e (organization_id, task_id, user_id, locked_until)
  select t.organization_id, t.id, p_user, now() + interval '2 minutes' from public.tasks t where t.id = p_task
  on conflict (task_id, user_id) do nothing
  returning e.* into claimed;
  if claimed.id is null then
    update public.task_calendar_events e set locked_until = now() + interval '2 minutes', dirty = false
    where e.task_id = p_task and e.user_id = p_user and (e.locked_until is null or e.locked_until < now())
    returning e.* into claimed;
  end if;
  if claimed.id is not null then
    return query select claimed.id, claimed.google_event_id, claimed.synced_task_updated_at, true;
    return;
  end if;
  update public.task_calendar_events e set dirty = true where e.task_id = p_task and e.user_id = p_user;
  return query select null::uuid, null::text, null::timestamptz, false;
end;
$$;

-- Guarda el resultado y suelta el bloqueo. Devuelve false si mientras tanto
-- llegó otro cambio (dirty): el bloqueo se renueva y quien llama debe repetir.
create function public.release_task_calendar_event(p_id uuid, p_google_event_id text, p_synced_task_updated_at timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.task_calendar_events e
  set google_event_id = coalesce(p_google_event_id, e.google_event_id),
    synced_task_updated_at = coalesce(p_synced_task_updated_at, e.synced_task_updated_at),
    locked_until = null
  where e.id = p_id and not e.dirty;
  if found then return true; end if;
  update public.task_calendar_events e
  set google_event_id = coalesce(p_google_event_id, e.google_event_id),
    synced_task_updated_at = coalesce(p_synced_task_updated_at, e.synced_task_updated_at),
    dirty = false, locked_until = now() + interval '2 minutes'
  where e.id = p_id;
  return false;
end;
$$;

-- Suelta el bloqueo sin guardar nada (si falló la llamada a Google).
create function public.abandon_task_calendar_event(p_id uuid)
returns void
language sql security definer set search_path = '' as $$
  update public.task_calendar_events set locked_until = null where id = p_id
$$;

revoke all on function public.claim_task_calendar_event(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_task_calendar_event(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.abandon_task_calendar_event(uuid) from public, anon, authenticated;
grant execute on function public.claim_task_calendar_event(uuid, uuid) to service_role;
grant execute on function public.release_task_calendar_event(uuid, text, timestamptz) to service_role;
grant execute on function public.abandon_task_calendar_event(uuid) to service_role;

-- ─── Sin responsables no hay nada que enviar ──────────────────────────────────
-- La interfaz crea la tarea y después sus responsables: el envío del INSERT
-- llegaba sin responsables y competía con el de task_assignees. Ahora la tarea
-- solo se envía desde tasks si ya tiene responsables.
create or replace function oblicua_private.notify_task_calendar_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.task_assignees where task_id = new.id and deleted_at is null) then
    perform oblicua_private.send_task_to_calendar_sync(new, tg_op);
  end if;
  return null;
end;
$$;

commit;
