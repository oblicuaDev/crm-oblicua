begin;
select set_config('qa.w_a', gen_random_uuid()::text, true);
select set_config('qa.w_s', gen_random_uuid()::text, true);
select set_config('qa.w_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.w_a')::uuid, current_setting('qa.w_a') || '@example.invalid', '{"first_name":"Webhooks","last_name":"A","job_title":"Admin","organization_name":"QA Webhooks A","organization_nit":"999990000001901"}'),
  (current_setting('qa.w_s')::uuid, current_setting('qa.w_s') || '@example.invalid', '{"first_name":"Ventas","last_name":"S","job_title":"Ventas","organization_name":"QA Webhooks S","organization_nit":"999990000001902"}'),
  (current_setting('qa.w_b')::uuid, current_setting('qa.w_b') || '@example.invalid', '{"first_name":"Webhooks","last_name":"B","job_title":"Admin","organization_name":"QA Webhooks B","organization_nit":"999990000001903"}');
select set_config('qa.w_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.w_a')::uuid), true);
select set_config('qa.w_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.w_b')::uuid), true);
-- S es usuario de ventas de la cuenta A.
update public.profiles set organization_id = current_setting('qa.w_org_a')::uuid, role = 'sales' where id = current_setting('qa.w_s')::uuid;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.w_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.w_org_a')::uuid, 'Visas', current_setting('qa.w_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.w_org_a')::uuid, p.id, s.name, s.position, s.outcome, current_setting('qa.w_a')::uuid
from public.pipelines p, (values ('Nuevo', 0, 'open'), ('Aprobada', 1, 'won')) as s(name, position, outcome) where p.name = 'Visas';
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by)
values (current_setting('qa.w_org_a')::uuid, 'contact', 'documento', 'Documento de identidad', 'digits', current_setting('qa.w_a')::uuid);

do $$
declare
  endpoint uuid;
  v_secret text;
begin
  -- Destino: solo https, eventos del catálogo (nombres de HubSpot) y propertyChange con al menos una propiedad.
  begin
    insert into public.webhook_endpoints(organization_id, name, url, events, created_by)
    values (current_setting('qa.w_org_a')::uuid, 'Inseguro', 'http://example.com/hook', array['contact.creation'], current_setting('qa.w_a')::uuid);
    raise exception 'Se aceptó un destino http';
  exception when check_violation then null;
  end;
  begin
    insert into public.webhook_endpoints(organization_id, name, url, events, created_by)
    values (current_setting('qa.w_org_a')::uuid, 'Anterior', 'https://example.com/hook', array['contact.created'], current_setting('qa.w_a')::uuid);
    raise exception 'Se aceptó un evento fuera del catálogo';
  exception when check_violation then null;
  end;
  begin
    insert into public.webhook_endpoints(organization_id, name, url, events, created_by)
    values (current_setting('qa.w_org_a')::uuid, 'Sin propiedades', 'https://example.com/hook', array['deal.propertyChange'], current_setting('qa.w_a')::uuid);
    raise exception 'Se aceptó propertyChange sin propiedades';
  exception when check_violation then null;
  end;
  begin
    insert into public.webhook_endpoints(organization_id, name, url, events, properties, created_by)
    values (current_setting('qa.w_org_a')::uuid, 'Propiedad suelta', 'https://example.com/hook', array['contact.creation'], array['deal.amount'], current_setting('qa.w_a')::uuid);
    raise exception 'Se aceptó una propiedad sin su propertyChange';
  exception when check_violation then null;
  end;
  insert into public.webhook_endpoints(organization_id, name, url, events, properties, created_by)
  values (current_setting('qa.w_org_a')::uuid, 'Automatizaciones', 'https://hooks.example.com/oblicua',
    array['contact.creation', 'contact.deletion', 'contact.restore', 'contact.propertyChange', 'contact.associationChange',
      'deal.associationChange', 'deal.stage_changed', 'deal.won'],
    array['contact.phone', 'contact.documento'], current_setting('qa.w_a')::uuid)
  returning id into endpoint;
  perform set_config('qa.w_endpoint', endpoint::text, true);
  -- El secreto no se lee con SELECT; se revela y se rota con funciones de administrador.
  begin
    perform secret from public.webhook_endpoints;
    raise exception 'El navegador leyó el secreto';
  exception when insufficient_privilege then null;
  end;
  v_secret := public.webhook_endpoint_secret(endpoint);
  if v_secret !~ '^[0-9a-f]{64}$' then raise exception 'Secreto inesperado'; end if;
  if public.rotate_webhook_secret(endpoint) = v_secret then raise exception 'No se rotó el secreto'; end if;
