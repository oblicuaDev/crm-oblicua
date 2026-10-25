begin;

create schema if not exists oblicua_private;
revoke all on schema oblicua_private from public, anon, authenticated;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 160),
  nit text not null unique check (nit ~ '^[0-9]{6,15}(-[0-9])?$'),
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  check ((deleted_at is null) = (deleted_by is null)),
  check (logo_path is null or logo_path like id::text || '/%')
);

create table public.profiles (
  id uuid primary key references auth.users(id),
  organization_id uuid not null references public.organizations(id),
  first_name text not null check (length(btrim(first_name)) between 1 and 80),
  last_name text not null check (length(btrim(last_name)) between 1 and 80),
  job_title text not null check (length(btrim(job_title)) between 1 and 120),
  role text not null default 'sales' check (role in ('superadmin', 'admin', 'manager', 'sales')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index profiles_organization_id_idx on public.profiles(organization_id);
create index profiles_deleted_by_idx on public.profiles(deleted_by) where deleted_by is not null;
create index organizations_created_by_idx on public.organizations(created_by);
create index organizations_deleted_by_idx on public.organizations(deleted_by) where deleted_by is not null;

create function oblicua_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function oblicua_private.touch_updated_at() from public, anon, authenticated;
create trigger organizations_updated_at before update on public.organizations
  for each row execute function oblicua_private.touch_updated_at();
create trigger profiles_updated_at before update on public.profiles
  for each row execute function oblicua_private.touch_updated_at();

-- Esta función solo se invoca como trigger de auth.users. La transacción de
-- Auth revierte usuario, empresa y perfil si falta un dato o el NIT ya existe.
-- user_metadata aporta datos descriptivos, nunca la empresa ni el rol autorizado.
create function oblicua_private.register_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid;
  details jsonb := new.raw_user_meta_data;
begin
  if tg_table_schema <> 'auth' or tg_table_name <> 'users' or tg_op <> 'INSERT' then
    raise exception 'Invalid registration context';
  end if;
  if new.email is null or new.is_anonymous then
    raise exception 'Email account required';
  end if;
  insert into public.organizations(name, nit, created_by)
  values (
    btrim(details->>'organization_name'),
    regexp_replace(details->>'organization_nit', '[.[:space:]]', '', 'g'),
    new.id
  ) returning id into company_id;
  insert into public.profiles(id, organization_id, first_name, last_name, job_title, role)
  values (new.id, company_id, btrim(details->>'first_name'), btrim(details->>'last_name'),
    btrim(details->>'job_title'), 'superadmin');
  return new;
end;
$$;
revoke all on function oblicua_private.register_account() from public, anon, authenticated;
create trigger oblicua_register_account after insert on auth.users
  for each row execute function oblicua_private.register_account();

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
revoke all on public.organizations, public.profiles from anon, authenticated;
grant select on public.organizations, public.profiles to authenticated;
grant update (first_name, last_name, job_title) on public.profiles to authenticated;
grant update (logo_path) on public.organizations to authenticated;

create policy profiles_read_self on public.profiles for select to authenticated
  using (id = (select auth.uid()) and deleted_at is null);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and deleted_at is null)
  with check (id = (select auth.uid()) and deleted_at is null);
create policy organizations_read_member on public.organizations for select to authenticated
  using (deleted_at is null and exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
      and p.organization_id = organizations.id and p.deleted_at is null
  ));
create policy organizations_update_logo on public.organizations for update to authenticated
  using (deleted_at is null and exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
      and p.organization_id = organizations.id and p.role = 'superadmin' and p.deleted_at is null
  ))
  with check (deleted_at is null and exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
      and p.organization_id = organizations.id and p.role = 'superadmin' and p.deleted_at is null
  ));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('organization-logos', 'organization-logos', false, 204800, array['image/jpeg', 'image/png']);

create policy organization_logos_read on storage.objects for select to authenticated
using (bucket_id = 'organization-logos' and exists (
  select 1 from public.organizations o
  where o.id::text = (storage.foldername(name))[1] and o.deleted_at is null
));
create policy organization_logos_insert on storage.objects for insert to authenticated
with check (bucket_id = 'organization-logos' and exists (
  select 1 from public.profiles p join public.organizations o on o.id = p.organization_id
  where p.id = (select auth.uid()) and p.role = 'superadmin' and p.deleted_at is null
    and o.deleted_at is null and o.id::text = (storage.foldername(name))[1]
));
-- Sin DELETE ni UPDATE de objetos: los logos anteriores se conservan.

commit;
