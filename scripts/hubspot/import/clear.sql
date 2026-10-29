-- Borra los registros comerciales de una empresa antes de importar (datos de prueba):
-- contactos, empresas, negocios, actividades, tareas, facturas, productos, adjuntos y sus
-- relaciones. Conserva usuarios, pipelines, campos personalizados, tipos de tarea, webhooks
-- y permisos. Lo ejecuta clear.mjs con :org; todo en una transacción.
\set ON_ERROR_STOP on

begin;
set local hubspot.org = :'org';

do $$
begin
  if exists (select 1 from hubspot_archive.records where organization_id = current_setting('hubspot.org')::uuid) then
    raise exception 'La empresa ya tiene datos importados de HubSpot; este borrado es solo para antes de importar';
  end if;
end;
$$;

delete from public.task_notifications where task_id in (select id from public.tasks where organization_id = :'org');
delete from public.task_calendar_events where task_id in (select id from public.tasks where organization_id = :'org');
delete from public.task_assignees where organization_id = :'org';
delete from public.task_contacts where organization_id = :'org';
delete from public.task_companies where organization_id = :'org';
delete from public.task_deals where organization_id = :'org';
delete from public.tasks where organization_id = :'org';
delete from public.attachments where organization_id = :'org';
delete from public.invoice_items where organization_id = :'org';
delete from public.invoices where organization_id = :'org';
delete from public.products where organization_id = :'org';
delete from public.activities where organization_id = :'org';
delete from public.deal_custom_values where organization_id = :'org';
delete from public.deal_contacts where organization_id = :'org';
delete from public.deal_companies where organization_id = :'org';
delete from public.deals where organization_id = :'org';
delete from public.contact_contacts where organization_id = :'org';
delete from public.contact_companies where organization_id = :'org';
delete from public.contact_custom_values where organization_id = :'org';
delete from public.company_custom_values where organization_id = :'org';
delete from public.contacts where organization_id = :'org';
delete from public.companies where organization_id = :'org';

commit;
