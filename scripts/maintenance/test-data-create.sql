-- Crea un cliente de prueba completo para revisar el CRM en producción. Todo lleva
-- «[PRUEBA]» o cuelga del contacto «Prueba Cotizaciones» (correo test_email, que
-- recibe los envíos por correo en vez de un cliente):
--   - Contacto con todos sus campos llenos: «Información clave» y cada grupo de
--     campos de la cuenta (por ejemplo «Datos Visa Fácil»).
--   - Empresa con sus campos llenos, asociada al contacto.
--   - Negocio con sus campos llenos, en la primera etapa abierta del primer
--     pipeline, asociado al contacto y a la empresa.
--   - 3 tareas del asesor: una para mañana, una vencida y una reunión en una semana.
--   - 3 facturas (PRUEBA-0001 a 0003): borrador, emitida y pagada.
--   - 3 cotizaciones: borrador, enviada y enviada con la validez vencida.
--   - Cronología: nota, llamada, reunión y WhatsApp en el contacto (con un
--     comentario), y una nota en la empresa y otra en el negocio.
-- Los campos se llenan según su tipo, sea cual sea la configuración de la cuenta:
-- lista → primera opción, casilla → sí, fecha → en 30 días, número, dígitos y texto
-- con valores de ejemplo. Los campos de archivos se llenan adjuntando desde la ficha.
--
-- Uso: SQL Editor de Supabase, ajustar los dos correos y correr el archivo completo.
-- Para borrar todo lo que crea (y lo que se haga con ello durante la prueba):
-- test-data-delete.sql.
do $$
declare
  owner_email text := 'andreslatorrevisafacil@gmail.com';  -- asesor y responsable de todo
  test_email text := 'juliandelgadoacevedo@gmail.com';     -- correo del contacto de prueba (recibe los envíos)

  org uuid;
  owner uuid;
  contact uuid;
  company uuid;
  deal uuid;
  pipeline uuid;
  stage uuid;
  place uuid;
  method uuid;
  invoice uuid;
  note uuid;
  calendar boolean;
  today date := (now() at time zone 'America/Bogota')::date;
  numbers text[] := '{}';
  q jsonb;
