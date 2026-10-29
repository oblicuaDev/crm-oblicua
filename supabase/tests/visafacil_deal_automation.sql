begin;
-- Automatización de negocios (20261110090000): el trigger encola solo cambios de
-- etapa en cuentas con la automatización activa, y apply_deal_automation aplica
-- cada rama en una transacción, una sola vez. Las peticiones de pg_net solo
-- salen tras el commit: con el rollback final no se envía nada.
select set_config('qa.v_a', gen_random_uuid()::text, true);
select set_config('qa.v_b', gen_random_uuid()::text, true);
select set_config('qa.v_x', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.v_a')::uuid, current_setting('qa.v_a') || '@example.invalid', '{"first_name":"Auto","last_name":"A","job_title":"Gerente","organization_name":"QA Automatización","organization_nit":"999990000002101"}'),
  (current_setting('qa.v_b')::uuid, current_setting('qa.v_b') || '@example.invalid', '{"first_name":"Auto","last_name":"B","job_title":"Asesor","organization_name":"QA Automatización B","organization_nit":"999990000002102"}'),
  (current_setting('qa.v_x')::uuid, current_setting('qa.v_x') || '@example.invalid', '{"first_name":"Auto","last_name":"X","job_title":"Ventas","organization_name":"QA Automatización X","organization_nit":"999990000002103"}');
select set_config('qa.v_org', (select organization_id::text from public.profiles where id = current_setting('qa.v_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.v_org')::uuid, role = 'sales' where id = current_setting('qa.v_b')::uuid;

-- Sin los secretos en Vault no hay a dónde enviar: se crean solo si el proyecto aún no los tiene.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'visafacil_deal_automation_url') then
    perform vault.create_secret('https://qa.invalid/functions/v1/visafacil-deal-automation', 'visafacil_deal_automation_url');
  end if;
  if not exists (select 1 from vault.secrets where name = 'visafacil_deal_automation_secret') then
    perform vault.create_secret('secreto-de-prueba', 'visafacil_deal_automation_secret');
  end if;
end;
$$;

-- Peticiones encoladas para la automatización que mencionan un negocio.
create function pg_temp.requests(p_deal uuid) returns table (body jsonb, headers jsonb) language sql as $$
  select convert_from(q.body, 'UTF8')::jsonb, q.headers from net.http_request_queue q
  where q.headers ? 'x-automation-secret'
    and exists (select 1 from jsonb_array_elements(convert_from(q.body, 'UTF8')::jsonb -> 'runs') r where r -> 'record' ->> 'id' = p_deal::text)
$$;
create function pg_temp.runs(p_deal_name text) returns bigint language sql as $$
  select count(*) from public.deal_automation_runs r join public.deals d on d.id = r.deal_id
  where d.organization_id = current_setting('qa.v_org')::uuid and d.name = p_deal_name
$$;

-- Configuración de la cuenta: pipeline con las etapas del escenario, campos de contacto y un negocio con contacto.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.v_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.v_org')::uuid, 'Visas', current_setting('qa.v_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, created_by)
select current_setting('qa.v_org')::uuid, p.id, s.name, s.pos, current_setting('qa.v_a')::uuid
from public.pipelines p, (values ('Asesoría inicial', 0), ('Documentos', 1), ('Visa Negada / Cancelado', 2), ('Asesoría reapertura', 3)) as s(name, pos)
where p.organization_id = current_setting('qa.v_org')::uuid and p.name = 'Visas';
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values
  (current_setting('qa.v_org')::uuid, 'contact', 'motivo_de_proxima_llamada', 'Motivo de próxima llamada', 'text', current_setting('qa.v_a')::uuid),
  (current_setting('qa.v_org')::uuid, 'contact', 'fecha_de_proxima_llamada', 'Fecha de próxima llamada', 'date', current_setting('qa.v_a')::uuid);
insert into public.contacts(organization_id, first_name, last_name, email, phone, owner_id, created_by)
values (current_setting('qa.v_org')::uuid, 'Ana', 'Viajera', 'ana.viajera@example.invalid', '3000000000', current_setting('qa.v_a')::uuid, current_setting('qa.v_a')::uuid);
-- El responsable del negocio es B (asesor); quien lo mueve es A.
insert into public.deals(organization_id, name, pipeline_id, stage_id, owner_id, created_by)
select current_setting('qa.v_org')::uuid, d.name, s.pipeline_id, s.id, current_setting('qa.v_b')::uuid, current_setting('qa.v_a')::uuid
from public.pipeline_stages s, (values ('Visa Ana'), ('Visa Lote 1'), ('Visa Lote 2')) as d(name)
where s.organization_id = current_setting('qa.v_org')::uuid and s.name = 'Asesoría inicial';
insert into public.deal_contacts(organization_id, deal_id, contact_id, created_by)
select current_setting('qa.v_org')::uuid, d.id, c.id, current_setting('qa.v_a')::uuid
from public.deals d, public.contacts c
where d.organization_id = current_setting('qa.v_org')::uuid and d.name = 'Visa Ana' and c.email = 'ana.viajera@example.invalid';

-- Automatización desactivada (sin fila): mover el negocio no encola nada.
update public.deals set stage_id = (select id from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Documentos')
where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Ana';
reset role;
do $$
begin
  if pg_temp.runs('Visa Ana') <> 0 then raise exception 'Se encoló sin la automatización activa'; end if;
end;
$$;

insert into public.organization_automations(organization_id, automation_key, enabled, config)
values (current_setting('qa.v_org')::uuid, 'visafacil_deal_automation', true, '{"reopen_stage":"Asesoría reapertura","cancelled_stage":"Visa Negada / Cancelado","contact_reason_field":"motivo_de_proxima_llamada","contact_date_field":"fecha_de_proxima_llamada","premium_field":null,"follow_up_days":3}');

set local role authenticated;
-- Cambios que no son de etapa: nada.
update public.deals set name = 'Visa Ana', amount = 100 where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Ana';
-- Cambio de etapa: una ejecución con el autor y una petición con el secreto.
update public.deals set stage_id = (select id from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Asesoría inicial')
where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Ana';
-- Dos negocios en una sentencia: dos ejecuciones, una sola petición.
update public.deals set stage_id = (select id from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Documentos')
where organization_id = current_setting('qa.v_org')::uuid and name like 'Visa Lote %';
reset role;

do $$
declare
  v_deal uuid := (select id from public.deals where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Ana');
  run public.deal_automation_runs;
  request record;
begin
  if pg_temp.runs('Visa Ana') <> 1 then raise exception 'Esperaba una ejecución para Visa Ana, hay %', pg_temp.runs('Visa Ana'); end if;
  select * into run from public.deal_automation_runs where deal_id = v_deal;
  if run.status <> 'pending' or run.actor_id <> current_setting('qa.v_a')::uuid
    or run.to_stage_id <> (select id from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Asesoría inicial')
    or run.from_stage_id <> (select id from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Documentos') then
    raise exception 'Ejecución inesperada: %', to_jsonb(run);
  end if;
  if (select count(*) from pg_temp.requests(v_deal)) <> 1 then raise exception 'El cambio de etapa no encoló exactamente una petición'; end if;
  select * into request from pg_temp.requests(v_deal);
  if request.headers ->> 'x-automation-secret' is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'visafacil_deal_automation_secret')
    or request.body -> 'runs' -> 0 ->> 'run_id' <> run.id::text
    or request.body -> 'runs' -> 0 -> 'old_record' ->> 'stage_id' <> run.from_stage_id::text then
    raise exception 'Payload incompleto: %', request.body;
  end if;
  if pg_temp.runs('Visa Lote 1') <> 1 or pg_temp.runs('Visa Lote 2') <> 1 then raise exception 'El lote no encoló una ejecución por negocio'; end if;
  if (select jsonb_array_length(body -> 'runs') from pg_temp.requests((select id from public.deals where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Lote 1'))) <> 2 then
    raise exception 'El lote no salió en una sola petición';
  end if;
end;
$$;

-- Reserva: una sola ejecución a la vez recibe cada fila.
set local role service_role;
do $$
declare
  v_run uuid := (select r.id from public.deal_automation_runs r join public.deals d on d.id = r.deal_id where d.name = 'Visa Ana' and d.organization_id = current_setting('qa.v_org')::uuid);
begin
  if (select count(*) from public.claim_deal_automation_runs(array[v_run])) <> 1 then raise exception 'No se reservó la ejecución'; end if;
  if (select count(*) from public.claim_deal_automation_runs(array[v_run])) <> 0 then raise exception 'Se reservó dos veces la misma ejecución'; end if;
end;
$$;

-- Rama A: próxima llamada en el contacto y tarea del responsable, en una transacción.
do $$
declare
  v_run uuid := (select r.id from public.deal_automation_runs r join public.deals d on d.id = r.deal_id where d.name = 'Visa Ana' and d.organization_id = current_setting('qa.v_org')::uuid);
  v_contact uuid := (select id from public.contacts where email = 'ana.viajera@example.invalid' and organization_id = current_setting('qa.v_org')::uuid);
  applied jsonb;
begin
  applied := public.apply_deal_automation(v_run, jsonb_build_object(
    'actor_id', current_setting('qa.v_a'),
    'contact_values', jsonb_build_array(
      jsonb_build_object('contact_id', v_contact, 'field_id', (select id from public.custom_fields where organization_id = current_setting('qa.v_org')::uuid and field_key = 'motivo_de_proxima_llamada'), 'value', 'Asesoría inicial'),
      jsonb_build_object('contact_id', v_contact, 'field_id', (select id from public.custom_fields where organization_id = current_setting('qa.v_org')::uuid and field_key = 'fecha_de_proxima_llamada'), 'value', '2026-11-01')),
    'task', jsonb_build_object('title', 'Llamar: Asesoría inicial · Visa Ana', 'description', 'Seguimiento automático',
      'task_type_id', (select id from public.task_types where organization_id = current_setting('qa.v_org')::uuid and system_key = 'call'),
      'due_at', now() + interval '3 days', 'assignee_id', current_setting('qa.v_b'), 'contact_ids', jsonb_build_array(v_contact))));
  perform set_config('qa.v_task', applied ->> 'task_id', true);
  if (applied ->> 'contact_values')::int <> 2 then raise exception 'No se guardaron los dos campos del contacto: %', applied; end if;
  -- Ya aplicada: un reintento no la repite.
  begin
    perform public.apply_deal_automation(v_run, jsonb_build_object('actor_id', current_setting('qa.v_a')));
    raise exception 'Se aplicó dos veces la misma ejecución';
  exception when no_data_found then null;
  end;
end;
$$;
reset role;

do $$
declare
  v_task uuid := current_setting('qa.v_task')::uuid;
begin
  if (select string_agg(f.field_key || '=' || v.value, ',' order by f.field_key) from public.contact_custom_values v join public.custom_fields f on f.id = v.field_id
      where v.contact_id = (select id from public.contacts where email = 'ana.viajera@example.invalid' and organization_id = current_setting('qa.v_org')::uuid))
      <> 'fecha_de_proxima_llamada=2026-11-01,motivo_de_proxima_llamada=Asesoría inicial' then
    raise exception 'Valores del contacto inesperados';
  end if;
  if (select status from public.deal_automation_runs where result ->> 'task_id' = v_task::text) <> 'done' then raise exception 'La ejecución no quedó hecha'; end if;
  if (select created_by from public.tasks where id = v_task) <> current_setting('qa.v_a')::uuid
    or (select array_agg(user_id) from public.task_assignees where task_id = v_task and deleted_at is null) <> array[current_setting('qa.v_b')::uuid]
    or not exists (select 1 from public.task_deals where task_id = v_task and deal_id = (select id from public.deals where organization_id = current_setting('qa.v_org')::uuid and name = 'Visa Ana'))
    or not exists (select 1 from public.task_contacts where task_id = v_task) then
    raise exception 'Tarea, responsable o asociaciones inesperados';
  end if;
  -- B no es el autor: recibe el aviso de asignación.
  if not exists (select 1 from public.task_notifications where task_id = v_task and user_id = current_setting('qa.v_b')::uuid and kind = 'assigned') then
    raise exception 'No se encoló el aviso de asignación';
  end if;
  -- Google Calendar: una sola petición (la de responsables), como desde la interfaz.
  if exists (select 1 from vault.secrets where name = 'google_calendar_sync_url') and exists (select 1 from vault.secrets where name = 'google_calendar_sync_secret') then
    if (select count(*) from net.http_request_queue q where convert_from(q.body, 'UTF8')::jsonb -> 'record' ->> 'id' = v_task::text) <> 1 then
      raise exception 'La tarea no se envió exactamente una vez a google-calendar-sync';
    end if;
  end if;
end;
$$;

-- Rama B: negocio de reapertura con los contactos originales. Crearlo no encola otra ejecución.
set local role service_role;
do $$
declare
  v_run uuid := (select r.id from public.deal_automation_runs r join public.deals d on d.id = r.deal_id where d.name = 'Visa Lote 1' and d.organization_id = current_setting('qa.v_org')::uuid);
  reopen public.pipeline_stages;
  v_contact uuid := (select id from public.contacts where email = 'ana.viajera@example.invalid' and organization_id = current_setting('qa.v_org')::uuid);
  applied jsonb;
begin
  select * into reopen from public.pipeline_stages where organization_id = current_setting('qa.v_org')::uuid and name = 'Asesoría reapertura';
  perform public.claim_deal_automation_runs(array[v_run]);
  applied := public.apply_deal_automation(v_run, jsonb_build_object(
    'actor_id', current_setting('qa.v_a'),
    'new_deal', jsonb_build_object('name', 'Visa Lote 1 - garantía', 'pipeline_id', reopen.pipeline_id, 'stage_id', reopen.id,
      'owner_id', current_setting('qa.v_b'), 'contact_ids', jsonb_build_array(v_contact)),
    'task', jsonb_build_object('title', 'Asesoría reapertura: Visa Lote 1 - garantía',
      'task_type_id', (select id from public.task_types where organization_id = current_setting('qa.v_org')::uuid and system_key = 'call'),
      'due_at', now() + interval '3 days', 'assignee_id', current_setting('qa.v_b'), 'contact_ids', jsonb_build_array(v_contact))));
  perform set_config('qa.v_new_deal', applied ->> 'deal_id', true);
  perform set_config('qa.v_new_task', applied ->> 'task_id', true);
end;
$$;
reset role;
do $$
declare
  v_deal uuid := current_setting('qa.v_new_deal')::uuid;
begin
  if (select s.name from public.deals d join public.pipeline_stages s on s.id = d.stage_id where d.id = v_deal) <> 'Asesoría reapertura'
    or (select owner_id from public.deals where id = v_deal) <> current_setting('qa.v_b')::uuid then
    raise exception 'Negocio de reapertura inesperado';
  end if;
  if (select count(*) from public.deal_contacts where deal_id = v_deal and deleted_at is null) <> 1 then raise exception 'El negocio nuevo no quedó con los contactos'; end if;
  if not exists (select 1 from public.task_deals where task_id = current_setting('qa.v_new_task')::uuid and deal_id = v_deal) then
    raise exception 'La tarea no quedó en el negocio nuevo';
  end if;
  if pg_temp.runs('Visa Lote 1 - garantía') <> 0 then raise exception 'Crear el negocio de reapertura encoló una ejecución'; end if;
end;
$$;

-- Un plan inválido no deja nada a medias y la ejecución se reintenta más tarde.
set local role service_role;
do $$
declare
  v_run uuid := (select r.id from public.deal_automation_runs r join public.deals d on d.id = r.deal_id where d.name = 'Visa Lote 2' and d.organization_id = current_setting('qa.v_org')::uuid);
  tasks_before bigint := (select count(*) from public.tasks where organization_id = current_setting('qa.v_org')::uuid);
begin
  perform public.claim_deal_automation_runs(array[v_run]);
  begin
    -- El responsable de otra cuenta se rechaza después de crear la tarea y su asociación.
    perform public.apply_deal_automation(v_run, jsonb_build_object('actor_id', current_setting('qa.v_a'),
      'task', jsonb_build_object('title', 'No debe quedar',
        'task_type_id', (select id from public.task_types where organization_id = current_setting('qa.v_org')::uuid and system_key = 'call'),
        'assignee_id', current_setting('qa.v_x'))));
    raise exception 'Se aceptó un responsable de otra cuenta';
  exception when raise_exception or foreign_key_violation then
    if sqlerrm = 'Se aceptó un responsable de otra cuenta' then raise; end if;
  end;
  if (select count(*) from public.tasks where organization_id = current_setting('qa.v_org')::uuid) <> tasks_before then raise exception 'Quedó una tarea a medias'; end if;
  perform public.complete_deal_automation_run(v_run, 'failed', 'prueba');
  if (select count(*) from public.claim_deal_automation_runs(array[v_run])) <> 0 then raise exception 'Se reintentó antes de la espera'; end if;
end;
$$;
reset role;
do $$
begin
  if (select status || ':' || attempts from public.deal_automation_runs r join public.deals d on d.id = r.deal_id
      where d.name = 'Visa Lote 2' and d.organization_id = current_setting('qa.v_org')::uuid) <> 'failed:1' then
    raise exception 'La ejecución fallida no quedó para reintentar';
  end if;
end;
$$;

-- El cliente ve si la automatización está activa en su cuenta, pero no las ejecuciones ni las funciones.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.v_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if not exists (select 1 from public.organization_automations where automation_key = 'visafacil_deal_automation' and enabled) then
    raise exception 'El miembro no ve la automatización de su cuenta';
  end if;
  begin
    update public.organization_automations set enabled = false;
    raise exception 'El cliente cambió la automatización';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.deal_automation_runs;
    raise exception 'El cliente leyó deal_automation_runs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.apply_deal_automation(gen_random_uuid(), '{}');
    raise exception 'El cliente aplicó una automatización';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.v_x'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.organization_automations) then raise exception 'Otra cuenta vio la automatización'; end if;
end;
$$;
reset role;
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'visafacil-deal-automation') then raise exception 'Falta el trabajo de pg_cron'; end if;
end;
$$;
select 'PASS: cambios de etapa encolados una vez, ramas aplicadas en una transacción y sin acceso del cliente' as result;
rollback;
