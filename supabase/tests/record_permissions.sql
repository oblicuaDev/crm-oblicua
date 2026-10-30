begin;
select set_config('qa.admin', gen_random_uuid()::text, true);
select set_config('qa.sales', gen_random_uuid()::text, true);
select set_config('qa.own', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.admin')::uuid, current_setting('qa.admin') || '@example.invalid', '{"first_name":"Admin","last_name":"QA","job_title":"Dirección","organization_name":"QA Permisos","organization_nit":"999990000000801"}');
select set_config('qa.org', (select organization_id::text from public.profiles where id = current_setting('qa.admin')::uuid), true);
-- Dos miembros de la misma cuenta: se mueven allí sin desactivar el trigger de alta.
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.sales')::uuid, current_setting('qa.sales') || '@example.invalid', '{"first_name":"Ventas","last_name":"QA","job_title":"Ventas","organization_name":"QA Permisos V","organization_nit":"999990000000802"}'),
  (current_setting('qa.own')::uuid, current_setting('qa.own') || '@example.invalid', '{"first_name":"Propio","last_name":"QA","job_title":"Ventas","organization_name":"QA Permisos P","organization_nit":"999990000000803"}');
update public.profiles set organization_id = current_setting('qa.org')::uuid, role = 'sales'
  where id in (current_setting('qa.sales')::uuid, current_setting('qa.own')::uuid);
-- Rol sales como en producción: contactos y negocios todos; empresas nada.
update public.role_permissions set contact_view_scope='all', contact_can_create=true, contact_edit_scope='all', contact_delete_scope='none',
  company_view_scope='none', company_can_create=false, company_edit_scope='none', company_delete_scope='none',
  deal_view_scope='all', deal_can_create=true, deal_edit_scope='all', deal_delete_scope='none'
  where organization_id = current_setting('qa.org')::uuid and role = 'sales';
-- Usuario con permiso individual: solo lo suyo.
insert into public.user_permissions(user_id, organization_id, contact_view_scope, contact_edit_scope, contact_delete_scope,
  company_view_scope, company_can_create, company_edit_scope, deal_view_scope, deal_edit_scope)
values (current_setting('qa.own')::uuid, current_setting('qa.org')::uuid, 'own', 'own', 'own', 'own', true, 'own', 'own', 'own');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.admin'), 'role', 'authenticated')::text, true);
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.org')::uuid, 'Del', 'Admin', 'admin@qa-permisos.co', '3001234567', current_setting('qa.admin')::uuid);
do $$
declare
  contact uuid; company uuid; pipe uuid; stage uuid; deal uuid; field uuid;
begin
  select id into contact from public.contacts where email = 'admin@qa-permisos.co';
  select id into company from public.companies where domain = 'qa-permisos.co';
  if company is null then raise exception 'El administrador no creó la empresa automática'; end if;
  insert into public.pipelines(organization_id, name, position, created_by) values (current_setting('qa.org')::uuid, 'QA', 0, current_setting('qa.admin')::uuid) returning id into pipe;
  insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by) values (current_setting('qa.org')::uuid, pipe, 'Inicio', 0, 'open', current_setting('qa.admin')::uuid) returning id into stage;
  insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, owner_id, created_by) values (current_setting('qa.org')::uuid, 'Negocio admin', 10, pipe, stage, current_setting('qa.admin')::uuid, current_setting('qa.admin')::uuid) returning id into deal;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (current_setting('qa.org')::uuid, 'company', 'sector', 'Sector', 'text', current_setting('qa.admin')::uuid) returning id into field;
  insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by) values (current_setting('qa.org')::uuid, company, field, 'Salud', current_setting('qa.admin')::uuid);
  insert into public.activities(organization_id, activity_type, company_id, body_html, created_by) values (current_setting('qa.org')::uuid, 'note', company, 'Nota empresa', current_setting('qa.admin')::uuid);
  perform set_config('qa.contact', contact::text, true);
  perform set_config('qa.company', company::text, true);
  perform set_config('qa.deal', deal::text, true);
end $$;

