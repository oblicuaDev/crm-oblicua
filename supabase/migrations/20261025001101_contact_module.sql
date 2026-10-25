begin;

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  first_name text not null check (length(btrim(first_name)) between 1 and 80),
  last_name text not null check (length(btrim(last_name)) between 1 and 80),
  email text not null check (email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone text not null check (length(btrim(phone)) between 3 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index contacts_active_organization_idx on public.contacts(organization_id, created_at desc)
  where deleted_at is null;
create index contacts_email_idx on public.contacts(organization_id, lower(email))
  where deleted_at is null;
create trigger contacts_updated_at before update on public.contacts
  for each row execute function oblicua_private.touch_updated_at();

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  object_type text not null check (object_type in ('contact', 'company', 'deal')),
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  label text not null check (length(btrim(label)) between 1 and 120),
  field_type text not null check (field_type in ('text', 'textarea', 'number', 'date', 'select', 'checkbox')),
  options text[] not null default '{}',
  required boolean not null default false,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  check ((field_type = 'select' and cardinality(options) between 1 and 100)
    or (field_type <> 'select' and cardinality(options) = 0)),
  check (array_position(options, null) is null)
);
create unique index custom_fields_active_key_idx
  on public.custom_fields(organization_id, object_type, field_key)
  where deleted_at is null;
create index custom_fields_active_object_idx
  on public.custom_fields(organization_id, object_type, created_at)
  where deleted_at is null;
create trigger custom_fields_updated_at before update on public.custom_fields
  for each row execute function oblicua_private.touch_updated_at();

create table public.contact_custom_values (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  contact_id uuid not null,
  field_id uuid not null,
  value text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  foreign key (organization_id, field_id) references public.custom_fields(organization_id, id),
  unique (contact_id, field_id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index contact_custom_values_field_idx on public.contact_custom_values(organization_id, field_id)
  where deleted_at is null;
create trigger contact_custom_values_updated_at before update on public.contact_custom_values
  for each row execute function oblicua_private.touch_updated_at();

-- El tipo y las opciones se validan también en Postgres para evitar que un
-- cliente omita las reglas del formulario.
create function oblicua_private.validate_contact_custom_value()
returns trigger language plpgsql set search_path = '' as $$
declare
  definition public.custom_fields%rowtype;
begin
  select * into definition from public.custom_fields
    where id = new.field_id and organization_id = new.organization_id
      and object_type = 'contact' and deleted_at is null;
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
revoke all on function oblicua_private.validate_contact_custom_value() from public, anon, authenticated;
create trigger contact_custom_values_validate before insert or update on public.contact_custom_values
  for each row execute function oblicua_private.validate_contact_custom_value();

alter table public.contacts enable row level security;
alter table public.custom_fields enable row level security;
alter table public.contact_custom_values enable row level security;
revoke all on public.contacts, public.custom_fields, public.contact_custom_values from anon, authenticated;
grant select, insert on public.contacts to authenticated;
grant update (first_name, last_name, email, phone, deleted_at, deleted_by) on public.contacts to authenticated;
grant select, insert on public.custom_fields to authenticated;
grant update (label, options, required, description, deleted_at, deleted_by) on public.custom_fields to authenticated;
grant select, insert on public.contact_custom_values to authenticated;
grant update (value, deleted_at, deleted_by) on public.contact_custom_values to authenticated;

create policy contacts_read on public.contacts for select to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
  ));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
  ));
create policy contacts_update on public.contacts for update to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null
  ))
  with check (organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null
  ) and (deleted_at is null or deleted_by = (select auth.uid())));

create policy custom_fields_read on public.custom_fields for select to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
  ));
create policy custom_fields_insert on public.custom_fields for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.role = 'superadmin'
      and p.deleted_at is null and o.deleted_at is null
  ));
create policy custom_fields_update on public.custom_fields for update to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid())
      and p.role = 'superadmin' and p.deleted_at is null
  ))
  with check (organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid())
      and p.role = 'superadmin' and p.deleted_at is null
  ) and (deleted_at is null or deleted_by = (select auth.uid())));

create policy contact_values_read on public.contact_custom_values for select to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
  ) and exists (select 1 from public.contacts c where c.id = contact_id and c.deleted_at is null)
    and exists (select 1 from public.custom_fields f where f.id = field_id and f.deleted_at is null));
create policy contact_values_insert on public.contact_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null
  ) and exists (select 1 from public.contacts c where c.id = contact_id and c.deleted_at is null)
    and exists (select 1 from public.custom_fields f where f.id = field_id and f.deleted_at is null));
create policy contact_values_update on public.contact_custom_values for update to authenticated
  using (deleted_at is null and organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null
  ))
  with check (organization_id = (
    select p.organization_id from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null
  ) and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
