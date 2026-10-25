begin;

-- ─── Pipelines y etapas (configuración propia de cada cuenta) ─────────────────
create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index pipelines_active_name_idx on public.pipelines(organization_id, lower(name)) where deleted_at is null;
create trigger pipelines_updated_at before update on public.pipelines
  for each row execute function oblicua_private.touch_updated_at();

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  pipeline_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  position integer not null default 0,
  -- open: en curso; won/lost: cierre ganado o perdido (para reportes).
  outcome text not null default 'open' check (outcome in ('open', 'won', 'lost')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, pipeline_id) references public.pipelines(organization_id, id),
  -- Permite exigir que la etapa de un negocio pertenezca a su pipeline.
  unique (organization_id, pipeline_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index pipeline_stages_pipeline_idx on public.pipeline_stages(organization_id, pipeline_id, position)
  where deleted_at is null;
create trigger pipeline_stages_updated_at before update on public.pipeline_stages
  for each row execute function oblicua_private.touch_updated_at();

-- ─── Negocios ─────────────────────────────────────────────────────────────────
create table public.deals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 200),
  -- Valor entero en la moneda de la cuenta (COP), sin decimales.
  amount bigint not null default 0 check (amount between 0 and 999999999999999),
  pipeline_id uuid not null,
  stage_id uuid not null,
  owner_id uuid not null default auth.uid(),
  last_activity_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  foreign key (organization_id, pipeline_id, stage_id) references public.pipeline_stages(organization_id, pipeline_id, id),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index deals_active_organization_idx on public.deals(organization_id, created_at desc) where deleted_at is null;
create index deals_stage_idx on public.deals(organization_id, pipeline_id, stage_id) where deleted_at is null;
create trigger deals_updated_at before update on public.deals
  for each row execute function oblicua_private.touch_updated_at();
-- Propietario: usuario activo de la cuenta (a diferencia de contactos, puede ser otro usuario).
create trigger deals_validate_owner before insert or update of owner_id on public.deals
  for each row execute function oblicua_private.validate_contact_owner();

-- Ni etapas archivadas ni pipelines archivados reciben negocios.
create function oblicua_private.validate_deal_stage()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id and new.pipeline_id is not distinct from old.pipeline_id then
    return new;
  end if;
  if not exists (
    select 1 from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
    where s.id = new.stage_id and s.pipeline_id = new.pipeline_id and s.deleted_at is null and p.deleted_at is null
  ) then
    raise exception 'La etapa no pertenece a un pipeline activo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_deal_stage() from public, anon, authenticated;
create trigger deals_validate_stage before insert or update of stage_id, pipeline_id on public.deals
  for each row execute function oblicua_private.validate_deal_stage();

-- No se archiva una etapa ni un pipeline con negocios activos.
create function oblicua_private.protect_pipeline_in_use()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if tg_table_name = 'pipeline_stages' and exists (
      select 1 from public.deals where stage_id = new.id and deleted_at is null
    ) then raise exception 'La etapa tiene negocios activos'; end if;
    if tg_table_name = 'pipelines' and exists (
      select 1 from public.deals where pipeline_id = new.id and deleted_at is null
    ) then raise exception 'El pipeline tiene negocios activos'; end if;
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.protect_pipeline_in_use() from public, anon, authenticated;
create trigger pipelines_protect_in_use before update of deleted_at on public.pipelines
  for each row execute function oblicua_private.protect_pipeline_in_use();
create trigger pipeline_stages_protect_in_use before update of deleted_at on public.pipeline_stages
  for each row execute function oblicua_private.protect_pipeline_in_use();

create table public.deal_custom_values (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  deal_id uuid not null,
  field_id uuid not null,
  value text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  foreign key (organization_id, field_id) references public.custom_fields(organization_id, id),
  unique (deal_id, field_id),
  check ((deleted_at is null) = (deleted_by is null))
);
create trigger deal_custom_values_updated_at before update on public.deal_custom_values
  for each row execute function oblicua_private.touch_updated_at();

create function oblicua_private.validate_deal_custom_value()
returns trigger language plpgsql set search_path = '' as $$
declare
  definition public.custom_fields%rowtype;
begin
  select * into definition from public.custom_fields
    where id = new.field_id and organization_id = new.organization_id
      and object_type = 'deal' and deleted_at is null;
  if not found then raise exception 'Campo personalizado inválido'; end if;
  if new.value = '' then
    if definition.required then raise exception 'Este campo es obligatorio'; end if;
    return new;
  end if;
  if definition.field_type = 'select' and not new.value = any(definition.options) then
    raise exception 'Opción no permitida';
  elsif definition.field_type = 'checkbox' and new.value not in ('true', 'false') then
    raise exception 'La casilla debe ser true o false';
  elsif definition.field_type = 'number' and new.value !~ '^-?[0-9]+(\.[0-9]+)?$' then
    raise exception 'Número inválido';
  elsif definition.field_type = 'digits' and new.value !~ '^[0-9]+$' then
    raise exception 'Solo se permiten dígitos';
  elsif definition.field_type = 'date' and new.value !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Fecha inválida';
  end if;
  if char_length(new.value) > 4000 then raise exception 'Valor demasiado largo'; end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_deal_custom_value() from public, anon, authenticated;
