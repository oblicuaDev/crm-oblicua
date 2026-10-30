begin;
select set_config('qa.d_a', gen_random_uuid()::text, true);
select set_config('qa.d_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.d_a')::uuid, current_setting('qa.d_a') || '@example.invalid', '{"first_name":"Dapta","last_name":"A","job_title":"Admin","organization_name":"QA Dapta A","organization_nit":"999990000002001"}'),
  (current_setting('qa.d_b')::uuid, current_setting('qa.d_b') || '@example.invalid', '{"first_name":"Dapta","last_name":"B","job_title":"Admin","organization_name":"QA Dapta B","organization_nit":"999990000002002"}');
select set_config('qa.d_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.d_a')::uuid), true);
select set_config('qa.d_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.d_b')::uuid), true);

-- Datos de la cuenta A como los crea la interfaz.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.d_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.d_org_a')::uuid, 'Proceso de Visa', current_setting('qa.d_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.d_org_a')::uuid, p.id, s.name, s.position, s.outcome, current_setting('qa.d_a')::uuid
from public.pipelines p, (values ('Estudio de Perfil', 0, 'open'), ('Visa Aprobada', 1, 'won'), ('Visa Negada', 2, 'lost')) as s(name, position, outcome);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values
  (current_setting('qa.d_org_a')::uuid, 'deal', 'vigencia_visa', 'Vigencia visa', 'date', current_setting('qa.d_a')::uuid),
  (current_setting('qa.d_org_a')::uuid, 'deal', 'pais_del_tramite', 'País del trámite', 'text', current_setting('qa.d_a')::uuid),
  (current_setting('qa.d_org_a')::uuid, 'contact', 'motivo_de_proxima_llamada', 'Motivo de próxima llamada', 'text', current_setting('qa.d_a')::uuid),
  (current_setting('qa.d_org_a')::uuid, 'contact', 'fecha_de_proxima_llamada', 'Fecha de próxima llamada', 'date', current_setting('qa.d_a')::uuid);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by)
values (current_setting('qa.d_org_a')::uuid, 'contact', 'ultimo_pais_de_interes', 'Último país de interés', 'select',
  array['Estados Unidos', 'Canadá'], current_setting('qa.d_a')::uuid);
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.d_org_a')::uuid, 'Ana', 'Viajera', 'ana.dapta@gmail.com', '3001234567', current_setting('qa.d_a')::uuid);
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.d_org_a')::uuid, d.name, 0, s.pipeline_id, s.id, current_setting('qa.d_a')::uuid
from (values ('Visa vence pronto', 'Estudio de Perfil'), ('Visa aprobada', 'Visa Aprobada'), ('Sin vigencia', 'Estudio de Perfil')) as d(name, stage)
join public.pipeline_stages s on s.name = d.stage;
insert into public.deal_custom_values(organization_id, deal_id, field_id, value, created_by)
select current_setting('qa.d_org_a')::uuid, d.id, f.id, v.value, current_setting('qa.d_a')::uuid
from (values ('Visa vence pronto', 'vigencia_visa', '2026-12-01'), ('Visa aprobada', 'vigencia_visa', '2027-06-01'),
  ('Visa vence pronto', 'pais_del_tramite', 'Estados Unidos'), ('Sin vigencia', 'pais_del_tramite', 'Canadá')) as v(deal, field_key, value)
join public.deals d on d.name = v.deal join public.custom_fields f on f.field_key = v.field_key;
insert into public.products(organization_id, name, code, unit_price, tax_rate, created_by)
values (current_setting('qa.d_org_a')::uuid, 'Asesoría de visa', 'ASE-01', 100000, 19, current_setting('qa.d_a')::uuid);
-- Una factura previa marca la numeración de la cuenta.
select public.save_invoice(null, jsonb_build_object('number', 'VF-0009', 'contact_id', (select id from public.contacts where email = 'ana.dapta@gmail.com')),
  jsonb_build_array(jsonb_build_object('name', 'Previa', 'quantity', 1, 'unit_price', 1000)));
insert into public.attachments(organization_id, deal_id, storage_path, file_name, mime_type, size_bytes, created_by)
select current_setting('qa.d_org_a')::uuid, d.id, current_setting('qa.d_org_a') || '/hubspot/555.pdf', 'premium.pdf', 'application/pdf', 1000, current_setting('qa.d_a')::uuid
from public.deals d where d.name = 'Visa vence pronto';
reset role;
-- Orden de creación conocido (la búsqueda devuelve el más reciente primero).
update public.deals set created_at = now() - case name when 'Visa vence pronto' then interval '3 days'
  when 'Visa aprobada' then interval '2 days' else interval '1 day' end
