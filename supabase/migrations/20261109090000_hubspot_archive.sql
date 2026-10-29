begin;

-- Archivo histórico de la migración desde HubSpot. Guarda cada registro de origen
-- completo (propiedades y asociaciones) y a qué registro del CRM corresponde, para
-- que ningún dato se pierda aunque no tenga columna de destino. Solo lo usan los
-- scripts de importación con la conexión de servicio; no se expone a la API.
create schema if not exists hubspot_archive;
revoke all on schema hubspot_archive from public, anon, authenticated;

create table hubspot_archive.records (
  organization_id uuid not null references public.organizations(id),
  object_type text not null,
  hubspot_id text not null,
  properties jsonb not null,
  associations jsonb not null default '{}',
  crm_table text,
  crm_id uuid,
  status text not null check (status in ('importado', 'solo_archivo')),
  reason text,
  imported_at timestamptz not null default now(),
  primary key (organization_id, object_type, hubspot_id)
);
create index records_crm_idx on hubspot_archive.records(crm_table, crm_id) where crm_id is not null;

-- Cada ajuste hecho al importar (valor de relleno, recorte, vínculo deducido),
-- con el valor original, para revisarlo o deshacerlo después.
create table hubspot_archive.adjustments (
  organization_id uuid not null references public.organizations(id),
  object_type text not null,
  hubspot_id text not null,
  field text not null,
  rule text not null,
  original_value text,
  imported_at timestamptz not null default now()
);
create index adjustments_record_idx on hubspot_archive.adjustments(organization_id, object_type, hubspot_id);

-- Archivos de HubSpot que el bucket de adjuntos no acepta por tamaño.
insert into storage.buckets(id, name, public)
values ('hubspot-archive', 'hubspot-archive', false)
on conflict (id) do nothing;

alter table hubspot_archive.records enable row level security;
alter table hubspot_archive.adjustments enable row level security;
revoke all on all tables in schema hubspot_archive from public, anon, authenticated;

commit;