-- Rol sales: sin empresas, pero con todo su flujo.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.sales'), 'role', 'authenticated')::text, true);
do $$
declare stage_id uuid;
begin
  if exists (select 1 from public.companies) then raise exception 'sales leyó empresas con ver = none'; end if;
  if exists (select 1 from public.company_custom_values) then raise exception 'sales leyó valores de empresa'; end if;
  if exists (select 1 from public.activities where body_html = 'Nota empresa') then raise exception 'sales leyó la cronología de una empresa'; end if;
  if not exists (select 1 from public.contacts where id = current_setting('qa.contact')::uuid) then raise exception 'sales no ve contactos'; end if;
  if (select count(*) from public.list_records('company', '', null, null, null, null, null, '{}', '{}', 'createdAt', true, 0, 50)) <> 0 then raise exception 'list_records entregó empresas'; end if;
  -- Crear contacto corporativo: empresa automática sin permiso de crear empresas.
  insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
  values (current_setting('qa.org')::uuid, 'De', 'Ventas', 'ventas@qa-permisos-dos.co', '3001234567', current_setting('qa.sales')::uuid);
  if not exists (select 1 from public.contacts where email = 'ventas@qa-permisos-dos.co') then raise exception 'sales no creó el contacto'; end if;
  begin
    insert into public.companies(organization_id, name, domain, created_by) values (current_setting('qa.org')::uuid, 'X', 'qa-x.co', current_setting('qa.sales')::uuid);
    raise exception 'sales creó una empresa sin permiso';
  exception when insufficient_privilege then null;
  end;
  update public.companies set name = 'Cambio' where id = current_setting('qa.company')::uuid;
  update public.deals set name = 'Editado por ventas' where id = current_setting('qa.deal')::uuid;
  if not found then raise exception 'sales no editó un negocio con editar = all'; end if;
  -- Factura con empresa: los validadores no dependen de lo que el usuario ve.
  insert into public.invoices(organization_id, number, issue_date, owner_id, company_id, created_by)
  values (current_setting('qa.org')::uuid, 'QA-1', current_date, current_setting('qa.sales')::uuid, current_setting('qa.company')::uuid, current_setting('qa.sales')::uuid);
  begin
    update public.deals set deleted_at = now(), deleted_by = current_setting('qa.sales')::uuid where id = current_setting('qa.deal')::uuid;
    if found then raise exception 'sales archivó un negocio sin permiso'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;

-- Solo lo suyo: no ve lo ajeno por ninguna vía.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.own'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.contacts where id = current_setting('qa.contact')::uuid) then raise exception 'Leyó un contacto ajeno'; end if;
  if exists (select 1 from public.deals where id = current_setting('qa.deal')::uuid) then raise exception 'Leyó un negocio ajeno'; end if;
  update public.contacts set first_name = 'X' where id = current_setting('qa.contact')::uuid;
  if found then raise exception 'Editó un contacto ajeno'; end if;
  insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
  values (current_setting('qa.org')::uuid, 'Mio', 'Propio', 'mio@qa-permisos-tres.co', '3001234567', current_setting('qa.own')::uuid);
  update public.contacts set first_name = 'Mio2' where email = 'mio@qa-permisos-tres.co';
  if not found then raise exception 'No editó su propio contacto'; end if;
  update public.contacts set deleted_at = now(), deleted_by = current_setting('qa.own')::uuid where email = 'mio@qa-permisos-tres.co';
  if not found then raise exception 'No archivó su propio contacto con eliminar = own'; end if;
  if (select count(*) from public.list_records('contact', '', null, null, null, null, null, '{}', '{}', 'createdAt', true, 0, 50)) <> 0 then raise exception 'list_records entregó contactos ajenos'; end if;
end $$;

-- El administrador sigue viendo todo.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.admin'), 'role', 'authenticated')::text, true);
do $$
begin
  if not exists (select 1 from public.companies where domain = 'qa-permisos-dos.co') then raise exception 'No se creó la empresa automática del contacto de ventas'; end if;
  if (select name from public.companies where id = current_setting('qa.company')::uuid) = 'Cambio' then raise exception 'sales modificó una empresa'; end if;
  if not exists (select 1 from public.contacts where id = current_setting('qa.contact')::uuid) then raise exception 'El administrador perdió acceso'; end if;
end $$;
reset role;
select 'PASS: ver, crear, editar y eliminar aplicados en la base' as result;
rollback;
