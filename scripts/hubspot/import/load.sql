-- Carga de la transformación de HubSpot (esquema hubspot_stage) en las tablas del CRM.
-- La ejecuta load.mjs con psql y las variables :org (empresa destino) y :owner (usuario
-- de importación, superadmin o admin activo de esa empresa). Los registros del CRM se
-- cargan en una transacción: si algo falla no queda nada a medias. El archivo histórico
-- va después, en lotes con commit propio, esperando entre lotes a que el WAL se recicle:
-- de una vez llena el disco de 8 GB. Es repetible: los IDs son deterministas y cada
-- insert ignora lo que ya existe.
\set ON_ERROR_STOP on

begin;
set local hubspot.org = :'org';
set local hubspot.owner = :'owner';

do $$
begin
  if not exists (
    select 1 from public.profiles p join public.organizations o on o.id = p.organization_id
    where p.id = current_setting('hubspot.owner')::uuid and p.organization_id = current_setting('hubspot.org')::uuid
      and p.deleted_at is null and o.deleted_at is null and p.role in ('superadmin', 'admin')
  ) then
    raise exception 'El usuario de importación debe ser superadmin o admin activo de la empresa destino';
  end if;
end;
$$;

-- Propietarios: el usuario del CRM con el mismo correo; si no hay, el de importación.
create temp table owner_map on commit drop as
select lower(u.email) as email, p.id
from public.profiles p join auth.users u on u.id = p.id
where p.organization_id = :'org' and p.deleted_at is null;
create unique index on owner_map(email);
create temp view owner_of as
select s.email, coalesce(m.id, :'owner'::uuid) as id
from (select distinct owner_email as email from hubspot_stage.contacts
      union select owner_email from hubspot_stage.companies
      union select owner_email from hubspot_stage.deals
      union select owner_email from hubspot_stage.activities
      union select owner_email from hubspot_stage.tasks
      union select owner_email from hubspot_stage.invoices) s
left join owner_map m on m.email = s.email;
create temp table owners on commit drop as select * from owner_of;

-- ─── Datos que ya existen en la empresa ──────────────────────────────────────
-- Empresas con el mismo dominio: se usa la existente y se completan sus campos vacíos.
create temp table company_remap on commit drop as
select s.id as staged_id, c.id as final_id
from hubspot_stage.companies s
join public.companies c on c.organization_id = :'org' and c.deleted_at is null and c.domain = s.domain and c.id <> s.id;
update hubspot_stage.contact_companies t set company_id = r.final_id from company_remap r where t.company_id = r.staged_id;
update hubspot_stage.deal_companies t set company_id = r.final_id from company_remap r where t.company_id = r.staged_id;
update hubspot_stage.activities t set company_id = r.final_id from company_remap r where t.company_id = r.staged_id;
update hubspot_stage.task_links t set record_id = r.final_id from company_remap r where t.record_type = 'company' and t.record_id = r.staged_id;
update hubspot_stage.invoices t set company_id = r.final_id from company_remap r where t.company_id = r.staged_id;
update hubspot_stage.attachments t set company_id = r.final_id from company_remap r where t.company_id = r.staged_id;
update hubspot_stage.custom_values t set record_id = r.final_id from company_remap r where t.object_type = 'company' and t.record_id = r.staged_id;
update hubspot_stage.archive t set crm_id = r.final_id from company_remap r where t.crm_table = 'companies' and t.crm_id = r.staged_id;
delete from hubspot_stage.companies s using company_remap r where s.id = r.staged_id;

-- Productos con el mismo nombre o código: se usa el existente.
create temp table product_remap on commit drop as
select distinct on (s.id) s.id as staged_id, p.id as final_id
from hubspot_stage.products s
join public.products p on p.organization_id = :'org' and p.deleted_at is null and p.id <> s.id
  and (lower(btrim(p.name)) = lower(btrim(s.name)) or (s.code is not null and lower(btrim(p.code)) = lower(btrim(s.code))));
update hubspot_stage.invoice_items t set product_id = r.final_id from product_remap r where t.product_id = r.staged_id;
update hubspot_stage.archive t set crm_id = r.final_id from product_remap r where t.crm_table = 'products' and t.crm_id = r.staged_id;
delete from hubspot_stage.products s using product_remap r where s.id = r.staged_id;

