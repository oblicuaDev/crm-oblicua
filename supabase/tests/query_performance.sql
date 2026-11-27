-- 20261203090000_query_performance.sql: la búsqueda indexada encuentra lo mismo
-- que antes (sin tildes, campos base y abiertos, solo la propia cuenta y lo que
-- el usuario puede ver); el orden por pipeline, etapa y propietario sigue
-- igual; la auditoría solo la leen los administradores de la cuenta.
begin;
select set_config('qa.p_admin', gen_random_uuid()::text, true);
select set_config('qa.p_own', gen_random_uuid()::text, true);
select set_config('qa.p_other', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.p_admin')::uuid, current_setting('qa.p_admin') || '@example.invalid', '{"first_name":"Ana","last_name":"Admin","job_title":"Dirección","organization_name":"QA Rendimiento","organization_nit":"999990000001301"}'),
  (current_setting('qa.p_own')::uuid, current_setting('qa.p_own') || '@example.invalid', '{"first_name":"Zoe","last_name":"Propia","job_title":"Ventas","organization_name":"QA Rendimiento P","organization_nit":"999990000001302"}'),
  (current_setting('qa.p_other')::uuid, current_setting('qa.p_other') || '@example.invalid', '{"first_name":"Otra","last_name":"Cuenta","job_title":"Ventas","organization_name":"QA Rendimiento O","organization_nit":"999990000001303"}');
select set_config('qa.p_org', (select organization_id::text from public.profiles where id = current_setting('qa.p_admin')::uuid), true);
select set_config('qa.p_org_o', (select organization_id::text from public.profiles where id = current_setting('qa.p_other')::uuid), true);
update public.profiles set organization_id = current_setting('qa.p_org')::uuid, role = 'sales' where id = current_setting('qa.p_own')::uuid;
-- La vendedora solo ve lo suyo.
insert into public.user_permissions(user_id, organization_id, contact_view_scope, contact_edit_scope, contact_delete_scope,
  company_view_scope, company_can_create, company_edit_scope, deal_view_scope, deal_edit_scope)
values (current_setting('qa.p_own')::uuid, current_setting('qa.p_org')::uuid, 'own', 'own', 'own', 'own', true, 'own', 'own', 'own');

-- Otra cuenta con un contacto que coincide: nunca debe aparecer.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_other'), 'role', 'authenticated')::text, true);
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.p_org_o')::uuid, 'Simón', 'Ajeno', 'ajeno@gmail.com', '3000000001', current_setting('qa.p_other')::uuid);
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_admin'), 'role', 'authenticated')::text, true);
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.p_org')::uuid, 'Simón', 'Gómez', 'sg@gmail.com', '3001110000', current_setting('qa.p_admin')::uuid),
  (current_setting('qa.p_org')::uuid, 'Lucía', 'Pérez', 'lucia_p@gmail.com', '3002220000', current_setting('qa.p_admin')::uuid),
  (current_setting('qa.p_org')::uuid, 'Carlos', 'Ruiz', 'carlos@gmail.com', '3003330000', current_setting('qa.p_admin')::uuid);
-- Un contacto archivado que coincide: no aparece.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.p_org')::uuid, 'Simón', 'Archivado', 'archivado@gmail.com', '3009990000', current_setting('qa.p_admin')::uuid);
update public.contacts set deleted_at = now(), deleted_by = current_setting('qa.p_admin')::uuid where last_name = 'Archivado';
-- Campo abierto: Carlos se encuentra por su cédula.
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by)
values (current_setting('qa.p_org')::uuid, 'contact', 'cedula_qa', 'Cédula QA', 'digits', current_setting('qa.p_admin')::uuid);
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.p_org')::uuid, c.id, f.id, '1098765432', current_setting('qa.p_admin')::uuid
from public.contacts c, public.custom_fields f where c.first_name = 'Carlos' and f.field_key = 'cedula_qa';

