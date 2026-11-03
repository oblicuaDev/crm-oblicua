-- Borra definitivamente los datos de prueba de test-data-create.sql y lo que se hizo
-- con ellos durante la prueba:
--   - el contacto «Prueba Cotizaciones» (por nombre y correo), las empresas y los
--     negocios «[PRUEBA] …» (también los que cree la automatización al moverlos de
--     etapa, como «… - reapertura»), con sus campos, asociaciones y adjuntos;
--   - las tareas «[PRUEBA] …» y las que solo estén asociadas a esos registros;
--   - las cotizaciones y facturas de esos registros o con «[PRUEBA]» / «PRUEBA-»
--     (también las facturas creadas al convertir una cotización), con sus envíos;
--   - las actividades de la cronología de esos registros o con «[PRUEBA]», y sus
--     comentarios.
-- No toca un contacto real que tuviera ese correo (solo lo borra si se llama
-- «Prueba Cotizaciones»). Es un solo bloque: se borra todo o nada.
-- Los archivos adjuntos no se pueden borrar del almacenamiento por SQL: quítalos
-- desde la ficha antes de correrlo (el aviso final dice si quedó alguno).
--
-- Uso: SQL Editor de Supabase, con los mismos correos de test-data-create.sql.
do $$
declare
  owner_email text := 'andreslatorrevisafacil@gmail.com';
  test_email text := 'juliandelgadoacevedo@gmail.com';

  org uuid;
  contact_ids uuid[];
  company_ids uuid[];
  deal_ids uuid[];
  task_ids uuid[];
  quote_ids uuid[];
  invoice_ids uuid[];
  activity_ids uuid[];
  files text[];
  removed jsonb := '{}';
  n bigint;
begin
  select p.organization_id into org
  from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(owner_email);
  if org is null then raise exception 'owner_email no es un usuario de la cuenta'; end if;

  select coalesce(array_agg(id), '{}') into contact_ids from public.contacts
  where organization_id = org and lower(email) = lower(test_email) and first_name = 'Prueba' and last_name = 'Cotizaciones';
  select coalesce(array_agg(id), '{}') into company_ids from public.companies where organization_id = org and name like '[PRUEBA]%';
  select coalesce(array_agg(id), '{}') into deal_ids from public.deals where organization_id = org and name like '[PRUEBA]%';

  -- Tareas de prueba: por título, o asociadas solo a registros de prueba (las de la automatización).
  select coalesce(array_agg(t.id), '{}') into task_ids from public.tasks t
  where t.organization_id = org and (t.title like '[PRUEBA]%' or (
    (exists (select 1 from public.task_contacts l where l.task_id = t.id and l.contact_id = any(contact_ids))
      or exists (select 1 from public.task_companies l where l.task_id = t.id and l.company_id = any(company_ids))
      or exists (select 1 from public.task_deals l where l.task_id = t.id and l.deal_id = any(deal_ids)))
    and not exists (select 1 from public.task_contacts l where l.task_id = t.id and l.contact_id <> all(contact_ids))
    and not exists (select 1 from public.task_companies l where l.task_id = t.id and l.company_id <> all(company_ids))
    and not exists (select 1 from public.task_deals l where l.task_id = t.id and l.deal_id <> all(deal_ids))));

  select coalesce(array_agg(id), '{}') into quote_ids from public.quotes
  where organization_id = org and (title like '[PRUEBA]%' or contact_id = any(contact_ids) or company_id = any(company_ids) or deal_id = any(deal_ids));
  select coalesce(array_agg(id), '{}') into invoice_ids from public.invoices
  where organization_id = org and (number like 'PRUEBA-%' or contact_id = any(contact_ids) or company_id = any(company_ids) or deal_id = any(deal_ids)
    or id in (select invoice_id from public.quotes where id = any(quote_ids)));

  select coalesce(array_agg(id), '{}') into activity_ids from public.activities
  where organization_id = org and (body_html like '%[PRUEBA]%' or title like '[PRUEBA]%'
    or contact_id = any(contact_ids) or company_id = any(company_ids) or deal_id = any(deal_ids));

  select coalesce(array_agg(storage_path), '{}') into files from public.attachments
  where organization_id = org and deleted_at is null
    and (activity_id = any(activity_ids) or contact_id = any(contact_ids) or company_id = any(company_ids) or deal_id = any(deal_ids));

  delete from public.activity_comments where activity_id = any(activity_ids);
  delete from public.attachments where activity_id = any(activity_ids);
  delete from public.activities where id = any(activity_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('actividades', n);

  delete from public.quote_sends where quote_id = any(quote_ids);
  delete from public.quote_items where quote_id = any(quote_ids);
  delete from public.quotes where id = any(quote_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('cotizaciones', n);

  delete from public.invoice_sends where invoice_id = any(invoice_ids);
  delete from public.invoice_items where invoice_id = any(invoice_ids);
  delete from public.invoices where id = any(invoice_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('facturas', n);

  delete from public.task_notifications where task_id = any(task_ids);
  delete from public.task_calendar_events where task_id = any(task_ids);
  delete from public.task_assignees where task_id = any(task_ids);
  delete from public.task_contacts where task_id = any(task_ids) or contact_id = any(contact_ids);
  delete from public.task_companies where task_id = any(task_ids) or company_id = any(company_ids);
  delete from public.task_deals where task_id = any(task_ids) or deal_id = any(deal_ids);
  delete from public.tasks where id = any(task_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('tareas', n);

  delete from public.attachments where contact_id = any(contact_ids) or company_id = any(company_ids) or deal_id = any(deal_ids);
  delete from public.deal_automation_runs where deal_id = any(deal_ids);
  delete from public.deal_custom_values where deal_id = any(deal_ids);
  delete from public.deal_contacts where deal_id = any(deal_ids) or contact_id = any(contact_ids);
  delete from public.deal_companies where deal_id = any(deal_ids) or company_id = any(company_ids);
  delete from public.deals where id = any(deal_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('negocios', n);

  delete from public.company_custom_values where company_id = any(company_ids);
  delete from public.contact_companies where company_id = any(company_ids) or contact_id = any(contact_ids);
  delete from public.companies where id = any(company_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('empresas', n);

  delete from public.contact_custom_values where contact_id = any(contact_ids);
  delete from public.contact_contacts where contact_a_id = any(contact_ids) or contact_b_id = any(contact_ids);
  -- Lo que aún lo use (una factura o cotización de otro registro) detiene el borrado y no se borra nada.
  delete from public.contacts where id = any(contact_ids);
  get diagnostics n = row_count; removed := removed || jsonb_build_object('contactos', n);

  delete from public.webhook_deliveries
  where organization_id = org and object_id = any(contact_ids || company_ids || deal_ids || task_ids || quote_ids || invoice_ids);

  raise notice 'Borrado: %', removed;
  if cardinality(files) > 0 then
    raise notice 'Quedan % archivos en el almacenamiento (bucket record-attachments): %', cardinality(files), array_to_string(files, ', ');
  end if;
end $$;