-- Pipelines y etapas con el mismo nombre: se usan los existentes.
create temp table pipeline_remap on commit drop as
select s.id as staged_id, p.id as final_id
from hubspot_stage.pipelines s
join public.pipelines p on p.organization_id = :'org' and p.deleted_at is null and lower(p.name) = lower(s.name) and p.id <> s.id;
update hubspot_stage.pipeline_stages t set pipeline_id = r.final_id from pipeline_remap r where t.pipeline_id = r.staged_id;
update hubspot_stage.deals t set pipeline_id = r.final_id from pipeline_remap r where t.pipeline_id = r.staged_id;
delete from hubspot_stage.pipelines s using pipeline_remap r where s.id = r.staged_id;
create temp table stage_remap on commit drop as
select s.id as staged_id, ps.id as final_id
from hubspot_stage.pipeline_stages s
join public.pipeline_stages ps on ps.organization_id = :'org' and ps.deleted_at is null
  and ps.pipeline_id = s.pipeline_id and lower(ps.name) = lower(s.name) and ps.id <> s.id;
update hubspot_stage.deals t set stage_id = r.final_id from stage_remap r where t.stage_id = r.staged_id;
delete from hubspot_stage.pipeline_stages s using stage_remap r where s.id = r.staged_id;

-- Campos personalizados con la misma clave: se usa el existente si el tipo coincide.
do $$
declare
  conflicts text;
begin
  select string_agg(format('%s.%s (%s en el CRM, %s en HubSpot)', s.object_type, s.field_key, f.field_type, s.field_type), ', ')
  into conflicts
  from hubspot_stage.custom_fields s
  join public.custom_fields f on f.organization_id = current_setting('hubspot.org')::uuid and f.deleted_at is null
    and f.object_type = s.object_type and f.field_key = s.field_key and f.field_type <> s.field_type;
  if conflicts is not null then
    raise exception 'Campos personalizados con otro tipo en el CRM: %', conflicts;
  end if;
end;
$$;
update public.custom_fields f
set options = f.options || array(select o from unnest(s.options) o where o <> all(f.options))
from hubspot_stage.custom_fields s
where f.organization_id = :'org' and f.deleted_at is null and f.object_type = s.object_type
  and f.field_key = s.field_key and f.field_type = 'select' and not (s.options <@ f.options);

-- Facturas: un número repetido con otra factura detiene la carga.
do $$
declare
  conflicts text;
begin
  select string_agg(s.number, ', ') into conflicts
  from hubspot_stage.invoices s
  join public.invoices i on i.organization_id = current_setting('hubspot.org')::uuid and i.deleted_at is null
    and lower(btrim(i.number)) = lower(btrim(s.number)) and i.id <> s.id;
  if conflicts is not null then
    raise exception 'Números de factura que ya existen en el CRM: %', left(conflicts, 2000);
  end if;
end;
$$;

-- Los archivos se suben antes de la carga (upload.mjs): cada adjunto debe existir en Storage.
do $$
declare
  missing integer;
begin
  select count(*) into missing
  from hubspot_stage.attachments a
  where a.bucket = 'record-attachments' and not exists (
    select 1 from storage.objects o
    where o.bucket_id = a.bucket and o.name = current_setting('hubspot.org') || '/' || a.object_path
  );
  if missing > 0 then
    raise exception 'Faltan % archivos en Storage: ejecute npm run hubspot:upload antes de cargar', missing;
  end if;
end;
$$;

-- ─── Disparadores pausados durante la carga ──────────────────────────────────
-- Webhooks, notificaciones, calendario, asociación automática por dominio y actividades
-- de «asociación» no corresponden a datos históricos. La última actividad y el
-- progreso de tareas se calculan al final en bloque. updated_at conserva el de HubSpot.
alter table public.contacts disable trigger contacts_associate_company, disable trigger contacts_webhooks,
  disable trigger contacts_updated_at;