end;
$$;

-- Eventos: se registran solo los suscritos, con espera antes del primer intento.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.w_org_a')::uuid, 'Ana', 'Viajera', 'ana.webhook@example.invalid', '3001234567', current_setting('qa.w_a')::uuid);
-- Solo la propiedad suscrita (phone), no el apellido.
update public.contacts set phone = '3109998877', last_name = 'Viajera Frecuente' where email = 'ana.webhook@example.invalid';
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.w_org_a')::uuid, c.id, f.id, '1020304050', current_setting('qa.w_a')::uuid
from public.contacts c, public.custom_fields f where c.email = 'ana.webhook@example.invalid' and f.field_key = 'documento';
-- deal.creation no está suscrito; la asociación llega por los dos lados.
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.w_org_a')::uuid, 'Visa Ana', 900000, s.pipeline_id, s.id, current_setting('qa.w_a')::uuid
from public.pipeline_stages s where s.name = 'Nuevo';
insert into public.deal_contacts(organization_id, deal_id, contact_id, created_by)
select current_setting('qa.w_org_a')::uuid, d.id, c.id, current_setting('qa.w_a')::uuid
from public.deals d, public.contacts c where d.name = 'Visa Ana' and c.email = 'ana.webhook@example.invalid';
update public.deals set stage_id = (select id from public.pipeline_stages where name = 'Aprobada') where name = 'Visa Ana';
do $$
declare
  v_contact uuid := (select id from public.contacts where email = 'ana.webhook@example.invalid');
  v_deal uuid := (select id from public.deals where name = 'Visa Ana');