where organization_id = current_setting('qa.d_org_a')::uuid;

-- Cuenta B: un contacto y un negocio que A nunca debe tocar.
insert into public.contacts(organization_id, first_name, last_name, email, phone, owner_id, created_by)
values (current_setting('qa.d_org_b')::uuid, 'Beto', 'Otra', 'beto.dapta@gmail.com', '3001234567', current_setting('qa.d_b')::uuid, current_setting('qa.d_b')::uuid);
-- Archivo histórico de HubSpot: el file_id 555 era archivo_asesoria_premium del negocio.
insert into hubspot_archive.records(organization_id, object_type, hubspot_id, properties, crm_table, crm_id, status)
select current_setting('qa.d_org_a')::uuid, 'deals', '9001', '{"archivo_asesoria_premium":"555","dealname":"Visa vence pronto"}', 'deals', d.id, 'importado'
from public.deals d where d.name = 'Visa vence pronto';

do $$
declare
  org uuid := current_setting('qa.d_org_a')::uuid;
  org_b uuid := current_setting('qa.d_org_b')::uuid;
  uid uuid := current_setting('qa.d_a')::uuid;
  v_contact uuid := (select id from public.contacts where email = 'ana.dapta@gmail.com');
  v_contact_b uuid := (select id from public.contacts where email = 'beto.dapta@gmail.com');
  v_soon uuid := (select id from public.deals where name = 'Visa vence pronto');
  v_approved uuid := (select id from public.deals where name = 'Visa aprobada');
  v_none uuid := (select id from public.deals where name = 'Sin vigencia');
  result jsonb;
  found uuid[];
  attachment record;