create trigger deal_custom_values_validate before insert or update on public.deal_custom_values
  for each row execute function oblicua_private.validate_deal_custom_value();

-- ─── Asociaciones del negocio ─────────────────────────────────────────────────
create table public.deal_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  deal_id uuid not null,
  contact_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index deal_contacts_active_pair_idx on public.deal_contacts(deal_id, contact_id) where deleted_at is null;

create table public.deal_companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  deal_id uuid not null,
  company_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index deal_companies_active_pair_idx on public.deal_companies(deal_id, company_id) where deleted_at is null;

-- ─── Notas y última actividad del negocio ─────────────────────────────────────
alter table public.activities
  add column deal_id uuid,
  add constraint activities_deal_fk foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  drop constraint activities_single_target,
  add constraint activities_single_target check (num_nonnulls(contact_id, company_id, deal_id) = 1);
create index activities_deal_idx on public.activities(organization_id, deal_id, created_at desc)
  where deleted_at is null and deal_id is not null;

create or replace function oblicua_private.refresh_last_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_data public.activities%rowtype := coalesce(new, old);
begin
  if row_data.contact_id is not null then
    update public.contacts set last_activity_at = (
      select max(created_at) from public.activities where contact_id = row_data.contact_id and deleted_at is null
    ) where id = row_data.contact_id;
  end if;
  if row_data.company_id is not null then
    update public.companies set last_activity_at = (
      select max(created_at) from public.activities where company_id = row_data.company_id and deleted_at is null
    ) where id = row_data.company_id;
  end if;
  if row_data.deal_id is not null then
    update public.deals set last_activity_at = (
      select max(created_at) from public.activities where deal_id = row_data.deal_id and deleted_at is null
    ) where id = row_data.deal_id;
  end if;
  return null;
end;
$$;

-- ─── Permisos y RLS ───────────────────────────────────────────────────────────
alter table public.pipelines enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.deals enable row level security;
alter table public.deal_custom_values enable row level security;
alter table public.deal_contacts enable row level security;
alter table public.deal_companies enable row level security;
revoke all on public.pipelines, public.pipeline_stages, public.deals, public.deal_custom_values,
  public.deal_contacts, public.deal_companies from anon, authenticated;

grant select, insert on public.pipelines, public.pipeline_stages to authenticated;
grant update (name, position, deleted_at, deleted_by) on public.pipelines to authenticated;
grant update (name, position, outcome, deleted_at, deleted_by) on public.pipeline_stages to authenticated;
grant select, insert on public.deals to authenticated;
grant update (name, amount, pipeline_id, stage_id, owner_id, deleted_at, deleted_by) on public.deals to authenticated;
grant select, insert on public.deal_custom_values, public.deal_contacts, public.deal_companies to authenticated;
grant update (value, deleted_at, deleted_by) on public.deal_custom_values to authenticated;
grant update (deleted_at, deleted_by) on public.deal_contacts, public.deal_companies to authenticated;

-- ¿El usuario actual es superadministrador activo de su cuenta?
create function oblicua_private.is_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'superadmin' and p.deleted_at is null)
$$;
revoke all on function oblicua_private.is_superadmin() from public, anon, authenticated;
grant execute on function oblicua_private.is_superadmin() to authenticated;

-- Pipelines: todos los ven; solo el superadministrador los configura.
create policy pipelines_read on public.pipelines for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or oblicua_private.is_superadmin()));
create policy pipelines_insert on public.pipelines for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_superadmin());
create policy pipelines_update on public.pipelines for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_superadmin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy pipeline_stages_read on public.pipeline_stages for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or oblicua_private.is_superadmin()));
create policy pipeline_stages_insert on public.pipeline_stages for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_superadmin());
create policy pipeline_stages_update on public.pipeline_stages for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_superadmin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Negocios: cualquier miembro activo crea y edita; el propietario puede ser otro usuario.
create policy deals_read on public.deals for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy deals_insert on public.deals for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy deals_update on public.deals for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

create policy deal_custom_values_read on public.deal_custom_values for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy deal_custom_values_insert on public.deal_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy deal_custom_values_update on public.deal_custom_values for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id());

create policy deal_contacts_read on public.deal_contacts for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy deal_contacts_insert on public.deal_contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy deal_contacts_update on public.deal_contacts for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy deal_companies_read on public.deal_companies for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy deal_companies_insert on public.deal_companies for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy deal_companies_update on public.deal_companies for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
