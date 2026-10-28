begin;
-- Las peticiones de pg_net quedan en net.http_request_queue y solo salen tras el
-- commit: con el rollback final no se envía nada.
select set_config('qa.s_a', gen_random_uuid()::text, true);
select set_config('qa.s_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.s_a')::uuid, current_setting('qa.s_a') || '@example.invalid', '{"first_name":"Sync","last_name":"A","job_title":"Ventas","organization_name":"QA Sync A","organization_nit":"999990000001901"}'),
  (current_setting('qa.s_b')::uuid, current_setting('qa.s_b') || '@example.invalid', '{"first_name":"Sync","last_name":"B","job_title":"Ventas","organization_name":"QA Sync B","organization_nit":"999990000001902"}');
select set_config('qa.s_org', (select organization_id::text from public.profiles where id = current_setting('qa.s_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.s_org')::uuid, role = 'sales' where id = current_setting('qa.s_b')::uuid;

-- Peticiones encoladas para una tarea (cuerpo JSON).
create function pg_temp.queued(task_title text) returns table (body jsonb, headers jsonb) language sql as $$
  select convert_from(q.body, 'UTF8')::jsonb, q.headers from net.http_request_queue q
  where convert_from(q.body, 'UTF8')::jsonb -> 'record' ->> 'title' = task_title
$$;

-- Sin los secretos en Vault no se encola nada (solo se comprueba si el proyecto aún no los tiene).
do $$
declare
  configured boolean := exists (select 1 from vault.secrets where name in ('google_calendar_sync_url', 'google_calendar_sync_secret'));
begin
  if not configured then
    insert into public.tasks(organization_id, title, task_type_id, due_at, created_by)
    select current_setting('qa.s_org')::uuid, 'Sin secretos', id, now() + interval '1 day', current_setting('qa.s_a')::uuid
    from public.task_types where organization_id = current_setting('qa.s_org')::uuid and system_key = 'call';
    if exists (select 1 from pg_temp.queued('Sin secretos')) then raise exception 'Se encoló sin secretos en Vault'; end if;
    perform vault.create_secret('https://qa.invalid/functions/v1/google-calendar-sync', 'google_calendar_sync_url');
    perform vault.create_secret('secreto-de-prueba', 'google_calendar_sync_secret');
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.s_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.tasks(organization_id, title, description, task_type_id, due_at, created_by)
select current_setting('qa.s_org')::uuid, 'Llamar a Ana', 'Confirmar visita', id, '2026-11-03 15:00:00+00', current_setting('qa.s_a')::uuid
from public.task_types where system_key = 'call';
-- Dos responsables en una sola sentencia: una sola petición.
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.s_org')::uuid, (select id from public.tasks where title = 'Llamar a Ana'), u.id, current_setting('qa.s_a')::uuid
from (values (current_setting('qa.s_a')::uuid), (current_setting('qa.s_b')::uuid)) as u(id);
reset role;

do $$
declare
  first record;
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'google_calendar_sync_secret');
begin
  -- Sin responsables al crearla, el INSERT no envía nada (llegaría vacío y competiría con el de responsables).
  if (select count(*) from pg_temp.queued('Llamar a Ana') where body ->> 'type' = 'INSERT') <> 0 then raise exception 'El INSERT sin responsables encoló una petición'; end if;
  if (select count(*) from pg_temp.queued('Llamar a Ana') where body ->> 'type' = 'ASSIGNEE') <> 1 then raise exception 'Asignar a dos usuarios no encoló exactamente una petición'; end if;
  select * into first from pg_temp.queued('Llamar a Ana') where body ->> 'type' = 'ASSIGNEE';
  if first.body -> 'record' ->> 'id' <> (select id::text from public.tasks where title = 'Llamar a Ana')
    or first.body -> 'record' ->> 'description' <> 'Confirmar visita'
    or (first.body -> 'record' ->> 'due_at')::timestamptz <> '2026-11-03 15:00:00+00' then
    raise exception 'Payload incompleto: %', first.body;
  end if;
  if first.headers ->> 'x-sync-secret' is distinct from secret then raise exception 'Falta el secreto compartido'; end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.s_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- Marcar una parte recalcula el progreso (UPDATE de tasks) pero no cambia el evento.
update public.task_assignees set is_completed = true
where task_id = (select id from public.tasks where title = 'Llamar a Ana') and user_id = current_setting('qa.s_a')::uuid;
-- Guardar sin cambios tampoco envía nada.
update public.tasks set title = 'Llamar a Ana' where title = 'Llamar a Ana';
reset role;
do $$
begin
  if (select count(*) from pg_temp.queued('Llamar a Ana') where body ->> 'type' = 'UPDATE') <> 0 then
    raise exception 'Se encoló un UPDATE sin cambios en el evento';
  end if;
end;
$$;

set local role authenticated;
update public.tasks set title = 'Llamar a Ana (reprogramada)', due_at = '2026-11-04 15:00:00+00' where title = 'Llamar a Ana';
reset role;
do $$
begin
  if (select count(*) from pg_temp.queued('Llamar a Ana (reprogramada)') where body ->> 'type' = 'UPDATE'
      and (body -> 'record' ->> 'due_at')::timestamptz = '2026-11-04 15:00:00+00') <> 1 then
    raise exception 'Cambiar título y fecha no encoló el UPDATE';
  end if;
end;
$$;

-- El cliente no ve los eventos sincronizados.
set local role authenticated;
do $$
begin
  perform 1 from public.task_calendar_events;
  raise exception 'El cliente leyó task_calendar_events';
exception when insufficient_privilege then null;
end;
$$;
reset role;
-- Una tarea sin responsables no envía nada al editarla.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.s_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.tasks(organization_id, title, task_type_id, due_at, created_by)
select current_setting('qa.s_org')::uuid, 'Sin responsables', id, now() + interval '1 day', current_setting('qa.s_a')::uuid
from public.task_types where system_key = 'call';
update public.tasks set due_at = now() + interval '2 days' where title = 'Sin responsables';
reset role;
do $$
begin
  if exists (select 1 from pg_temp.queued('Sin responsables')) then raise exception 'Se encoló una tarea sin responsables'; end if;
end;
$$;

-- Bloqueo por tarea y responsable: una sola ejecución a la vez; las demás marcan el evento para repetir.
set local role service_role;
do $$
declare
  v_task uuid := (select id from public.tasks where title = 'Llamar a Ana (reprogramada)');
  first record;
  second record;
begin
  select * into first from public.claim_task_calendar_event(v_task, current_setting('qa.s_a')::uuid);
  if not first.acquired then raise exception 'La primera ejecución no tomó el bloqueo'; end if;
  select * into second from public.claim_task_calendar_event(v_task, current_setting('qa.s_a')::uuid);
  if second.acquired then raise exception 'Dos ejecuciones tomaron el mismo bloqueo'; end if;
  if not (select dirty from public.task_calendar_events where id = first.id) then raise exception 'La segunda ejecución no dejó la marca'; end if;
  -- Con la marca, soltar pide otra ronda y guarda el evento.
  if public.release_task_calendar_event(first.id, 'evento1', now()) then raise exception 'Se soltó el bloqueo con cambios pendientes'; end if;
  if (select google_event_id from public.task_calendar_events where id = first.id) <> 'evento1' then raise exception 'No se guardó el id del evento'; end if;
  if not public.release_task_calendar_event(first.id, null, now()) then raise exception 'No se soltó el bloqueo sin cambios'; end if;
  if (select locked_until from public.task_calendar_events where id = first.id) is not null then raise exception 'El bloqueo quedó tomado'; end if;
  -- Ids de evento: hasta 1024 caracteres del alfabeto de Google (antes el check rechazaba cualquiera).
  update public.task_calendar_events set google_event_id = repeat('a', 1024) where id = first.id;
  begin
    update public.task_calendar_events set google_event_id = repeat('a', 1025) where id = first.id;
    raise exception 'Se aceptó un id de evento demasiado largo';
  exception when check_violation then null;
  end;
  begin
    update public.task_calendar_events set google_event_id = 'id con espacios' where id = first.id;
    raise exception 'Se aceptó un id de evento inválido';
  exception when check_violation then null;
  end;
  -- Otro responsable tiene su propio bloqueo; abandonar lo suelta sin guardar.
  select * into second from public.claim_task_calendar_event(v_task, current_setting('qa.s_b')::uuid);
  if not second.acquired then raise exception 'El bloqueo de un responsable afectó al otro'; end if;
  perform public.abandon_task_calendar_event(second.id);
  if not (select acquired from public.claim_task_calendar_event(v_task, current_setting('qa.s_b')::uuid)) then raise exception 'Abandonar no soltó el bloqueo'; end if;
end;
$$;
reset role;

-- El cliente no puede tomar ni soltar bloqueos.
set local role authenticated;
do $$
begin
  perform public.claim_task_calendar_event(gen_random_uuid(), gen_random_uuid());
  raise exception 'El cliente tomó un bloqueo';
exception when insufficient_privilege then null;
end;
$$;
reset role;
select 'PASS: triggers de tareas y responsables encolan el payload y el bloqueo evita sincronizaciones dobles' as result;
rollback;