alter table public.companies disable trigger companies_webhooks, disable trigger companies_updated_at;
alter table public.deals disable trigger deals_webhooks, disable trigger deals_updated_at;
alter table public.contact_companies disable trigger contact_companies_log, disable trigger contact_companies_webhooks;
alter table public.deal_contacts disable trigger deal_contacts_log, disable trigger deal_contacts_webhooks;
alter table public.deal_companies disable trigger deal_companies_log, disable trigger deal_companies_webhooks;
alter table public.contact_custom_values disable trigger contact_custom_values_webhooks;
alter table public.company_custom_values disable trigger company_custom_values_webhooks;
alter table public.deal_custom_values disable trigger deal_custom_values_webhooks;
alter table public.products disable trigger products_webhooks;
alter table public.activities disable trigger activities_refresh_last_activity;
alter table public.tasks disable trigger tasks_sync_progress, disable trigger tasks_webhooks,
  disable trigger tasks_google_calendar_insert, disable trigger tasks_google_calendar_update;
alter table public.task_assignees disable trigger task_assignees_validate, disable trigger task_assignees_refresh_progress,
  disable trigger task_assignees_google_calendar, disable trigger task_assignees_enqueue_notification,
  disable trigger task_assignees_request_notifications;
alter table public.invoices disable trigger invoices_validate, disable trigger invoices_updated_at;
alter table public.invoice_items disable trigger invoice_items_validate;

-- ─── Configuración ───────────────────────────────────────────────────────────
-- Los campos que el CRM ya tiene se respetan (etiqueta, tipo, caja y orden los
-- define la cuenta); solo se crean los que faltan, en la caja que trae la
-- transformación si la cuenta la tiene.
insert into public.custom_fields(id, organization_id, object_type, field_key, label, field_type, options, description,
  admin_only, group_id, created_by)
select s.id, :'org', s.object_type, s.field_key, s.label, s.field_type, s.options, s.description, coalesce(s.admin_only, false),
  (select g.id from public.custom_field_groups g where g.organization_id = :'org' and g.deleted_at is null
     and g.object_type = s.object_type and g.name = s.group_name),
  :'owner'
from hubspot_stage.custom_fields s
where not exists (
  select 1 from public.custom_fields f where f.organization_id = :'org' and f.deleted_at is null
    and f.object_type = s.object_type and f.field_key = s.field_key)
on conflict (id) do nothing;
-- Un campo que debe ser solo para administradores lo es aunque ya existiera.
update public.custom_fields f set admin_only = true
from hubspot_stage.custom_fields s
where s.admin_only and f.organization_id = :'org' and f.deleted_at is null and not f.admin_only
  and f.object_type = s.object_type and f.field_key = s.field_key;
-- Las listas que ya existen reciben las opciones nuevas que traiga HubSpot (si no, la
-- validación rechazaría esos valores).
update public.custom_fields f set options = f.options || array(
    select o from unnest(s.options) with ordinality as t(o, n) where o <> all(f.options) order by n)
from hubspot_stage.custom_fields s
where f.organization_id = :'org' and f.deleted_at is null and f.field_type = 'select' and s.field_type = 'select'
  and f.object_type = s.object_type and f.field_key = s.field_key and not (s.options <@ f.options);

insert into public.pipelines(id, organization_id, name, position, created_by)
select id, :'org', name, position, :'owner' from hubspot_stage.pipelines
on conflict (id) do nothing;
insert into public.pipeline_stages(id, organization_id, pipeline_id, name, position, outcome, created_by)
select id, :'org', pipeline_id, name, position, outcome, :'owner' from hubspot_stage.pipeline_stages
on conflict (id) do nothing;

-- Por clave de sistema y, si no, por nombre (el índice único de tipos activos es por nombre).
create temp table task_type_map on commit drop as
select distinct on (s.type_key) s.type_key, t.id
from hubspot_stage.task_types s
join public.task_types t on t.organization_id = :'org' and t.deleted_at is null
  and (t.system_key = s.system_key or lower(t.name) = lower(s.name))
order by s.type_key, (t.system_key is not distinct from s.system_key) desc;
insert into public.task_types(organization_id, name, position, created_by)
select :'org', s.name, 10, :'owner' from hubspot_stage.task_types s
where s.type_key not in (select type_key from task_type_map);
insert into task_type_map
select s.type_key, t.id from hubspot_stage.task_types s
join public.task_types t on t.organization_id = :'org' and t.deleted_at is null and lower(t.name) = lower(s.name)
where s.type_key not in (select type_key from task_type_map);

-- ─── Registros ───────────────────────────────────────────────────────────────
insert into public.companies(id, organization_id, name, domain, owner_id, created_at, updated_at, created_by)
select s.id, :'org', s.name, s.domain, o.id, s.created_at, s.updated_at, :'owner'
from hubspot_stage.companies s join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;

