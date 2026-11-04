-- Borra los registros comerciales de una empresa para volver a importar desde HubSpot
-- (cuando todo lo que hay en el CRM es de prueba): contactos, empresas, negocios,
-- actividades, tareas, facturas, cotizaciones, productos, adjuntos, comentarios y sus relaciones.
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

-- Sin triggers durante el borrado: ni auditoría (una fila por registro borrado), ni
-- recálculos, ni la revisión de llaves foráneas fila por fila, que contra las tablas
-- hijas ya vaciadas en esta transacción tarda más que el límite de tiempo. Es seguro
-- porque se borran todas las tablas hijas de la cuenta (ver la lista de abajo, que
-- cubre todas las FK hacia estos registros). Los webhooks tampoco avisan.
set local session_replication_role = replica;
set local statement_timeout = 0;

delete from public.activity_comments where organization_id = :'org';
delete from public.quote_sends where organization_id = :'org';
delete from public.quote_items where organization_id = :'org';
delete from public.quotes where organization_id = :'org';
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

-- Ninguna fila de otra tabla puede quedar apuntando a lo borrado.
do $$
declare
  orphan text;
begin
  select string_agg(t, ', ') into orphan from (
    select 'activities' t where exists (select 1 from public.activities where organization_id = current_setting('hubspot.org')::uuid)
    union all select 'attachments' where exists (select 1 from public.attachments where organization_id = current_setting('hubspot.org')::uuid)
    union all select 'invoices' where exists (select 1 from public.invoices where organization_id = current_setting('hubspot.org')::uuid)
    union all select 'tasks' where exists (select 1 from public.tasks where organization_id = current_setting('hubspot.org')::uuid)
    union all select 'quotes' where exists (select 1 from public.quotes where organization_id = current_setting('hubspot.org')::uuid)
    union all select 'activity_comments' where exists (select 1 from public.activity_comments where organization_id = current_setting('hubspot.org')::uuid)
  ) x;
  if orphan is not null then raise exception 'Quedaron filas en: %', orphan; end if;
end;
$$;

commit;
