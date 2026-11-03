begin;

-- Grupos de campos personalizados por cuenta y tipo de registro. Cada grupo es
-- una caja desplegable en la columna izquierda de la ficha. Los campos sin
-- grupo se muestran en «Información clave», junto a los campos base.
create table public.custom_field_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  object_type text not null check (object_type in ('contact', 'company', 'deal')),
  name text not null check (length(btrim(name)) between 1 and 120
    and oblicua_private.fold(btrim(name)) <> 'informacion clave'),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  -- Para que un campo solo pueda estar en un grupo de su cuenta y su objeto.
  unique (organization_id, object_type, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index custom_field_groups_active_name_idx
  on public.custom_field_groups(organization_id, object_type, lower(btrim(name))) where deleted_at is null;
create trigger custom_field_groups_updated_at before update on public.custom_field_groups
  for each row execute function oblicua_private.touch_updated_at();

alter table public.custom_fields add column group_id uuid;
alter table public.custom_fields add constraint custom_fields_group_fk
  foreign key (organization_id, object_type, group_id)
  references public.custom_field_groups(organization_id, object_type, id);
create index custom_fields_group_idx on public.custom_fields(group_id) where group_id is not null;
grant update (group_id) on public.custom_fields to authenticated;

-- Al archivar un grupo, sus campos vuelven a «Información clave».
create function oblicua_private.release_field_group()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.custom_fields set group_id = null where group_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.release_field_group() from public, anon, authenticated;
create trigger custom_field_groups_release after update of deleted_at on public.custom_field_groups
  for each row execute function oblicua_private.release_field_group();

alter table public.custom_field_groups enable row level security;
revoke all on public.custom_field_groups from anon, authenticated;
grant select, insert on public.custom_field_groups to authenticated;
grant update (name, position, deleted_at, deleted_by) on public.custom_field_groups to authenticated;

-- Como los campos: todos leen; solo el superadministrador los cambia.
create policy custom_field_groups_read on public.custom_field_groups for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy custom_field_groups_insert on public.custom_field_groups for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_superadmin());
create policy custom_field_groups_update on public.custom_field_groups for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_superadmin())
  with check (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
