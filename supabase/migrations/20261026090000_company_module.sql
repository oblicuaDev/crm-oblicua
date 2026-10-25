begin;

-- Empresas comerciales (clientes/prospectos). Distintas de public.organizations,
-- que es la cuenta usuaria del CRM.
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 160),
  -- Dominio normalizado: minúsculas, sin protocolo, sin www ni ruta.
  domain text not null check (
    domain = lower(domain)
    and domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    and length(domain) <= 253
  ),
  owner_id uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
-- Un dominio identifica una sola empresa activa por cuenta.
create unique index companies_active_domain_idx on public.companies(organization_id, domain)
  where deleted_at is null;
create index companies_active_organization_idx on public.companies(organization_id, created_at desc)
  where deleted_at is null;
create index companies_owner_idx on public.companies(organization_id, owner_id) where deleted_at is null;
create trigger companies_updated_at before update on public.companies
  for each row execute function oblicua_private.touch_updated_at();

-- Los dominios de correo gratuito no identifican una empresa.
create function oblicua_private.validate_company_domain()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.domain ~ '(^|\.)(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail)\.[a-z.]+$' then
    raise exception 'Usa el dominio web de la empresa, no un correo gratuito';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_company_domain() from public, anon, authenticated;
create trigger companies_validate_domain before insert or update of domain on public.companies
  for each row execute function oblicua_private.validate_company_domain();

-- La misma regla de propietario que contactos: usuario activo de la cuenta.
create trigger companies_validate_owner before insert or update of owner_id on public.companies
  for each row execute function oblicua_private.validate_contact_owner();

create table public.company_custom_values (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  company_id uuid not null,
  field_id uuid not null,
  value text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  foreign key (organization_id, field_id) references public.custom_fields(organization_id, id),
  unique (company_id, field_id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index company_custom_values_field_idx on public.company_custom_values(organization_id, field_id)
  where deleted_at is null;
create trigger company_custom_values_updated_at before update on public.company_custom_values
  for each row execute function oblicua_private.touch_updated_at();

-- Validación de tipo y opciones, igual que en contactos.
create function oblicua_private.validate_company_custom_value()
returns trigger language plpgsql set search_path = '' as $$
declare
  definition public.custom_fields%rowtype;
begin
  select * into definition from public.custom_fields
    where id = new.field_id and organization_id = new.organization_id
      and object_type = 'company' and deleted_at is null;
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
  elsif definition.field_type = 'date' and new.value !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Fecha inválida';
  end if;
  if char_length(new.value) > 4000 then raise exception 'Valor demasiado largo'; end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_company_custom_value() from public, anon, authenticated;
create trigger company_custom_values_validate before insert or update on public.company_custom_values
  for each row execute function oblicua_private.validate_company_custom_value();

alter table public.companies enable row level security;
alter table public.company_custom_values enable row level security;
revoke all on public.companies, public.company_custom_values from anon, authenticated;
grant select, insert on public.companies to authenticated;
grant update (name, domain, owner_id, deleted_at, deleted_by) on public.companies to authenticated;
grant select, insert on public.company_custom_values to authenticated;
grant update (value, deleted_at, deleted_by) on public.company_custom_values to authenticated;

create policy companies_read on public.companies for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy companies_insert on public.companies for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid())
    and organization_id = oblicua_private.current_organization_id());
create policy companies_update on public.companies for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));

create policy company_custom_values_read on public.company_custom_values for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy company_custom_values_insert on public.company_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy company_custom_values_update on public.company_custom_values for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id());

-- Las actividades (notas) ahora pueden pertenecer a un contacto o a una empresa.
alter table public.activities
  alter column contact_id drop not null,
  add column company_id uuid,
  add constraint activities_company_fk foreign key (organization_id, company_id)
    references public.companies(organization_id, id),
  add constraint activities_single_target check (num_nonnulls(contact_id, company_id) = 1);
create index activities_company_idx on public.activities(organization_id, company_id, created_at desc)
  where deleted_at is null and company_id is not null;

commit;