insert into public.contacts(id, organization_id, first_name, last_name, email, phone, owner_id, created_at, updated_at, created_by)
select s.id, :'org', s.first_name, s.last_name, s.email, s.phone, o.id, s.created_at, s.updated_at, :'owner'
from hubspot_stage.contacts s join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;

insert into public.deals(id, organization_id, name, amount, pipeline_id, stage_id, owner_id, created_at, updated_at, created_by)
select s.id, :'org', s.name, s.amount, s.pipeline_id, s.stage_id, o.id, s.created_at, s.updated_at, :'owner'
from hubspot_stage.deals s join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;

-- Valores de campos personalizados: no reemplazan un valor que ya tenga el registro.
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select :'org', v.record_id, f.id, v.value, :'owner'
from hubspot_stage.custom_values v
join public.custom_fields f on f.organization_id = :'org' and f.deleted_at is null and f.object_type = 'contact' and f.field_key = v.field_key
where v.object_type = 'contact'
on conflict (contact_id, field_id) do nothing;
insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by)
select :'org', v.record_id, f.id, v.value, :'owner'
from hubspot_stage.custom_values v
join public.custom_fields f on f.organization_id = :'org' and f.deleted_at is null and f.object_type = 'company' and f.field_key = v.field_key
where v.object_type = 'company'
on conflict (company_id, field_id) do nothing;
insert into public.deal_custom_values(organization_id, deal_id, field_id, value, created_by)
select :'org', v.record_id, f.id, v.value, :'owner'
from hubspot_stage.custom_values v
join public.custom_fields f on f.organization_id = :'org' and f.deleted_at is null and f.object_type = 'deal' and f.field_key = v.field_key
where v.object_type = 'deal'
on conflict (deal_id, field_id) do nothing;

insert into public.contact_companies(organization_id, contact_id, company_id, created_at, created_by)
select :'org', contact_id, company_id, created_at, :'owner' from hubspot_stage.contact_companies
on conflict (contact_id, company_id) where deleted_at is null do nothing;
insert into public.deal_contacts(organization_id, deal_id, contact_id, created_at, created_by)
select :'org', deal_id, contact_id, created_at, :'owner' from hubspot_stage.deal_contacts
on conflict (deal_id, contact_id) where deleted_at is null do nothing;
insert into public.deal_companies(organization_id, deal_id, company_id, created_at, created_by)
select :'org', deal_id, company_id, created_at, :'owner' from hubspot_stage.deal_companies
on conflict (deal_id, company_id) where deleted_at is null do nothing;

insert into public.activities(id, organization_id, activity_type, contact_id, company_id, deal_id, title, body_html,
  occurred_at, call_direction, participant_contact_ids, created_at, updated_at, created_by)
select s.id, :'org', s.activity_type, s.contact_id, s.company_id, s.deal_id, s.title, s.body_html,
  s.occurred_at, s.call_direction, s.participant_contact_ids, s.created_at, s.created_at, o.id
from hubspot_stage.activities s join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;

insert into public.tasks(id, organization_id, title, description, task_type_id, status, progress, due_at, completed_at,
  created_at, updated_at, created_by)
select s.id, :'org', s.title, s.description, m.id, s.status, case when s.status = 'done' then 100 else 0 end,
  s.due_at, s.completed_at, s.created_at, s.updated_at, o.id
from hubspot_stage.tasks s
join task_type_map m on m.type_key = s.type_key
join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;
insert into public.task_assignees(organization_id, task_id, user_id, is_completed, completed_at, created_at, updated_at, created_by)
select :'org', s.id, o.id, s.status = 'done', s.completed_at, s.created_at, s.updated_at, o.id
from hubspot_stage.tasks s join owners o on o.email is not distinct from s.owner_email
on conflict (task_id, user_id) where deleted_at is null do nothing;
insert into public.task_contacts(organization_id, task_id, contact_id, created_at, created_by)
select :'org', task_id, record_id, created_at, :'owner' from hubspot_stage.task_links where record_type = 'contact'
on conflict (task_id, contact_id) where deleted_at is null do nothing;
insert into public.task_companies(organization_id, task_id, company_id, created_at, created_by)
select :'org', task_id, record_id, created_at, :'owner' from hubspot_stage.task_links where record_type = 'company'
on conflict (task_id, company_id) where deleted_at is null do nothing;
insert into public.task_deals(organization_id, task_id, deal_id, created_at, created_by)
select :'org', task_id, record_id, created_at, :'owner' from hubspot_stage.task_links where record_type = 'deal'
on conflict (task_id, deal_id) where deleted_at is null do nothing;

