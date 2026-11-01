begin;
-- Cotizaciones y comentarios de actividades (20261125090000). Todo se revierte.
select set_config('qa.q_a', gen_random_uuid()::text, true);
select set_config('qa.q_s', gen_random_uuid()::text, true);
select set_config('qa.q_t', gen_random_uuid()::text, true);
select set_config('qa.q_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.q_a')::uuid, current_setting('qa.q_a') || '@example.invalid', '{"first_name":"Cotiza","last_name":"A","job_title":"Gerencia","organization_name":"QA Cotizaciones A","organization_nit":"999990000002901"}'),
  (current_setting('qa.q_s')::uuid, current_setting('qa.q_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Cotizaciones S","organization_nit":"999990000002902"}'),
  (current_setting('qa.q_t')::uuid, current_setting('qa.q_t') || '@example.invalid', '{"first_name":"Asesor","last_name":"T","job_title":"Ventas","organization_name":"QA Cotizaciones T","organization_nit":"999990000002903"}'),
  (current_setting('qa.q_b')::uuid, current_setting('qa.q_b') || '@example.invalid', '{"first_name":"Otra","last_name":"B","job_title":"Ventas","organization_name":"QA Cotizaciones B","organization_nit":"999990000002904"}');
select set_config('qa.q_org', (select organization_id::text from public.profiles where id = current_setting('qa.q_a')::uuid), true);
-- S y T son asesores de ventas de la cuenta A.
update public.profiles set organization_id = current_setting('qa.q_org')::uuid, role = 'sales'
  where id in (current_setting('qa.q_s')::uuid, current_setting('qa.q_t')::uuid);
-- Destino de webhooks suscrito a las cotizaciones.
insert into public.webhook_endpoints(organization_id, name, url, events, created_by)
values (current_setting('qa.q_org')::uuid, 'Cotizaciones', 'https://hooks.example.com/cotizaciones',
  array['quote.sent', 'quote.accepted', 'quote.rejected'], current_setting('qa.q_a')::uuid);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.q_org')::uuid, 'Ana', 'Cliente', 'ana.cotiza@example.invalid', '3001234567', current_setting('qa.q_a')::uuid);
insert into public.products(organization_id, name, code, unit_price, tax_rate, created_by)
values (current_setting('qa.q_org')::uuid, 'Asesoría visa', 'ASE', 100000, 19, current_setting('qa.q_a')::uuid);

-- S crea dos cotizaciones: números consecutivos y totales calculados por la base.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_s'), 'role', 'authenticated')::text, true);
do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.cotiza@example.invalid');
  product uuid := (select id from public.products where code = 'ASE');
  q1 uuid; q2 uuid;
begin
  q1 := public.save_quote(null, jsonb_build_object('title', 'Visa familiar', 'contact_id', contact, 'expires_on', current_date + 15),
    jsonb_build_array(
      jsonb_build_object('product_id', product, 'name', 'Asesoría visa', 'quantity', 2, 'unit_price', 100000, 'discount_pct', 10, 'tax_rate', 19),
      jsonb_build_object('name', 'Traducción', 'quantity', 1, 'unit_price', 20000, 'tax_rate', 0)));
  q2 := public.save_quote(null, jsonb_build_object('title', 'Segunda', 'contact_id', contact),
    jsonb_build_array(jsonb_build_object('name', 'Algo', 'quantity', 1, 'unit_price', 1000)));
  perform set_config('qa.q1', q1::text, true);
  perform set_config('qa.q2', q2::text, true);
  if (select number from public.quotes where id = q1) <> 'COT-0001' or (select number from public.quotes where id = q2) <> 'COT-0002' then
    raise exception 'Numeración inesperada';
  end if;
  -- 2 × 100.000 − 10 % = 180.000 + IVA 34.200; traducción 20.000 sin IVA.
  if (select row(subtotal, discount_total, tax_total, total) from public.quotes where id = q1)
      is distinct from row(200000.00, 20000.00, 34200.00, 234200.00)::record then
    raise exception 'Totales inesperados';
  end if;
  if (select owner_id from public.quotes where id = q1) <> current_setting('qa.q_s')::uuid then
    raise exception 'El asesor debe ser quien la crea';
  end if;
  -- El número no lo elige el cliente ni cambia después.
  begin
    update public.quotes set number = 'X' where id = q1;
    raise exception 'El número no debe poder cambiarse';
  exception when insufficient_privilege then null;
  end;
  -- De borrador no se salta a aceptada.
  begin
    update public.quotes set status = 'accepted' where id = q1;
    raise exception 'draft → accepted no debe permitirse';
  exception when raise_exception then
    if sqlerrm <> 'Cambio de estado no permitido' then raise; end if;
  end;
end $$;

-- T (otro asesor de ventas) la ve pero no la edita.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_t'), 'role', 'authenticated')::text, true);
do $$
begin
  if not exists (select 1 from public.quotes where id = current_setting('qa.q1')::uuid) then
    raise exception 'Los miembros de la cuenta deben ver las cotizaciones';
  end if;
  begin
    perform public.save_quote(current_setting('qa.q1')::uuid, jsonb_build_object('title', 'Ajena', 'contact_id', (select contact_id from public.quotes where id = current_setting('qa.q1')::uuid)),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Otro asesor no debe editar la cotización';
  exception when raise_exception then
    if sqlerrm not like 'La cotización no existe o no tienes permiso%' then raise; end if;
  end;
end $$;

-- S la envía: fecha de envío, líneas bloqueadas, envío por correo registrado y evento de webhook.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_s'), 'role', 'authenticated')::text, true);
do $$
declare
  q1 uuid := current_setting('qa.q1')::uuid;
begin
  update public.quotes set status = 'sent' where id = q1;
  if (select sent_at from public.quotes where id = q1) is null then raise exception 'Falta la fecha de envío'; end if;
  begin
    perform public.save_quote(q1, jsonb_build_object('title', 'Visa familiar', 'contact_id', (select contact_id from public.quotes where id = q1)),
      jsonb_build_array(jsonb_build_object('name', 'X', 'quantity', 1, 'unit_price', 1)));
    raise exception 'Una enviada no debe cambiar sus líneas';
  exception when raise_exception then
    if sqlerrm <> 'Solo se cambian las líneas de una cotización en borrador' then raise; end if;
  end;
  insert into public.quote_sends(organization_id, quote_id, recipient) values (current_setting('qa.q_org')::uuid, q1, 'ana.cotiza@example.invalid');
  -- Aceptarla registra la respuesta; aceptada no se elimina.
  update public.quotes set status = 'accepted' where id = q1;
  if (select decided_at from public.quotes where id = q1) is null then raise exception 'Falta la fecha de respuesta'; end if;
  begin
    update public.quotes set deleted_at = now(), deleted_by = current_setting('qa.q_s')::uuid where id = q1;
    raise exception 'Una aceptada no debe eliminarse';
  exception when check_violation then null;
  end;
end $$;

reset role;
do $$
begin
  if (select array_agg(event order by event) from public.webhook_deliveries
      where object_type = 'quote' and object_id = current_setting('qa.q1')::uuid) is distinct from array['quote.accepted', 'quote.sent'] then
    raise exception 'Eventos de webhook inesperados: %', (select array_agg(event) from public.webhook_deliveries where object_type = 'quote');
  end if;
  if (oblicua_private.webhook_object('quote', current_setting('qa.q1')::uuid)->>'total')::numeric <> 234200
    or jsonb_array_length(oblicua_private.webhook_object('quote', current_setting('qa.q1')::uuid)->'items') <> 2 then
    raise exception 'El payload de la cotización no trae total o líneas';
  end if;
  -- Los demás objetos siguen saliendo de la función anterior.
  if oblicua_private.webhook_object('contact', (select contact_id from public.quotes where id = current_setting('qa.q1')::uuid))->>'email' <> 'ana.cotiza@example.invalid' then
    raise exception 'webhook_object dejó de resolver contactos';
  end if;
end $$;
set local role authenticated;

-- Convertir en factura: borrador con las mismas líneas y total, una sola vez.
do $$
declare
  q1 uuid := current_setting('qa.q1')::uuid;
  invoice uuid;
begin
  begin
    perform public.convert_quote_to_invoice(current_setting('qa.q2')::uuid, 'FV-1');
    raise exception 'Solo una aceptada se factura';
  exception when raise_exception then
    if sqlerrm <> 'Solo se factura una cotización aceptada' then raise; end if;
  end;
  invoice := public.convert_quote_to_invoice(q1, 'FV-1');
  if (select row(status, total, contact_id, owner_id) from public.invoices where id = invoice)
      is distinct from (select row('draft'::text, total, contact_id, owner_id) from public.quotes where id = q1) then
    raise exception 'La factura no copió la cotización';
  end if;
  if (select count(*) from public.invoice_items where invoice_id = invoice and deleted_at is null) <> 2
    or (select invoice_id from public.quotes where id = q1) <> invoice then
    raise exception 'Faltan líneas o el enlace con la factura';
  end if;
  begin
    perform public.convert_quote_to_invoice(q1, 'FV-2');
    raise exception 'No debe facturarse dos veces';
  exception when raise_exception then
    if sqlerrm <> 'La cotización ya tiene factura' then raise; end if;
  end;
  -- Si se elimina el borrador de factura, se puede volver a facturar.
  update public.invoices set deleted_at = now(), deleted_by = current_setting('qa.q_s')::uuid where id = invoice;
  if public.convert_quote_to_invoice(q1, 'FV-3') is null then raise exception 'Debe poder facturarse de nuevo'; end if;

  -- La segunda: rechazada no se envía por correo; vuelve a borrador para corregirla.
  update public.quotes set status = 'sent' where id = current_setting('qa.q2')::uuid;
  update public.quotes set status = 'rejected' where id = current_setting('qa.q2')::uuid;
  begin
    insert into public.quote_sends(organization_id, quote_id, recipient) values (current_setting('qa.q_org')::uuid, current_setting('qa.q2')::uuid, 'x@example.invalid');
    raise exception 'Una rechazada no debe enviarse';
  exception when insufficient_privilege then null;
  end;
  update public.quotes set status = 'draft' where id = current_setting('qa.q2')::uuid;
  if (select decided_at from public.quotes where id = current_setting('qa.q2')::uuid) is not null then
    raise exception 'Al volver a borrador se borra la respuesta';
  end if;
end $$;

-- Otra cuenta no ve nada.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.quotes) or exists (select 1 from public.quote_items) or exists (select 1 from public.quote_sends) then
    raise exception 'Otra cuenta no debe ver las cotizaciones';
  end if;
end $$;

-- API: crea con el código del producto, la marca enviada y sigue la numeración.
reset role;
do $$
declare
  result jsonb := public.integration_create_quote(current_setting('qa.q_org')::uuid, current_setting('qa.q_a')::uuid, jsonb_build_object(
    'title', 'Desde la API', 'status', 'sent', 'contact_id', (select id from public.contacts where email = 'ana.cotiza@example.invalid'),
    'items', jsonb_build_array(jsonb_build_object('product_code', 'ase', 'quantity', 1))));
begin
  if result->>'number' <> 'COT-0003' or result->>'status' <> 'sent' or (result->>'total')::numeric <> 119000 then
    raise exception 'Cotización de la API inesperada: %', result;
  end if;
  if not ('quotes:write' = any(oblicua_private.api_scopes())) then raise exception 'Falta el permiso quotes:write'; end if;
end $$;

-- Comentarios: los ve la cuenta, los edita y elimina solo el autor.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_a'), 'role', 'authenticated')::text, true);
insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
values (current_setting('qa.q_org')::uuid, 'note', (select id from public.contacts where email = 'ana.cotiza@example.invalid'), '<p>Nota</p>', current_setting('qa.q_a')::uuid);
insert into public.activity_comments(organization_id, activity_id, body)
values (current_setting('qa.q_org')::uuid, (select id from public.activities where body_html = '<p>Nota</p>'), 'Primer comentario');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_s'), 'role', 'authenticated')::text, true);
do $$
begin
  if (select count(*) from public.activity_comments) <> 1 then raise exception 'La cuenta debe ver el comentario'; end if;
  update public.activity_comments set body = 'Editado por otro';
  if exists (select 1 from public.activity_comments where body = 'Editado por otro') then raise exception 'Solo el autor edita'; end if;
  begin
    insert into public.activity_comments(organization_id, activity_id, body)
    values (current_setting('qa.q_org')::uuid, gen_random_uuid(), 'Sin actividad');
    raise exception 'No debe comentarse una actividad inexistente';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
end $$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.activity_comments) then raise exception 'Otra cuenta no debe ver comentarios'; end if;
end $$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.q_a'), 'role', 'authenticated')::text, true);
update public.activity_comments set body = 'Editado';
update public.activity_comments set deleted_at = now(), deleted_by = current_setting('qa.q_a')::uuid;
do $$
begin
  if exists (select 1 from public.activity_comments) then raise exception 'El autor debe poder eliminar su comentario'; end if;
end $$;

reset role;
rollback;
