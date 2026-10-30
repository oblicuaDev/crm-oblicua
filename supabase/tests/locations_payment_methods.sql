begin;
set local lock_timeout = '5s';
select set_config('qa.l_a', gen_random_uuid()::text, true);
select set_config('qa.l_s', gen_random_uuid()::text, true);
select set_config('qa.l_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.l_a')::uuid, current_setting('qa.l_a') || '@example.invalid', '{"first_name":"Sedes","last_name":"A","job_title":"Gerencia","organization_name":"QA Sedes A","organization_nit":"999990000002001"}'),
  (current_setting('qa.l_s')::uuid, current_setting('qa.l_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Sedes S","organization_nit":"999990000002002"}'),
  (current_setting('qa.l_b')::uuid, current_setting('qa.l_b') || '@example.invalid', '{"first_name":"Sedes","last_name":"B","job_title":"Ventas","organization_name":"QA Sedes B","organization_nit":"999990000002003"}');
select set_config('qa.l_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.l_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.l_org_a')::uuid, role = 'sales' where id = current_setting('qa.l_s')::uuid;

-- El administrador de A crea un ajuste, dos sedes (una con ese ajuste) y métodos de pago.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.l_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.invoice_presets(organization_id, name, is_default) values
  (current_setting('qa.l_org_a')::uuid, 'General', true), (current_setting('qa.l_org_a')::uuid, 'Medellín', false);
insert into public.locations(organization_id, name, city, preset_id)
select current_setting('qa.l_org_a')::uuid, 'Sede Medellín', 'Medellín', id from public.invoice_presets where name = 'Medellín';
insert into public.locations(organization_id, name, is_active) values (current_setting('qa.l_org_a')::uuid, 'Sede Cerrada', false);
insert into public.payment_methods(organization_id, name, position) values
  (current_setting('qa.l_org_a')::uuid, 'Efectivo', 0), (current_setting('qa.l_org_a')::uuid, 'Nequi', 1);
insert into public.member_locations(organization_id, user_id, location_id)
select current_setting('qa.l_org_a')::uuid, current_setting('qa.l_s')::uuid, id from public.locations where name = 'Sede Medellín';
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.l_org_a')::uuid, 'Ana', 'Sedes', 'ana.sedes@example.invalid', '3001234567', current_setting('qa.l_a')::uuid);
do $$
declare
  medellin uuid := (select id from public.locations where name = 'Sede Medellín');
  cerrada uuid := (select id from public.locations where name = 'Sede Cerrada');
  efectivo uuid := (select id from public.payment_methods where name = 'Efectivo');
  nequi uuid := (select id from public.payment_methods where name = 'Nequi');
  contact uuid := (select id from public.contacts where email = 'ana.sedes@example.invalid');
  invoice uuid;
begin
  perform set_config('qa.l_medellin', medellin::text, true);
  begin
    insert into public.locations(organization_id, name) values (current_setting('qa.l_org_a')::uuid, ' sede medellín ');
    raise exception 'Aceptó una sede repetida';
  exception when unique_violation then null;
  end;
  -- Con sede: el punto de venta es su nombre y, sin ajuste, toma el de la sede.
  invoice := public.save_invoice(null,
    jsonb_build_object('number', 'QA-S1', 'contact_id', contact, 'location_id', medellin, 'payment_method_id', nequi),
    jsonb_build_array(jsonb_build_object('name', 'Servicio', 'quantity', 1, 'unit_price', 1000)));
  perform set_config('qa.l_invoice', invoice::text, true);
  if (select row(point_of_sale, preset_id, payment_method_id) from public.invoices where id = invoice)
      is distinct from row('Sede Medellín'::text, (select id from public.invoice_presets where name = 'Medellín'), nequi) then
    raise exception 'La sede no fijó punto de venta, ajuste o método: %', (select row(point_of_sale, preset_id, payment_method_id) from public.invoices where id = invoice);
  end if;
  -- Un punto de venta escrito (API, importaciones) encuentra su sede.
  invoice := public.save_invoice(null,
    jsonb_build_object('number', 'QA-S2', 'contact_id', contact, 'point_of_sale', 'SEDE MEDELLÍN'),
    jsonb_build_array(jsonb_build_object('name', 'Servicio', 'quantity', 1, 'unit_price', 1000)));
  if (select location_id from public.invoices where id = invoice) is distinct from medellin then raise exception 'No encontró la sede por su nombre'; end if;
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'QA-S3', 'contact_id', contact, 'location_id', cerrada),
      jsonb_build_array(jsonb_build_object('name', 'Servicio', 'quantity', 1, 'unit_price', 1000)));
    raise exception 'Aceptó una sede inactiva';
  exception when raise_exception then
    if sqlerrm not like '%no está activa%' then raise; end if;
  end;
  -- El método con que se pagó solo va con la factura pagada.
  begin
    update public.invoices set paid_method_id = efectivo where id = current_setting('qa.l_invoice')::uuid;
    raise exception 'Guardó el método de pago de una factura sin pagar';
  exception when check_violation then null;
  end;
  update public.invoices set status = 'issued' where id = current_setting('qa.l_invoice')::uuid;
  update public.invoices set status = 'paid', paid_on = current_date, paid_method_id = efectivo where id = current_setting('qa.l_invoice')::uuid;
  update public.payment_methods set is_active = false where id = nequi;
  begin
    update public.invoices set payment_method_id = efectivo where id = invoice;
    update public.invoices set payment_method_id = nequi where id = invoice;
    raise exception 'Aceptó un método inactivo';
  exception when raise_exception then
    if sqlerrm not like '%no está activo%' then raise; end if;
  end;
  -- Solo se registran envíos de facturas creadas.
  begin
    insert into public.invoice_sends(organization_id, invoice_id, recipient) values (current_setting('qa.l_org_a')::uuid, invoice, 'ana.sedes@example.invalid');
    raise exception 'Registró el envío de un borrador';
  exception when insufficient_privilege then null;
  end;
  insert into public.invoice_sends(organization_id, invoice_id, recipient)
  values (current_setting('qa.l_org_a')::uuid, current_setting('qa.l_invoice')::uuid, 'ana.sedes@example.invalid');