insert into public.products(id, organization_id, name, code, description, unit_price, tax_rate, created_at, updated_at, created_by)
select id, :'org', name, code, description, unit_price, tax_rate, created_at, updated_at, :'owner' from hubspot_stage.products
on conflict (id) do nothing;

insert into public.invoices(id, organization_id, number, status, issue_date, due_date, paid_on, owner_id, contact_id, company_id,
  notes, client_document, client_contact_info, seller_name, point_of_sale, created_at, updated_at, created_by)
select s.id, :'org', s.number, s.status, s.issue_date, s.due_date, s.paid_on, o.id, s.contact_id, s.company_id,
  s.notes, s.client_document, s.client_contact_info, s.seller_name, s.point_of_sale, s.created_at, s.updated_at, :'owner'
from hubspot_stage.invoices s join owners o on o.email is not distinct from s.owner_email
on conflict (id) do nothing;
insert into public.invoice_items(id, organization_id, invoice_id, product_id, position, name, description, quantity,
  unit_price, discount_pct, tax_rate, created_at, created_by)
select id, :'org', invoice_id, product_id, position, name, description, quantity, unit_price, discount_pct, tax_rate,
  created_at, :'owner'
from hubspot_stage.invoice_items
on conflict (id) do nothing;

-- Los archivos de una propiedad de archivo de HubSpot van a su campo (tipo «Archivos»).
insert into public.attachments(id, organization_id, contact_id, company_id, deal_id, activity_id, storage_path, file_name,
  mime_type, size_bytes, created_at, created_by, custom_field_id)
select a.id, :'org', a.contact_id, a.company_id, a.deal_id, a.activity_id, :'org' || '/' || a.object_path, a.file_name,
  a.mime_type, a.size_bytes, coalesce(a.created_at, now()), :'owner',
  (select f.id from public.custom_fields f where f.organization_id = :'org' and f.deleted_at is null and f.field_type = 'file'
     and f.field_key = a.field_key and f.object_type = case when a.deal_id is not null then 'deal' else 'contact' end)
from hubspot_stage.attachments a where a.bucket = 'record-attachments'
on conflict (id) do nothing;

-- ─── Ajustes de la importación (el archivo histórico se carga al final, en lotes) ───
delete from hubspot_archive.adjustments where organization_id = :'org';
insert into hubspot_archive.adjustments(organization_id, object_type, hubspot_id, field, rule, original_value)
select :'org', object_type, hubspot_id, field, rule, original_value from hubspot_stage.adjustments;

-- ─── Cálculos en bloque ──────────────────────────────────────────────────────
-- Mismas reglas que oblicua_private.refresh_last_activity (20261101110000_whatsapp_activities.sql).
create temp table activity_times on commit drop as
select coalesce(occurred_at, created_at) as at, contact_id, company_id, deal_id, activity_type, related_type, related_id,
  participant_contact_ids
from public.activities where organization_id = :'org' and deleted_at is null;
update public.contacts c set last_activity_at = m.at
from (
  select id, max(at) as at from (
    select contact_id as id, at from activity_times where contact_id is not null
    union all select related_id, at from activity_times where activity_type = 'association' and related_type = 'contact'
    union all select p, at from activity_times, unnest(participant_contact_ids) p where activity_type in ('meeting', 'call', 'whatsapp')
  ) t group by id
) m
where c.id = m.id and c.organization_id = :'org' and c.last_activity_at is distinct from m.at;
update public.companies c set last_activity_at = m.at
from (
  select id, max(at) as at from (
    select company_id as id, at from activity_times where company_id is not null
    union all select related_id, at from activity_times where activity_type = 'association' and related_type = 'company'
  ) t group by id
) m
where c.id = m.id and c.organization_id = :'org' and c.last_activity_at is distinct from m.at;
update public.deals d set last_activity_at = m.at
from (
  select id, max(at) as at from (
    select deal_id as id, at from activity_times where deal_id is not null
    union all select related_id, at from activity_times where activity_type = 'association' and related_type = 'deal'
  ) t group by id
) m
where d.id = m.id and d.organization_id = :'org' and d.last_activity_at is distinct from m.at;