begin
  -- Contacto por id: correo nuevo, un campo que se llena y uno que se vacía.
  perform public.integration_update_contact(org, uid, v_contact,
    '{"custom_fields":{"motivo_de_proxima_llamada":"Asesoría inicial","fecha_de_proxima_llamada":"2026-11-20"}}');
  result := public.integration_update_contact(org, uid, v_contact,
    '{"email":"Ana.Nueva@Gmail.com","custom_fields":{"motivo_de_proxima_llamada":"Seguimiento","fecha_de_proxima_llamada":null,"ultimo_pais_de_interes":"canada"}}');
  if result->>'email' <> 'ana.nueva@gmail.com' or result->>'first_name' <> 'Ana'
      or result->'custom_fields' <> '{"motivo_de_proxima_llamada":"Seguimiento","ultimo_pais_de_interes":"Canadá"}'::jsonb then
    raise exception 'Contacto actualizado inesperado: %', result;
  end if;
  -- Fecha en milisegundos (Retell): 02:00 UTC del 21 de noviembre es el 20 en Bogotá.
  result := public.integration_update_contact(org, uid, v_contact, jsonb_build_object('custom_fields', jsonb_build_object(
    'fecha_de_proxima_llamada', (extract(epoch from timestamptz '2026-11-21 02:00:00Z') * 1000)::bigint::text,
    'ultimo_pais_de_interes', 'ESTADOS UNIDOS')));
  if result->'custom_fields'->>'fecha_de_proxima_llamada' <> '2026-11-20' or result->'custom_fields'->>'ultimo_pais_de_interes' <> 'Estados Unidos' then
    raise exception 'Conversión de campos inesperada: %', result->'custom_fields';
  end if;
  begin
    perform public.integration_update_contact(org, uid, v_contact, '{"custom_fields":{"ultimo_pais_de_interes":"marte"}}');
    raise exception 'Se aceptó una opción inexistente';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó una opción inexistente' then raise; end if;
  end;
  begin
    perform public.integration_update_contact(org, uid, v_contact_b, '{"first_name":"Robado"}');
    raise exception 'A editó un contacto de B';
  exception when no_data_found then null;
  end;

  -- Notas: una por registro, con el HTML que arma crm-api y la fecha de la llamada.
  result := public.integration_create_notes(org, uid, jsonb_build_object('body_html', '<p>Resumen</p>', 'created_at', '2026-11-07T15:00:00Z',
    'deal_ids', jsonb_build_array(v_soon), 'contact_ids', jsonb_build_array(v_contact)));
  if jsonb_array_length(result) <> 2
      or (select count(*) from public.activities where activity_type = 'note' and body_html = '<p>Resumen</p>'
        and created_at = '2026-11-07T15:00:00Z' and (deal_id = v_soon or contact_id = v_contact)) <> 2 then
    raise exception 'Notas inesperadas: %', result;
  end if;
  begin
    perform public.integration_create_notes(org, uid, jsonb_build_object('body_html', '<p>x</p>', 'contact_ids', jsonb_build_array(v_contact_b)));
    raise exception 'Se creó una nota en un contacto de B';
  exception when raise_exception then
    if sqlerrm <> 'Algún contacto de contact_ids no existe en la cuenta' then raise; end if;
  end;

  -- Tarea: tipo por clave de sistema, responsable por defecto (quien creó la llave) y asociaciones.
  result := public.integration_create_task(org, uid, jsonb_build_object('title', 'Llamar al cliente', 'description', E'Seguimiento\n\nPrioridad: Alta',
    'type', 'call', 'due_at', '2026-11-10T15:00:00Z', 'contact_ids', jsonb_build_array(v_contact), 'deal_ids', jsonb_build_array(v_soon)));
  if result->'type'->>'system_key' <> 'call' or result->'assignees'->0->>'id' <> uid::text or result->'contact_ids'->>0 <> v_contact::text
      or result->'deal_ids'->>0 <> v_soon::text or (result->>'due_at')::timestamptz <> '2026-11-10T15:00:00Z' then
    raise exception 'Tarea inesperada: %', result;
  end if;
  if (public.integration_create_task(org, uid, '{"title":"Sin tipo"}'))->'type'->>'system_key' <> 'call' then
    raise exception 'Sin tipo no tomó el primero de la cuenta';
  end if;
  begin
    perform public.integration_create_task(org, uid, '{"title":"X","assignee_emails":["nadie@example.invalid"]}');
    raise exception 'Se aceptó un responsable ajeno';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un responsable ajeno' then raise; end if;
  end;
  begin
    perform public.integration_create_task(org, uid, '{"title":"X","type":"Inventado"}');
    raise exception 'Se aceptó un tipo inexistente';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un tipo inexistente' then raise; end if;
  end;

  -- Búsqueda: ventana de fechas en milisegundos (como el flujo de vigencia) y etapa por nombre.
  found := array(select deal_id from public.integration_search_deals(org, jsonb_build_object('filter_groups', jsonb_build_array(
    jsonb_build_object('filters', jsonb_build_array(
      jsonb_build_object('property', 'vigencia_visa', 'operator', 'BETWEEN',
        'value', (extract(epoch from timestamptz '2026-11-15 05:00:00Z') * 1000)::bigint::text,
        'high_value', (extract(epoch from timestamptz '2026-12-15 05:00:00Z') * 1000)::bigint::text),
      jsonb_build_object('property', 'stage_id', 'operator', 'NEQ', 'value', 'Visa Aprobada')))))));
  if found is distinct from array[v_soon] then raise exception 'Ventana de vigencia inesperada: %', found; end if;
  -- Grupos con O; NEQ incluye negocios sin el valor; orden: más reciente primero.
  found := array(select deal_id from public.integration_search_deals(org, '{"filter_groups":[
    {"filters":[{"property":"pais_del_tramite","operator":"EQ","value":"estados unidos"}]},
    {"filters":[{"property":"vigencia_visa","operator":"NOT_HAS_PROPERTY"}]}]}'));
  if found is distinct from array[v_none, v_soon] then raise exception 'Grupos con O inesperados: %', found; end if;
  found := array(select deal_id from public.integration_search_deals(org, jsonb_build_object('filter_groups', jsonb_build_array(
    jsonb_build_object('filters', jsonb_build_array(jsonb_build_object('property', 'vigencia_visa', 'operator', 'NEQ', 'value', '2026-12-01')))))));
  if found is distinct from array[v_none, v_approved] then raise exception 'NEQ inesperado: %', found; end if;
  if (select count(*) from public.integration_search_deals(org, '{"limit":1,"offset":1}')) <> 1
      or (select total from public.integration_search_deals(org, '{"limit":1}')) <> 3 then
    raise exception 'Paginación de la búsqueda inesperada';
  end if;
  if exists (select 1 from public.integration_search_deals(org_b, '{}')) then raise exception 'B encontró negocios de A'; end if;
  begin
    perform public.integration_search_deals(org, '{"filter_groups":[{"filters":[{"property":"inventada","operator":"HAS_PROPERTY"}]}]}');
    raise exception 'Se aceptó una propiedad desconocida';
  exception when raise_exception then
    if sqlerrm <> 'Propiedad desconocida: inventada' then raise; end if;
  end;
  begin
    perform public.integration_search_deals(org, '{"filter_groups":[{"filters":[{"property":"stage_id","operator":"LT","value":"x"}]}]}');
    raise exception 'Se aceptó LT en la etapa';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó LT en la etapa' then raise; end if;
  end;
  begin
    perform public.integration_search_deals(org, '{"filter_groups":[{"filters":[{"property":"vigencia_visa","operator":"GT","value":"no es fecha"}]}]}');
    raise exception 'Se aceptó una fecha inválida';
  exception when invalid_datetime_format or datetime_field_overflow then null;
  end;
  -- Un valor con comillas no rompe la consulta (se pasa como literal).
  if exists (select 1 from public.integration_search_deals(org, $j${"filter_groups":[{"filters":[{"property":"name","operator":"EQ","value":"x') or true --"}]}]}$j$)) then
    raise exception 'Inyección en la búsqueda';
  end if;

  -- Adjuntos: el importado se reconoce como archivo_asesoria_premium; B no los ve.
  select * into attachment from public.integration_deal_attachments(org, v_soon);
  if attachment.file_name <> 'premium.pdf' or attachment.hubspot_property is distinct from 'archivo_asesoria_premium' then
    raise exception 'Adjunto inesperado: %', attachment;
  end if;
  if exists (select 1 from public.integration_deal_attachments(org, v_none)) then raise exception 'Adjuntos de más'; end if;
  begin
    perform public.integration_deal_attachments(org_b, v_soon);
    raise exception 'B leyó adjuntos de A';
  exception when no_data_found then null;
  end;

  -- Factura: numeración siguiente, producto por código con su precio e IVA, emitida.
  result := public.integration_create_invoice(org, uid, jsonb_build_object('status', 'issued', 'contact_id', v_contact, 'deal_id', v_soon,
    'client_contact_info', 'ana.nueva@gmail.com 3001234567', 'items', jsonb_build_array(jsonb_build_object('product_code', 'ase-01', 'quantity', 1))));
  if result->>'number' <> 'VF-0010' or result->>'status' <> 'issued' or (result->>'total')::numeric <> 119000
      or result->'items'->0->>'product_code' <> 'ASE-01' or result->'owner'->>'id' <> uid::text then
    raise exception 'Factura inesperada: %', result;
  end if;
  if (public.integration_create_invoice(org, uid, jsonb_build_object('contact_id', v_contact,
      'items', jsonb_build_array(jsonb_build_object('name', 'Trámite', 'unit_price', 50000, 'quantity', 2)))))->>'number' <> 'VF-0011' then
    raise exception 'La numeración no siguió';
  end if;
  begin
    perform public.integration_create_invoice(org, uid, jsonb_build_object('number', 'VF-0010', 'contact_id', v_contact,
      'items', jsonb_build_array(jsonb_build_object('name', 'X', 'unit_price', 1, 'quantity', 1))));
    raise exception 'Se repitió un número de factura';
  exception when unique_violation then null;
  end;
  begin
    perform public.integration_create_invoice(org, uid, jsonb_build_object('contact_id', v_contact,
      'items', jsonb_build_array(jsonb_build_object('product_code', 'NO-EXISTE', 'quantity', 1))));
    raise exception 'Se aceptó un producto inexistente';
  exception when raise_exception then
    if sqlerrm <> 'Producto no encontrado: NO-EXISTE' then raise; end if;
  end;
  begin
    perform public.integration_create_invoice(org, uid, jsonb_build_object('contact_id', v_contact_b,
      'items', jsonb_build_array(jsonb_build_object('product_code', 'ASE-01', 'quantity', 1))));
    raise exception 'Se facturó a un contacto de B';
  exception when raise_exception then
    if sqlerrm <> 'Algún contacto de contact_ids no existe en la cuenta' then raise; end if;
  end;
  begin
    perform public.integration_create_invoice(org_b, current_setting('qa.d_b')::uuid, jsonb_build_object('contact_id', v_contact_b,
      'items', jsonb_build_array(jsonb_build_object('name', 'X', 'unit_price', 1, 'quantity', 1))));
    raise exception 'B sin facturas obtuvo número';
  exception when raise_exception then
    if sqlerrm = 'B sin facturas obtuvo número' then raise; end if;
  end;

  -- Productos en la forma de los webhooks.
  if (select p->>'code' from public.integration_objects(org, 'product', array(select id from public.products where code = 'ASE-01')) p) <> 'ASE-01' then
    raise exception 'Producto por API inesperado';
  end if;
end;
$$;
select 'PASS: API para Dapta (contacto por id, notas, tareas, búsqueda de negocios, adjuntos, facturas) y aislamiento por organization_id' as result;
rollback;
