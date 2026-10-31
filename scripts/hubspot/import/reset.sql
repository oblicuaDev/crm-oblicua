-- Borra los registros comerciales de una empresa para volver a importar desde HubSpot
-- (cuando todo lo que hay en el CRM es de prueba): contactos, empresas, negocios,
-- actividades, tareas, facturas, productos, adjuntos y sus relaciones.
-- Conserva: usuarios, permisos, campos personalizados y sus grupos, pipelines, tipos de
-- tarea, sedes, métodos de pago, ajustes de factura, webhooks, llaves de API, el archivo
-- histórico (hubspot_archive: la carga lo actualiza) y los archivos de Storage (la carga
-- vuelve a enlazarlos: sus rutas y los ids de los adjuntos son deterministas).
-- Lo ejecuta reset.mjs con :org; todo en una transacción.
\set ON_ERROR_STOP on

begin;
set local hubspot.org = :'org';
set local lock_timeout = '10s';

-- No empieza si el disco o el WAL ya están altos (ver load.sql).
do $$
declare
  wal bigint := (select sum(size) from pg_ls_waldir());
begin
  if pg_database_size(current_database()) + wal > 6::bigint * 1024 * 1024 * 1024 or wal > 3::bigint * 1024 * 1024 * 1024 then
    raise exception 'Base (%) y WAL (%) están altos; espere a que el WAL se recicle',
      pg_size_pretty(pg_database_size(current_database())), pg_size_pretty(wal);
  end if;
end;
$$;

-- Triggers que reaccionan al borrado: auditoría (una fila por registro borrado) y
-- recálculos que no tienen sentido si todo se borra. Los de webhooks solo avisan en
-- insert/update, así que el borrado no notifica a nadie.
alter table public.contacts disable trigger contacts_audit;
alter table public.companies disable trigger companies_audit;
alter table public.deals disable trigger deals_audit;
alter table public.task_assignees disable trigger task_assignees_refresh_progress;
alter table public.invoice_items disable trigger invoice_items_sync_totals;

delete from public.task_notifications where organization_id = :'org';
delete from public.task_calendar_events where organization_id = :'org';
delete from public.task_assignees where organization_id = :'org';
delete from public.task_contacts where organization_id = :'org';
delete from public.task_companies where organization_id = :'org';
delete from public.task_deals where organization_id = :'org';
delete from public.tasks where organization_id = :'org';
delete from public.attachments where organization_id = :'org';
delete from public.invoice_sends where organization_id = :'org';
delete from public.invoice_items where organization_id = :'org';
delete from public.invoices where organization_id = :'org';
delete from public.products where organization_id = :'org';
delete from public.activities where organization_id = :'org';
delete from public.deal_automation_runs where organization_id = :'org';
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

alter table public.contacts enable trigger contacts_audit;
alter table public.companies enable trigger companies_audit;
alter table public.deals enable trigger deals_audit;
alter table public.task_assignees enable trigger task_assignees_refresh_progress;
alter table public.invoice_items enable trigger invoice_items_sync_totals;

commit;
