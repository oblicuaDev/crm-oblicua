begin;
select set_config('qa.sf', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.sf')::uuid, current_setting('qa.sf') || '@example.invalid', '{"first_name":"Busca","last_name":"QA","job_title":"Ventas","organization_name":"QA Busqueda","organization_nit":"999990000001001"}');
select set_config('qa.sf_org', (select organization_id::text from public.profiles where id = current_setting('qa.sf')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.sf'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  org uuid := current_setting('qa.sf_org')::uuid; me uuid := current_setting('qa.sf')::uuid;
  uno uuid; dos uuid; cedula uuid; plan uuid; fecha uuid; pipe uuid; stage uuid; deal uuid; codigo uuid;
  function_total bigint;
begin
  insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values (org, 'Ana', 'Uno', 'ana@gmail.com', '3001112233', me) returning id into uno;
  insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values (org, 'Luis', 'Dos', 'luis@gmail.com', '3004445566', me) returning id into dos;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'contact', 'cedula', 'Cédula', 'digits', me) returning id into cedula;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by) values (org, 'contact', 'plan', 'Plan', 'select', array['Oro1234'], me) returning id into plan;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'contact', 'nace', 'Nace', 'date', me) returning id into fecha;
  insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by) values (org, uno, cedula, '0098765432', me), (org, dos, plan, 'Oro1234', me), (org, dos, fecha, '2001-09-11', me);

  select count(*) into function_total from public.list_records('contact', '98765') r;
  if function_total <> 1 then raise exception 'No encontró por la cédula'; end if;
  if (select r.id from public.list_records('contact', '98765') r) <> uno then raise exception 'Encontró otro contacto'; end if;
  if exists (select 1 from public.list_records('contact', 'oro1234')) then raise exception 'Buscó en un campo de lista'; end if;
  if exists (select 1 from public.list_records('contact', '2001-09')) then raise exception 'Buscó en un campo de fecha'; end if;
  if (select count(*) from public.list_records('contact', '09')) <> 0 then raise exception 'Menos de 3 caracteres buscó en campos personalizados'; end if;
  if not exists (select 1 from public.list_records('contact', 'ana@')) then raise exception 'Se perdió la búsqueda en campos base'; end if;
  if exists (select 1 from public.list_records('contact', '%%%')) then raise exception 'El comodín porcentaje no se escapó'; end if;
  if exists (select 1 from public.list_records('contact', '___')) then raise exception 'El comodín _ no se escapó'; end if;
  reset role;
  update public.contact_custom_values set deleted_at = now(), deleted_by = me where field_id = cedula;
  set local role authenticated;
  if exists (select 1 from public.list_records('contact', '98765')) then raise exception 'Encontró un valor archivado'; end if;

  insert into public.pipelines(organization_id, name, position, created_by) values (org, 'QA', 0, me) returning id into pipe;
  insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by) values (org, pipe, 'Inicio', 0, 'open', me) returning id into stage;
  insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, owner_id, created_by) values (org, 'Negocio', 777123, pipe, stage, me, me) returning id into deal;
  if not exists (select 1 from public.list_records('deal', '777123')) then raise exception 'No encontró el negocio por valor'; end if;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'deal', 'codigo', 'Código', 'text', me) returning id into codigo;
  insert into public.deal_custom_values(organization_id, deal_id, field_id, value, created_by) values (org, deal, codigo, 'Póliza-XYZ', me);
  if not exists (select 1 from public.list_records('deal', 'poliza-xyz')) then raise exception 'No encontró sin tilde en campo de negocio'; end if;
  if (select s.deals from public.deal_stage_summary(pipe, 'poliza-xyz') s where s.stage_id = stage) <> 1 then raise exception 'El resumen del tablero no aplica la búsqueda'; end if;
end $$;
reset role;
select 'PASS: búsqueda por campos abiertos, sin listas, casillas ni fechas' as result;
rollback;