begin
  -- Dos asociaciones del contacto: la empresa automática por dominio (CONTACT_TO_COMPANY) y el negocio.
  if (select array_agg(event order by event) from public.webhook_deliveries) is distinct from array['contact.associationChange', 'contact.associationChange',
      'contact.creation', 'contact.propertyChange', 'contact.propertyChange', 'contact.propertyChange', 'deal.associationChange', 'deal.stage_changed', 'deal.won'] then
    raise exception 'Eventos inesperados: %', (select array_agg(event order by event) from public.webhook_deliveries);
  end if;
  if exists (select 1 from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and payload is not null or status <> 'pending' or next_attempt_at <= now()) then
    raise exception 'El envío no quedó pendiente con espera';
  end if;
  if (select previous->>'stage_outcome' from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.won') <> 'open' then
    raise exception 'Falta la etapa anterior en deal.won';
  end if;
  -- propertyChange: el valor al crear, el cambio con su valor anterior y el campo personalizado por su clave.
  if (select array_agg(details order by details->>'propertyName', details->>'previousValue' nulls first) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.propertyChange')
      is distinct from array[
        '{"propertyName": "documento", "propertyValue": "1020304050", "previousValue": null}'::jsonb,
        '{"propertyName": "phone", "propertyValue": "3001234567", "previousValue": null}'::jsonb,
        '{"propertyName": "phone", "propertyValue": "3109998877", "previousValue": "3001234567"}'::jsonb] then
    raise exception 'propertyChange inesperado: %', (select array_agg(details) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.propertyChange');
  end if;
  if (select details from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.associationChange') is distinct from jsonb_build_object('associationType', 'DEAL_TO_CONTACT',
      'fromObjectId', v_deal, 'toObjectId', v_contact, 'associationRemoved', false, 'isPrimaryAssociation', false)
      or (select row(object_id, details->>'toObjectId') from public.webhook_deliveries
          where event = 'contact.associationChange' and details->>'associationType' = 'CONTACT_TO_DEAL')
        is distinct from row(v_contact, v_deal::text)
      or not exists (select 1 from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.associationChange' and details->>'associationType' = 'CONTACT_TO_COMPANY') then
    raise exception 'associationChange inesperado';
  end if;
  -- Quitar la asociación.
  update public.deal_contacts set deleted_at = now(), deleted_by = current_setting('qa.w_a')::uuid where deal_id = v_deal;
  if (select count(*) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event like '%.associationChange' and (details->>'associationRemoved')::boolean) <> 2 then
    raise exception 'Faltan los eventos de la asociación quitada';
  end if;
end;
$$;
-- Archivar y restaurar (la interfaz aún no archiva contactos: lo hace una integración o un script).
reset role;
update public.contacts set deleted_at = now(), deleted_by = current_setting('qa.w_a')::uuid where email = 'ana.webhook@example.invalid';
update public.contacts set deleted_at = null, deleted_by = null where email = 'ana.webhook@example.invalid';
set local role authenticated;
do $$
begin
  if (select count(*) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event in ('contact.deletion', 'contact.restore')) <> 2 then
    raise exception 'Faltan los eventos de archivo y restauración';
  end if;
  update public.contacts set phone = '3000000000' where email = 'ana.webhook@example.invalid';
end;
$$;

-- Un usuario de ventas no ve ni administra integraciones.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.w_s'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.webhook_endpoints) or exists (select 1 from public.webhook_deliveries) then
    raise exception 'Ventas ve las integraciones';
  end if;
  begin
    perform public.create_api_key('Ventas', array['contacts:read']);
    raise exception 'Ventas creó una llave';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.webhook_endpoint_secret(current_setting('qa.w_endpoint')::uuid);
    raise exception 'Ventas leyó un secreto';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Otra cuenta no ve ni toca nada de A, y sus eventos no van a destinos de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.w_b'), 'role', 'authenticated')::text, true);
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.w_org_b')::uuid, 'Beto', 'Otra', 'beto@example.invalid', '3001234567', current_setting('qa.w_b')::uuid);
do $$
begin
  if exists (select 1 from public.webhook_endpoints) or exists (select 1 from public.webhook_deliveries) then raise exception 'B ve integraciones de A'; end if;
  begin
    perform public.webhook_endpoint_secret(current_setting('qa.w_endpoint')::uuid);
    raise exception 'B leyó un secreto de A';
  exception when raise_exception then
    if sqlerrm = 'B leyó un secreto de A' then raise; end if;
  end;
  begin
    perform public.send_webhook_test(current_setting('qa.w_endpoint')::uuid);
    raise exception 'B probó un destino de A';
  exception when raise_exception then
    if sqlerrm = 'B probó un destino de A' then raise; end if;
  end;
end;
$$;
reset role;
do $$
begin
  if (select count(*) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and organization_id = current_setting('qa.w_org_b')::uuid) <> 0 then
    raise exception 'Un evento de B se registró';
  end if;
end;
$$;

-- Cola (service_role): toma, arma el payload una vez, reintenta con espera y cierra.
update public.webhook_deliveries set next_attempt_at = now() - interval '1 second' where organization_id = current_setting('qa.w_org_a')::uuid;
do $$
declare
  claimed record;
  first_payload jsonb;
  delivery uuid := (select id from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.creation');
  pending integer := (select count(*) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and status = 'pending');
  property_payload jsonb;
begin
  -- La cola es de todas las cuentas: solo cuentan los envíos de la cuenta de prueba.
  if (select count(*) from public.claim_webhook_deliveries(100) c where c.id in (
      select d.id from public.webhook_deliveries d where d.organization_id = current_setting('qa.w_org_a')::uuid)) <> pending then
    raise exception 'No se tomaron los % envíos', pending;
  end if;
  if exists (select 1 from public.claim_webhook_deliveries(100) c where c.id in (
      select d.id from public.webhook_deliveries d where d.organization_id = current_setting('qa.w_org_a')::uuid)) then
    raise exception 'Se tomó dos veces un envío bloqueado';
  end if;
  first_payload := (select payload from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery);
  if first_payload->>'event' <> 'contact.creation' or first_payload->'data'->>'email' <> 'ana.webhook@example.invalid'
      or first_payload->'data'->>'phone' <> '3000000000' or first_payload->'data'->'owner'->>'id' <> current_setting('qa.w_a')
      or first_payload->>'id' <> (select event_id::text from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery)
      or first_payload->>'objectId' <> first_payload->'data'->>'id' or (first_payload->>'occurredAt')::bigint < 1700000000000 then
    raise exception 'Payload inesperado: %', first_payload;
  end if;
  -- Los campos de HubSpot van en el primer nivel del sobre.
  property_payload := (select payload from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.propertyChange' and details->>'previousValue' = '3109998877');
  if property_payload->>'propertyName' <> 'phone' or property_payload->>'propertyValue' <> '3000000000' or property_payload->'data'->>'phone' <> '3000000000' then
    raise exception 'Payload de propertyChange inesperado: %', property_payload;
  end if;
  if (select payload->'data'->'stage'->>'outcome' from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.won') <> 'won' then
    raise exception 'deal.won sin la etapa ganada';
  end if;
  -- Falla del receptor: vuelve a pendiente con espera de 1 minuto.
  if public.complete_webhook_delivery(delivery, 500, 'error', null, 120) <> 'pending' then raise exception 'Una falla no quedó pendiente'; end if;
  if (select row(attempts, error, response_status) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery) is distinct from row(1, 'Respuesta HTTP 500'::text, 500)
      or (select next_attempt_at from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery) < now() + interval '55 seconds' then
    raise exception 'Reintento mal agendado';
  end if;
  -- El reintento envía el mismo cuerpo aunque el contacto haya cambiado.
  update public.contacts set first_name = 'Ana María' where email = 'ana.webhook@example.invalid';
  update public.webhook_deliveries set next_attempt_at = now() - interval '1 second' where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery;
  select * into claimed from public.claim_webhook_deliveries(10) c where c.id = delivery;
  if claimed.attempts <> 2 or claimed.payload <> first_payload then raise exception 'El reintento cambió el payload'; end if;
  -- En dos sentencias: dentro de una misma expresión la subconsulta no ve el cambio de la función.
  if public.complete_webhook_delivery(delivery, 200, 'ok', null, 80) <> 'success' then raise exception 'No quedó entregado'; end if;
  if (select delivered_at from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = delivery) is null then raise exception 'Sin fecha de entrega'; end if;
  -- Sin conexión en el sexto intento: queda fallido.
  update public.webhook_deliveries set attempts = 6 where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.stage_changed';
  if public.complete_webhook_delivery((select id from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.stage_changed'), null, null, 'No se pudo conectar', 10000) <> 'failed' then
    raise exception 'El último intento no quedó fallido';
  end if;
end;
$$;

-- Administración: reintento manual, prueba y desactivación.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.w_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  test_delivery uuid;
begin
  perform public.retry_webhook_delivery((select id from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.stage_changed'));
  if (select row(status, attempts) from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'deal.stage_changed') is distinct from row('pending'::text, 0) then
    raise exception 'No se reabrió el envío';
  end if;
  begin
    perform public.retry_webhook_delivery((select id from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and event = 'contact.creation'));
    raise exception 'Se reintentó un envío exitoso';
  exception when raise_exception then
    if sqlerrm = 'Se reintentó un envío exitoso' then raise; end if;
  end;
  test_delivery := public.send_webhook_test(current_setting('qa.w_endpoint')::uuid);
  if (select payload->>'event' from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = test_delivery) <> 'webhook.test' then raise exception 'Prueba sin payload'; end if;
  update public.webhook_endpoints set is_active = false where id = current_setting('qa.w_endpoint')::uuid;
  if exists (select 1 from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and status = 'pending')
      or (select error from public.webhook_deliveries where organization_id = current_setting('qa.w_org_a')::uuid and id = test_delivery) <> 'Destino desactivado' then
    raise exception 'Quedaron envíos pendientes de un destino desactivado';
  end if;
end;
$$;

-- Llaves de la API: se muestran una vez y solo se guarda su hash.
do $$
declare
  created record;
begin
  select * into created from public.create_api_key('Formulario web', array['contacts:read', 'contacts:write', 'deals:write']);
  if created.api_key !~ '^ocrm_[0-9a-f]{8}_[0-9a-f]{48}$' or created.api_key not like created.prefix || '_%' then raise exception 'Llave inesperada'; end if;
  perform set_config('qa.w_key', created.api_key, true);
  perform set_config('qa.w_key_id', created.id::text, true);
  begin
    perform key_hash from public.api_keys;
    raise exception 'El navegador leyó el hash';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_api_key('Inventada', array['contacts:delete']);
    raise exception 'Se aceptó un permiso inexistente';
  exception when check_violation then null;
  end;
end;
$$;
reset role;
do $$
declare
  key record;
  contact jsonb;
  deal jsonb;
begin
  select * into key from public.authenticate_api_key(current_setting('qa.w_key'));
  if key.organization_id <> current_setting('qa.w_org_a')::uuid or key.user_id <> current_setting('qa.w_a')::uuid
      or not ('deals:write' = any(key.scopes)) then
    raise exception 'La llave no se autenticó';
  end if;
  if exists (select 1 from public.authenticate_api_key(current_setting('qa.w_key') || 'x')) then raise exception 'Se aceptó una llave alterada'; end if;

  -- Contacto: crea y luego actualiza por correo (sin distinguir mayúsculas), con campos personalizados.
  select c.contact into contact from public.integration_upsert_contact(key.organization_id, key.user_id,
    '{"email":"juan.api@example.invalid","first_name":"Juan","last_name":"Api","phone":"3001112233","custom_fields":{"documento":"00123"}}') c;
  if contact->'custom_fields'->>'documento' <> '00123' or contact->'owner'->>'id' <> current_setting('qa.w_a') then
    raise exception 'Contacto por API inesperado: %', contact;
  end if;
  if (select c.created from public.integration_upsert_contact(key.organization_id, key.user_id, '{"email":"JUAN.API@example.invalid","phone":"3200000000"}') c) then
    raise exception 'Se duplicó el contacto';
  end if;
  if (select count(*) from public.contacts where lower(email) = 'juan.api@example.invalid') <> 1
      or (select phone from public.contacts where email = 'juan.api@example.invalid') <> '3200000000' then
    raise exception 'El correo existente no se actualizó';
  end if;
  begin
    perform public.integration_upsert_contact(key.organization_id, key.user_id, '{"email":"nuevo@example.invalid","first_name":"Sin"}');
    raise exception 'Se creó un contacto incompleto';
  exception when raise_exception then
    if sqlerrm = 'Se creó un contacto incompleto' then raise; end if;
  end;
  begin
    perform public.integration_upsert_contact(key.organization_id, key.user_id, '{"email":"juan.api@example.invalid","custom_fields":{"inventado":"1"}}');
    raise exception 'Se aceptó un campo desconocido';
  exception when raise_exception then
    if sqlerrm <> 'Campo personalizado desconocido: inventado' then raise; end if;
  end;
  begin
    perform public.integration_upsert_contact(key.organization_id, key.user_id, '{"email":"juan.api@example.invalid","owner_email":"nadie@example.invalid"}');
    raise exception 'Se aceptó un propietario ajeno';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un propietario ajeno' then raise; end if;
  end;

  -- Negocio por nombre de pipeline (primera etapa) y asociado al contacto; luego se mueve por nombre de etapa.
  deal := public.integration_create_deal(key.organization_id, key.user_id, jsonb_build_object('name', 'Visa Juan', 'amount', 1200000,
    'pipeline', 'visas', 'contact_ids', jsonb_build_array(contact->>'id')));
  if deal->'stage'->>'name' <> 'Nuevo' or deal->'contact_ids'->>0 <> contact->>'id' then raise exception 'Negocio por API inesperado: %', deal; end if;
  deal := public.integration_update_deal(key.organization_id, key.user_id, (deal->>'id')::uuid, '{"stage":"aprobada","amount":1300000}');
  if deal->'stage'->>'outcome' <> 'won' or (deal->>'amount')::bigint <> 1300000 then raise exception 'No se movió el negocio: %', deal; end if;
  begin
    perform public.integration_create_deal(key.organization_id, key.user_id, '{"name":"X","pipeline":"No existe"}');
    raise exception 'Se aceptó un pipeline inexistente';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un pipeline inexistente' then raise; end if;
  end;
  begin
    perform public.integration_create_deal(key.organization_id, key.user_id, jsonb_build_object('name', 'X', 'pipeline', 'Visas',
      'contact_ids', jsonb_build_array((select id from public.contacts where email = 'beto@example.invalid'))));
    raise exception 'Se asoció un contacto de otra cuenta';
  exception when raise_exception then
    if sqlerrm = 'Se asoció un contacto de otra cuenta' then raise; end if;
  end;
  -- Aislamiento: con la cuenta B no se lee ni se edita lo de A.
  if exists (select 1 from public.integration_objects(current_setting('qa.w_org_b')::uuid, 'deal', array[(deal->>'id')::uuid])) then
    raise exception 'B leyó un negocio de A por API';
  end if;
  begin
    perform public.integration_update_deal(current_setting('qa.w_org_b')::uuid, current_setting('qa.w_b')::uuid, (deal->>'id')::uuid, '{"name":"B"}');
    raise exception 'B editó un negocio de A por API';
  exception when no_data_found then null;
  end;
end;
$$;

-- Revocar la llave la deja sin acceso.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.w_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.api_keys set deleted_at = now(), deleted_by = current_setting('qa.w_a')::uuid where id = current_setting('qa.w_key_id')::uuid;
reset role;
do $$
begin
  if exists (select 1 from public.authenticate_api_key(current_setting('qa.w_key'))) then raise exception 'Una llave revocada sigue activa'; end if;
end;
$$;
select 'PASS: webhooks (eventos, payload, reintentos, permisos), llaves y operaciones de la API, y aislamiento por organization_id' as result;
rollback;