end;
$$;

-- El asesor de A ve sedes, su sede y métodos, pero no los cambia.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.l_s'), 'role', 'authenticated')::text, true);
do $$
begin
  if (select location_id from public.member_locations where user_id = current_setting('qa.l_s')::uuid) is distinct from current_setting('qa.l_medellin')::uuid then
    raise exception 'El asesor no ve su sede';
  end if;
  if (select count(*) from public.payment_methods) <> 2 then raise exception 'El asesor no ve los métodos de pago'; end if;
  update public.locations set city = 'Otra';
  if exists (select 1 from public.locations where city = 'Otra') then raise exception 'El asesor cambió una sede'; end if;
  delete from public.member_locations;
  if not exists (select 1 from public.member_locations) then raise exception 'El asesor quitó una sede asignada'; end if;
  begin
    insert into public.payment_methods(organization_id, name) values (current_setting('qa.l_org_a')::uuid, 'Del asesor');
    raise exception 'El asesor creó un método de pago';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Otra cuenta no ve ni toca nada de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.l_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.locations) or exists (select 1 from public.member_locations)
    or exists (select 1 from public.payment_methods) or exists (select 1 from public.invoice_sends) then
    raise exception 'B ve datos de A';
  end if;
  begin
    insert into public.locations(organization_id, name) values (current_setting('qa.l_org_a')::uuid, 'Intrusa');
    raise exception 'B creó una sede en A';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PASS: sedes (punto de venta, ajuste, usuarios), métodos de pago al crear y al pagar, envíos de facturas creadas, permisos de administración y aislamiento por organization_id' as result;
rollback;