begin
  select p.organization_id, p.id into org, owner
  from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = lower(owner_email) and p.deleted_at is null;
  if org is null then raise exception 'owner_email no es un usuario activo'; end if;
  if exists (select 1 from public.quotes where organization_id = org and title like '[PRUEBA]%' and deleted_at is null)
    or exists (select 1 from public.deals where organization_id = org and name like '[PRUEBA]%' and deleted_at is null)
    or exists (select 1 from public.companies where organization_id = org and name like '[PRUEBA]%' and deleted_at is null) then
    raise exception 'Ya hay datos de prueba: bórralos primero con test-data-delete.sql';
  end if;

  -- Contacto, empresa y negocio.
  select id into contact from public.contacts
  where organization_id = org and lower(email) = lower(test_email) and deleted_at is null limit 1;
  if contact is null then
    insert into public.contacts(organization_id, first_name, last_name, email, phone, owner_id, created_by)
    values (org, 'Prueba', 'Cotizaciones', lower(test_email), '+57 300 000 0000', owner, owner)
    returning id into contact;
  end if;

  insert into public.companies(organization_id, name, domain, owner_id, created_by)
  values (org, '[PRUEBA] Empresa de prueba', 'empresa-prueba-crm.test', owner, owner)
  returning id into company;
  insert into public.contact_companies(organization_id, contact_id, company_id, created_by)
  values (org, contact, company, owner);

  select s.pipeline_id, s.id into pipeline, stage
  from public.pipelines p join public.pipeline_stages s on s.pipeline_id = p.id and s.deleted_at is null and s.outcome = 'open'
  where p.organization_id = org and p.deleted_at is null
  order by p.position, s.position limit 1;
  if stage is null then raise exception 'La cuenta no tiene un pipeline con etapas abiertas'; end if;
  insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, owner_id, created_by)
  values (org, '[PRUEBA] Visa de estudio · Prueba Cotizaciones', 1262590, pipeline, stage, owner, owner)
  returning id into deal;
  insert into public.deal_contacts(organization_id, deal_id, contact_id, created_by) values (org, deal, contact, owner);
  insert into public.deal_companies(organization_id, deal_id, company_id, created_by) values (org, deal, company, owner);

  -- Todos los campos personalizados de los tres registros, con un valor válido para su tipo.
  create temporary table test_values on commit drop as
  select f.id, f.object_type, case f.field_type
      when 'select' then f.options[1]
      when 'checkbox' then 'true'
      when 'number' then '1500000'
      when 'digits' then '1234567890'
      when 'date' then to_char(today + 30, 'YYYY-MM-DD')
      when 'textarea' then 'Texto de prueba para «' || f.label || '».' || chr(10) || 'Segunda línea.'
      else left('Prueba · ' || f.label, 200)
    end as value
  from public.custom_fields f
  where f.organization_id = org and f.deleted_at is null and f.field_type <> 'file';
  insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
  select org, contact, id, value, owner from test_values where object_type = 'contact'
  on conflict (contact_id, field_id) do update set value = excluded.value, deleted_at = null, deleted_by = null;
  insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by)
  select org, company, id, value, owner from test_values where object_type = 'company';
  insert into public.deal_custom_values(organization_id, deal_id, field_id, value, created_by)
  select org, deal, id, value, owner from test_values where object_type = 'deal';

  -- Tareas. Si el asesor conectó Google Calendar van sin fecha: un evento no se
  -- borra de su calendario al borrar la tarea.
  calendar := exists (select 1 from public.google_calendar_connections where user_id = owner and deleted_at is null);
  perform public.integration_create_task(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Llamar para confirmar documentos', 'type', 'call',
    'due_at', case when not calendar then (today + 1 + time '10:00') at time zone 'America/Bogota' end,
    'contact_ids', jsonb_build_array(contact), 'deal_ids', jsonb_build_array(deal)));
  perform public.integration_create_task(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Enviar lista de requisitos', 'type', 'email',
    'description', 'Tarea vencida para ver cómo se marca en la lista.',
    'due_at', case when not calendar then (today - 2 + time '09:00') at time zone 'America/Bogota' end,
    'contact_ids', jsonb_build_array(contact)));
  perform public.integration_create_task(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Reunión de asesoría', 'type', 'meeting',
    'due_at', case when not calendar then (today + 7 + time '15:00') at time zone 'America/Bogota' end,
    'contact_ids', jsonb_build_array(contact), 'company_ids', jsonb_build_array(company), 'deal_ids', jsonb_build_array(deal)));

  -- Facturas con numeración propia. Se registran con fecha antigua para que el
  -- número que el CRM propone siga la numeración real de la cuenta.
  select id into place from public.locations where organization_id = org and deleted_at is null and is_active order by created_at limit 1;
  select id into method from public.payment_methods where organization_id = org and deleted_at is null and is_active order by position, created_at limit 1;
  for i in 1..3 loop
    insert into public.invoices(organization_id, created_by, created_at, number, issue_date, due_date, owner_id,
      contact_id, company_id, deal_id, notes, client_document, client_contact_info, location_id, payment_method_id)
    values (org, owner, '2000-01-01', 'PRUEBA-000' || i, today, today + 15, owner, contact, company, deal,
      '[PRUEBA] Factura de prueba: no es una venta real.', '1234567890', lower(test_email) || ' · +57 300 000 0000', place, method)
    returning id into invoice;
    insert into public.invoice_items(organization_id, created_by, invoice_id, position, name, quantity, unit_price, discount_pct, tax_rate)
    values (org, owner, invoice, 0, 'Asesoría visa de estudio', 1, 890000, 10, 19),
      (org, owner, invoice, 1, 'Traducción oficial (por página)', 4, 65000, 0, 19);
    if i >= 2 then update public.invoices set status = 'issued' where id = invoice; end if;
    if i = 3 then update public.invoices set status = 'paid', paid_on = today, paid_method_id = method where id = invoice; end if;
  end loop;

  -- Cotizaciones.
  q := public.integration_create_quote(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Visa de turismo', 'contact_id', contact, 'company_id', company,
    'expires_on', to_char(today + 30, 'YYYY-MM-DD'),
    'terms', 'Cotización de prueba: no es una oferta real.',
    'items', jsonb_build_array(
      jsonb_build_object('name', 'Asesoría visa de turismo', 'quantity', 1, 'unit_price', 450000, 'tax_rate', 19),
      jsonb_build_object('name', 'Agendamiento de cita', 'quantity', 1, 'unit_price', 120000, 'tax_rate', 19))));
  numbers := numbers || (q->>'number');
  q := public.integration_create_quote(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Visa de estudio', 'status', 'sent', 'contact_id', contact, 'company_id', company, 'deal_id', deal,
    'expires_on', to_char(today + 15, 'YYYY-MM-DD'),
    'terms', 'Cotización de prueba: no es una oferta real.',
    'items', jsonb_build_array(
      jsonb_build_object('name', 'Asesoría visa de estudio', 'quantity', 1, 'unit_price', 890000, 'discount_pct', 10, 'tax_rate', 19),
      jsonb_build_object('name', 'Traducción oficial (por página)', 'quantity', 4, 'unit_price', 65000, 'tax_rate', 19))));
  numbers := numbers || (q->>'number');
  q := public.integration_create_quote(org, owner, jsonb_build_object(
    'title', '[PRUEBA] Trámite de pasaporte', 'status', 'sent', 'contact_id', contact,
    'issue_date', to_char(today - 40, 'YYYY-MM-DD'), 'expires_on', to_char(today - 10, 'YYYY-MM-DD'),
    'items', jsonb_build_array(
      jsonb_build_object('name', 'Trámite de pasaporte', 'quantity', 1, 'unit_price', 180000, 'tax_rate', 0))));
  numbers := numbers || (q->>'number');

  -- Cronología.
  insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
  values (org, 'note', contact, '<p>[PRUEBA] El cliente quiere estudiar en Canadá desde enero.</p>', owner)
  returning id into note;
  insert into public.activity_comments(organization_id, activity_id, body, created_by)
  values (org, note, '[PRUEBA] Pedirle el certificado de notas.', owner);
  insert into public.activities(organization_id, activity_type, contact_id, body_html, title, occurred_at, participant_contact_ids, call_direction, created_by)
  values
    (org, 'call', contact, '<p>[PRUEBA] Llamada para resolver dudas del proceso.</p>', null, now() - interval '3 days', array[contact], 'outbound', owner),
    (org, 'meeting', contact, '<p>[PRUEBA] Revisión de documentos.</p>', '[PRUEBA] Asesoría inicial', now() - interval '2 days', array[contact], null, owner),
    (org, 'whatsapp', contact, '<p>[PRUEBA] Envió fotos del pasaporte.</p>', null, now() - interval '1 day', array[contact], 'inbound', owner);
  insert into public.activities(organization_id, activity_type, company_id, deal_id, body_html, created_by)
  values (org, 'note', company, null, '<p>[PRUEBA] Empresa de prueba para revisar el CRM.</p>', owner),
    (org, 'note', null, deal, '<p>[PRUEBA] Negocio de prueba: muévelo de etapa para ver la automatización.</p>', owner);

  raise notice 'Creado para %: empresa, negocio, % campos, 3 tareas%, facturas PRUEBA-0001 a 0003, cotizaciones %',
    lower(test_email), (select count(*) from test_values),
    case when calendar then ' (sin fecha: el asesor tiene Google Calendar)' else '' end,
    array_to_string(numbers, ', ');
end $$;
