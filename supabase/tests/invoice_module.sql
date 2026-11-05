begin;
select set_config('qa.i_a', gen_random_uuid()::text, true);
select set_config('qa.i_s', gen_random_uuid()::text, true);
select set_config('qa.i_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.i_a')::uuid, current_setting('qa.i_a') || '@example.invalid', '{"first_name":"Facturas","last_name":"A","job_title":"Gerencia","organization_name":"QA Facturas A","organization_nit":"999990000001801"}'),
  (current_setting('qa.i_s')::uuid, current_setting('qa.i_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Facturas S","organization_nit":"999990000001802"}'),
  (current_setting('qa.i_b')::uuid, current_setting('qa.i_b') || '@example.invalid', '{"first_name":"Facturas","last_name":"B","job_title":"Ventas","organization_name":"QA Facturas B","organization_nit":"999990000001803"}');
select set_config('qa.i_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.i_a')::uuid), true);
-- S pasa a ser asesor de ventas de la cuenta A (aún no hay invitaciones).
update public.profiles set organization_id = current_setting('qa.i_org_a')::uuid, role = 'sales' where id = current_setting('qa.i_s')::uuid;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.i_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.i_org_a')::uuid, 'Ana', 'Cliente', 'ana.factura@example.invalid', '3001234567', current_setting('qa.i_a')::uuid);
insert into public.companies(organization_id, name, domain, created_by)
values (current_setting('qa.i_org_a')::uuid, 'Cliente A', 'facturas-a.example.com', current_setting('qa.i_a')::uuid);
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.i_org_a')::uuid, 'Ventas', current_setting('qa.i_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, created_by)
select current_setting('qa.i_org_a')::uuid, id, 'Abierto', current_setting('qa.i_a')::uuid from public.pipelines where name = 'Ventas';
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.i_org_a')::uuid, 'Visa familia', 1, s.pipeline_id, s.id, current_setting('qa.i_a')::uuid
from public.pipeline_stages s where s.name = 'Abierto';
insert into public.products(organization_id, name, unit_price, tax_rate, created_by) values
  (current_setting('qa.i_org_a')::uuid, 'Asesoría visa', 100000, 19, current_setting('qa.i_a')::uuid),
  (current_setting('qa.i_org_a')::uuid, 'Producto retirado', 5000, 0, current_setting('qa.i_a')::uuid);
update public.products set is_active = false where name = 'Producto retirado';

do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.factura@example.invalid');
  company uuid := (select id from public.companies where domain = 'facturas-a.example.com');
  deal uuid := (select id from public.deals where name = 'Visa familia');
  product uuid := (select id from public.products where name = 'Asesoría visa');
  invoice uuid;