alter table public.contacts enable trigger contacts_associate_company, enable trigger contacts_webhooks,
  enable trigger contacts_updated_at;
alter table public.companies enable trigger companies_webhooks, enable trigger companies_updated_at;
alter table public.deals enable trigger deals_webhooks, enable trigger deals_updated_at;
alter table public.contact_companies enable trigger contact_companies_log, enable trigger contact_companies_webhooks;
alter table public.deal_contacts enable trigger deal_contacts_log, enable trigger deal_contacts_webhooks;
alter table public.deal_companies enable trigger deal_companies_log, enable trigger deal_companies_webhooks;
alter table public.contact_custom_values enable trigger contact_custom_values_webhooks;
alter table public.company_custom_values enable trigger company_custom_values_webhooks;
alter table public.deal_custom_values enable trigger deal_custom_values_webhooks;
alter table public.products enable trigger products_webhooks;
alter table public.activities enable trigger activities_refresh_last_activity;
alter table public.tasks enable trigger tasks_sync_progress, enable trigger tasks_webhooks,
  enable trigger tasks_google_calendar_insert, enable trigger tasks_google_calendar_update;
alter table public.task_assignees enable trigger task_assignees_validate, enable trigger task_assignees_refresh_progress,
  enable trigger task_assignees_google_calendar, enable trigger task_assignees_enqueue_notification,
  enable trigger task_assignees_request_notifications;
alter table public.invoices enable trigger invoices_validate, enable trigger invoices_updated_at;
alter table public.invoice_items enable trigger invoice_items_validate;

commit;

-- ─── Archivo histórico ───────────────────────────────────────────────────────
-- Lotes de 10.000 registros (hubspot_stage.archive.n), cada uno con su commit. Antes de
-- cada lote espera a que el WAL baje de 3 GB: el archivado de respaldos y el checkpoint
-- (cada 5 min) lo liberan. Si no baja en 30 min se detiene; repetir la carga continúa,
-- porque solo se reescriben los registros que cambiaron.
\echo 'Registros del CRM cargados. Cargando el archivo histórico en lotes...'
set hubspot.org = :'org';
set client_min_messages = notice;
do $$
declare
  batch constant bigint := 10000;
  total bigint := coalesce((select max(n) from hubspot_stage.archive), 0);
  done bigint := 0;
  wal bigint;
  waited integer;
begin
  while done < total loop
    waited := 0;
    loop
      select sum(size) into wal from pg_ls_waldir();
      if pg_database_size(current_database()) + wal > 6::bigint * 1024 * 1024 * 1024 then
        raise exception 'Base (%) más WAL (%) superan 6 GB; se detiene antes de llenar el disco',
          pg_size_pretty(pg_database_size(current_database())), pg_size_pretty(wal);
      end if;
      exit when wal < 3::bigint * 1024 * 1024 * 1024;
      if waited >= 1800 then
        raise exception 'El WAL sigue en % tras 30 min de espera; repita la carga para continuar', pg_size_pretty(wal);
      end if;
      if waited % 60 = 0 then
        raise notice '  esperando a que el WAL se recicle (%)', pg_size_pretty(wal);
      end if;
      perform pg_sleep(15);
      waited := waited + 15;
    end loop;

    insert into hubspot_archive.records(organization_id, object_type, hubspot_id, properties, associations, crm_table, crm_id, status, reason)
    select current_setting('hubspot.org')::uuid, object_type, hubspot_id, properties, associations, crm_table, crm_id, status, reason
    from hubspot_stage.archive where n > done and n <= done + batch
    on conflict (organization_id, object_type, hubspot_id) do update set
      properties = excluded.properties, associations = excluded.associations, crm_table = excluded.crm_table,
      crm_id = excluded.crm_id, status = excluded.status, reason = excluded.reason, imported_at = now()
    where (records.properties, records.associations, records.crm_table, records.crm_id, records.status, records.reason)
      is distinct from (excluded.properties, excluded.associations, excluded.crm_table, excluded.crm_id, excluded.status, excluded.reason);
    commit;
    done := done + batch;
    raise notice '  archivo histórico: % de %', least(done, total), total;
  end loop;
end;
$$;
set client_min_messages = warning;