insert into public.pipelines(organization_id, name, created_by) values
  (current_setting('qa.p_org')::uuid, 'Beta', current_setting('qa.p_admin')::uuid),
  (current_setting('qa.p_org')::uuid, 'Alfa', current_setting('qa.p_admin')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.p_org')::uuid, p.id, p.name || ' ' || s.name, s.pos, s.outcome, current_setting('qa.p_admin')::uuid
from public.pipelines p, (values ('Inicio', 0, 'open'), ('Cierre', 1, 'won')) as s(name, pos, outcome)
where p.organization_id = current_setting('qa.p_org')::uuid;
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.p_org')::uuid, d.name, d.amount, s.pipeline_id, s.id, current_setting('qa.p_admin')::uuid
from (values ('Visa Simón', 1500000, 'Beta Cierre'), ('Pasaporte', 250000, 'Alfa Inicio'), ('Visa Lucía', 990000, 'Alfa Cierre')) as d(name, amount, stage)
join public.pipeline_stages s on s.name = d.stage;
-- El alta exige ser el propietario: Lucía y Pasaporte pasan a la vendedora.
reset role;
update public.contacts set owner_id = current_setting('qa.p_own')::uuid where first_name = 'Lucía';
update public.deals set owner_id = current_setting('qa.p_own')::uuid where name = 'Pasaporte';
set local role authenticated;

do $$
declare
  v_ids uuid[];
  v_names text[];
begin
  -- Sin tildes ni mayúsculas, por nombre, correo, teléfono y campo abierto.
  select array_agg(c.first_name order by c.first_name) into v_names
  from public.list_records('contact', 'SIMON') l join public.contacts c on c.id = l.id;
  if v_names is distinct from array['Simón'] then raise exception 'Búsqueda por nombre: %', v_names; end if;
  if (select count(*) from public.list_records('contact', 'lucia_p')) <> 1 then raise exception 'El guion bajo debe buscarse literal'; end if;
  if (select count(*) from public.list_records('contact', 'lucia%p')) <> 0 then raise exception 'El signo de porcentaje debe buscarse literal'; end if;
  if (select count(*) from public.list_records('contact', '300222')) <> 1 then raise exception 'Búsqueda por teléfono'; end if;
  if (select count(*) from public.list_records('contact', '98765')) <> 1 then raise exception 'Búsqueda por campo abierto'; end if;
  -- Una o dos letras: también buscan (solo en campos base).
  if (select count(*) from public.list_records('contact', 'ru')) <> 1 then raise exception 'Búsqueda corta'; end if;
  -- Negocios por nombre y por valor; el resumen por etapa aplica la búsqueda.
  if (select count(*) from public.list_records('deal', 'visa')) <> 2 then raise exception 'Búsqueda de negocios'; end if;
  if (select count(*) from public.list_records('deal', '250000')) <> 1 then raise exception 'Búsqueda por valor'; end if;
  if (select sum(deals) from public.deal_stage_summary(p_search => 'visa')) <> 2 then raise exception 'Resumen con búsqueda'; end if;
  -- Relevancia: primero quien empieza por el texto.
  select array_agg(c.first_name) into v_names
  from public.list_records('contact', 'lu', p_sort => 'relevance', p_desc => false) l join public.contacts c on c.id = l.id;
  if v_names[1] <> 'Lucía' then raise exception 'Relevancia: %', v_names; end if;

  -- Orden por pipeline (Alfa antes que Beta), etapa (posición) y propietario.
  select array_agg(d.name) into v_names
  from public.list_records('deal', p_sort => 'pipeline', p_desc => false) l join public.deals d on d.id = l.id;
  if v_names[3] <> 'Visa Simón' then raise exception 'Orden por pipeline: %', v_names; end if;
  select array_agg(d.name) into v_names
  from public.list_records('deal', p_sort => 'stage', p_desc => false) l join public.deals d on d.id = l.id;
  if v_names[1] <> 'Pasaporte' then raise exception 'Orden por etapa: %', v_names; end if;
  select array_agg(c.first_name) into v_names
  from public.list_records('contact', p_sort => 'owner', p_desc => true) l join public.contacts c on c.id = l.id;
  if v_names[1] <> 'Lucía' then raise exception 'Orden por propietario (Zoe primero al bajar): %', v_names; end if;
  if (select max(total) from public.list_records('deal', p_sort => 'stage')) <> 3 then raise exception 'El orden no debe duplicar filas'; end if;

  -- La auditoría de la cuenta es visible para el administrador.
  if not exists (select 1 from public.audit_logs where entity_type = 'contacts') then raise exception 'El administrador no ve su auditoría'; end if;
  if exists (select 1 from public.audit_logs where org_id <> current_setting('qa.p_org')::uuid) then raise exception 'Auditoría de otra cuenta'; end if;
end;
$$;

-- La vendedora con alcance propio solo encuentra lo suyo, y no ve la auditoría.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_own'), 'role', 'authenticated')::text, true);
do $$
begin
  if (select count(*) from public.list_records('contact', 'gmail')) <> 1 then raise exception 'La búsqueda pasó por encima del alcance propio'; end if;
  if (select count(*) from public.list_records('contact', 'simon')) <> 0 then raise exception 'Encontró un contacto ajeno'; end if;
  if exists (select 1 from public.audit_logs) then raise exception 'Una vendedora no debe leer la auditoría'; end if;
end;
$$;
reset role;
select 'PASS: búsqueda indexada, orden por uniones y auditoría por cuenta' as result;
rollback;