begin
  -- Borrador con dos líneas: la base calcula los valores y los totales.
  invoice := public.save_invoice(null,
    jsonb_build_object('number', 'FV-100', 'issue_date', '2026-10-01', 'owner_id', current_setting('qa.i_s'),
      'contact_id', contact, 'company_id', company, 'deal_id', deal),
    jsonb_build_array(
      jsonb_build_object('product_id', product, 'name', 'Asesoría visa', 'quantity', 2, 'unit_price', 100000, 'discount_pct', 10, 'tax_rate', 19),
      jsonb_build_object('name', 'Envío', 'quantity', 1, 'unit_price', 20000, 'tax_rate', 0)));
  perform set_config('qa.i_invoice', invoice::text, true);
  -- 2 × 100.000 − 10 % = 180.000 + IVA 34.200; envío 20.000 sin IVA.
  if (select row(subtotal, discount_total, tax_total, total) from public.invoices where id = invoice)
      is distinct from row(200000.00, 20000.00, 34200.00, 234200.00)::record then
    raise exception 'Totales inesperados: %', (select row(subtotal, discount_total, tax_total, total) from public.invoices where id = invoice);
  end if;
  if (select owner_id from public.invoices where id = invoice) <> current_setting('qa.i_s')::uuid then
    raise exception 'El asesor no quedó en la factura';
  end if;
  -- Reemplazar las líneas recalcula los totales.
  perform public.save_invoice(invoice,
    jsonb_build_object('number', 'FV-100', 'issue_date', '2026-10-01', 'owner_id', current_setting('qa.i_s'), 'contact_id', contact, 'deal_id', deal),
    jsonb_build_array(jsonb_build_object('product_id', product, 'name', 'Asesoría visa', 'quantity', 1, 'unit_price', 100000, 'tax_rate', 19)));
  if (select total from public.invoices where id = invoice) <> 119000
    or (select count(*) from public.invoice_items where invoice_id = invoice and deleted_at is null) <> 1 then
    raise exception 'No se reemplazaron las líneas';
  end if;
  -- Validaciones.
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'FV-101', 'contact_id', contact), '[]'::jsonb);
    raise exception 'Se guardó una factura sin líneas';
  exception when raise_exception then
    if sqlerrm = 'Se guardó una factura sin líneas' then raise; end if;
  end;
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'FV-102'),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Se guardó una factura sin cliente';
  exception when check_violation then null;
  end;
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'fv-100 ', 'contact_id', contact),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Se repitió el número de factura';
  exception when unique_violation then null;
  end;
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'FV-103', 'contact_id', contact),
      jsonb_build_array(jsonb_build_object('product_id', (select id from public.products where name = 'Producto retirado'), 'name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Se usó un producto inactivo';
  exception when raise_exception then
    if sqlerrm = 'Se usó un producto inactivo' then raise; end if;
  end;
  begin
    perform public.save_invoice(null, jsonb_build_object('number', 'FV-104', 'contact_id', contact),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 0, 'unit_price', 1)));
    raise exception 'Se aceptó cantidad cero';
  exception when check_violation then null;
  end;
  begin
    insert into public.invoices(organization_id, number, status, contact_id, created_by)
    values (current_setting('qa.i_org_a')::uuid, 'FV-105', 'paid', contact, current_setting('qa.i_a')::uuid);
    raise exception 'Se registró una factura que no es borrador';
  exception when raise_exception then
    if sqlerrm = 'Se registró una factura que no es borrador' then raise; end if;
  end;
  begin
    update public.invoices set total = 1 where id = invoice;
    raise exception 'Se escribió el total a mano';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.invoices;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;

  -- Estados: emitir, pagar, corregir el pago; lo emitido no cambia de número ni de líneas.
  update public.invoices set status = 'issued' where id = invoice;
  begin
    update public.invoices set number = 'FV-999' where id = invoice;
    raise exception 'Cambió el número de una emitida';
  exception when raise_exception then
    if sqlerrm = 'Cambió el número de una emitida' then raise; end if;
  end;
  begin
    perform public.save_invoice(invoice, jsonb_build_object('number', 'FV-100', 'issue_date', '2026-10-01', 'contact_id', contact),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Cambiaron las líneas de una emitida';
  exception when raise_exception then
    if sqlerrm = 'Cambiaron las líneas de una emitida' then raise; end if;
  end;
  begin
    update public.invoices set status = 'paid' where id = invoice;
    raise exception 'Se pagó sin fecha de pago';
  exception when check_violation then null;
  end;
  update public.invoices set status = 'paid', paid_on = '2026-10-15' where id = invoice;
  update public.invoices set status = 'issued', paid_on = null where id = invoice;
  begin
    update public.invoices set status = 'draft' where id = invoice;
    raise exception 'Una emitida volvió a borrador';
  exception when raise_exception then
    if sqlerrm = 'Una emitida volvió a borrador' then raise; end if;
  end;
  begin
    update public.invoices set deleted_at = now(), deleted_by = current_setting('qa.i_a')::uuid where id = invoice;
    raise exception 'Se eliminó una emitida';
  exception when check_violation then null;
  end;
  update public.invoices set status = 'paid', paid_on = '2026-10-20' where id = invoice;
  -- Borrador de A como asesor (para probar que otro asesor no lo edita).
  insert into public.invoices(organization_id, number, contact_id, owner_id, created_by)
  values (current_setting('qa.i_org_a')::uuid, 'FV-300', contact, current_setting('qa.i_a')::uuid, current_setting('qa.i_a')::uuid);
end;
$$;

-- Un asesor de ventas edita sus facturas, no las de otros; ve todas las de la cuenta.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.i_s'), 'role', 'authenticated')::text, true);
do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.factura@example.invalid');
  own uuid;
begin
  own := public.save_invoice(null, jsonb_build_object('number', 'FV-200', 'issue_date', '2026-10-05', 'contact_id', contact),
    jsonb_build_array(jsonb_build_object('name', 'Asesoría', 'quantity', 1, 'unit_price', 50000)));
  if (select owner_id from public.invoices where id = own) <> current_setting('qa.i_s')::uuid then
    raise exception 'El asesor por defecto no es quien registra';
  end if;
  update public.invoices set status = 'issued' where id = own;
  if (select count(*) from public.invoices) <> 3 then raise exception 'El asesor no ve las facturas de la cuenta'; end if;
  update public.invoices set notes = 'Intento' where number = 'FV-300';
  if exists (select 1 from public.invoices where notes = 'Intento') then raise exception 'El asesor editó una factura ajena'; end if;
  begin
    perform public.save_invoice((select id from public.invoices where number = 'FV-300'), jsonb_build_object('number', 'FV-300', 'contact_id', contact),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'El asesor guardó líneas en una factura ajena';
  exception when raise_exception then
    if sqlerrm = 'El asesor guardó líneas en una factura ajena' then raise; end if;
  end;
end;
$$;

-- Informe de ventas por asesor: solo emitidas y pagadas, por fecha de emisión.
do $$
begin
  if (select row(invoice_count, total, paid_total) from public.invoice_sales_by_owner('2026-10-01', '2026-10-31')
      where owner_id = current_setting('qa.i_s')::uuid) is distinct from row(2::bigint, 169000.00, 119000.00)::record then
    raise exception 'Informe por asesor inesperado: %', (select array_agg(row(owner_id, invoice_count, total, paid_total)) from public.invoice_sales_by_owner('2026-10-01', '2026-10-31'));
  end if;
  if exists (select 1 from public.invoice_sales_by_owner() where owner_id = current_setting('qa.i_a')::uuid) then
    raise exception 'El informe contó un borrador';
  end if;
  if exists (select 1 from public.invoice_sales_by_owner('2026-11-01', null)) then raise exception 'El informe ignoró las fechas'; end if;
end;
$$;

-- Datos como en HubSpot: número sugerido, cédula, vendedor y punto de venta (editables tras emitir).
do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.factura@example.invalid');
  own uuid;
begin
  if public.next_invoice_number() is distinct from 'FV-301' then
    raise exception 'Número sugerido inesperado: %', public.next_invoice_number();
  end if;
  own := public.save_invoice(null, jsonb_build_object('number', public.next_invoice_number(), 'contact_id', contact,
      'client_document', ' 1010 ', 'client_contact_info', 'ana@example.invalid 3001234567', 'seller_name', 'ANA', 'point_of_sale', 'Principal'),
    jsonb_build_array(jsonb_build_object('name', 'Asesoría', 'quantity', 1, 'unit_price', 1)));
  if (select row(number, client_document, client_contact_info, seller_name, point_of_sale) from public.invoices where id = own)
      is distinct from row('FV-301'::text, '1010'::text, 'ana@example.invalid 3001234567'::text, 'ANA'::text, 'Principal'::text) then
    raise exception 'No se guardaron los datos de la venta';
  end if;
  if public.next_invoice_number() is distinct from 'FV-302' then raise exception 'El número sugerido no avanzó'; end if;
  if (select array_agg(p) from public.invoice_points_of_sale() p) is distinct from array['Principal'] then
    raise exception 'Puntos de venta inesperados';
  end if;
  update public.invoices set status = 'issued' where id = own;
  -- Emitida, el asesor ya no la corrige, ni la anula, ni registra su pago: eso es de «Gestionar facturas».
  update public.invoices set seller_name = 'OTRO', point_of_sale = null where id = own;
  update public.invoices set status = 'cancelled' where id = own;
  if (select row(seller_name, status) from public.invoices where id = own) is distinct from row('ANA'::text, 'issued'::text) then
    raise exception 'El asesor cambió una factura emitida sin el permiso';
  end if;
  begin
    perform public.register_invoice_payment(own, '2026-10-20');
    raise exception 'El asesor registró un pago sin el permiso';
  exception when insufficient_privilege then null;
  end;
  perform set_config('qa.i_own', own::text, true);
end;
$$;

-- Con el permiso individual «Gestionar facturas», el mismo asesor corrige la emitida y registra el pago.
reset role;
insert into public.user_permissions(user_id, organization_id, can_manage_invoices)
values (current_setting('qa.i_s')::uuid, current_setting('qa.i_org_a')::uuid, true);
set local role authenticated;
do $$
declare
  own uuid := current_setting('qa.i_own')::uuid;
begin
  update public.invoices set seller_name = 'OTRO', point_of_sale = null where id = own;
  if (select seller_name from public.invoices where id = own) <> 'OTRO' then raise exception 'No se corrigió el vendedor tras emitir'; end if;
  perform public.register_invoice_payment(own, '2026-10-20');
  if (select row(status, paid_by) from public.invoices where id = own) is distinct from row('paid'::text, current_setting('qa.i_s')::uuid) then
    raise exception 'No quedó registrado el pago con quien lo hizo';
  end if;
  update public.invoices set status = 'issued', paid_on = null where id = own;
  if (select paid_by from public.invoices where id = own) is not null then raise exception 'Al revertir el pago no se borró quién lo registró'; end if;
end;
$$;

-- Otra cuenta no ve ni toca las facturas de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.i_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if public.next_invoice_number() is not null then raise exception 'B recibió un número de A'; end if;
  if exists (select 1 from public.invoices) or exists (select 1 from public.invoice_items) then raise exception 'B ve facturas de A'; end if;
  if exists (select 1 from public.invoice_sales_by_owner()) then raise exception 'B ve el informe de A'; end if;
  update public.invoices set notes = 'B';
  begin
    insert into public.invoice_items(organization_id, invoice_id, name, quantity, unit_price, created_by)
    values (current_setting('qa.i_org_a')::uuid, current_setting('qa.i_invoice')::uuid, 'Intruso', 1, 1, current_setting('qa.i_b')::uuid);
    raise exception 'B agregó una línea en A';
  exception when insufficient_privilege or raise_exception then
    if sqlerrm = 'B agregó una línea en A' then raise; end if;
  end;
end;
$$;
reset role;
do $$
begin
  if exists (select 1 from public.invoices where notes = 'B') then raise exception 'B editó una factura de A'; end if;
end;
$$;
select 'PASS: facturas, líneas, totales calculados, estados, permisos por asesor, informe por asesor, datos de HubSpot y número sugerido, y aislamiento por organization_id' as result;
rollback;
