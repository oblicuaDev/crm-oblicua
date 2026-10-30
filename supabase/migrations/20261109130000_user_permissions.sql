begin;

-- Permisos individuales por usuario que sobreescriben los del rol.
-- Si no existe fila para un usuario, se usan los permisos de su rol.
create table public.user_permissions (
  user_id              uuid        primary key references public.profiles(id) on delete cascade,
  organization_id      uuid        not null references public.organizations(id),
  -- Contactos
  contact_view_scope   text        not null default 'all'  check (contact_view_scope   in ('none','own','all')),
  contact_can_create   boolean     not null default true,
  contact_edit_scope   text        not null default 'own'  check (contact_edit_scope   in ('none','own','all')),
  contact_delete_scope text        not null default 'none' check (contact_delete_scope in ('none','own','all')),
  -- Empresas
  company_view_scope   text        not null default 'all'  check (company_view_scope   in ('none','own','all')),
  company_can_create   boolean     not null default false,
  company_edit_scope   text        not null default 'none' check (company_edit_scope   in ('none','own','all')),
  company_delete_scope text        not null default 'none' check (company_delete_scope in ('none','own','all')),
  -- Negocios
  deal_view_scope      text        not null default 'all'  check (deal_view_scope      in ('none','own','all')),
  deal_can_create      boolean     not null default true,
  deal_edit_scope      text        not null default 'own'  check (deal_edit_scope      in ('none','own','all')),
  deal_delete_scope    text        not null default 'none' check (deal_delete_scope    in ('none','own','all')),
  -- General
  can_manage_team      boolean     not null default false,
  can_export           boolean     not null default false,
  updated_at           timestamptz not null default now()
);

create trigger user_permissions_updated_at
  before update on public.user_permissions
  for each row execute function oblicua_private.touch_updated_at();

alter table public.user_permissions enable row level security;
revoke all on public.user_permissions from anon, authenticated;
grant select on public.user_permissions to authenticated;

-- El usuario puede leer sus propios permisos
create policy user_permissions_read_own on public.user_permissions for select to authenticated
  using (user_id = auth.uid());

-- Admin y superadmin pueden leer todos los de su organización
create policy user_permissions_read_admin on public.user_permissions for select to authenticated
  using (
    organization_id = oblicua_private.current_organization_id()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('superadmin', 'admin')
        and p.deleted_at is null
    )
  );

-- Solo admin/superadmin pueden escribir
grant insert, update, delete on public.user_permissions to authenticated;

create policy user_permissions_write on public.user_permissions for all to authenticated
  using (
    organization_id = oblicua_private.current_organization_id()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('superadmin', 'admin')
        and p.deleted_at is null
    )
  )
  with check (
    organization_id = oblicua_private.current_organization_id()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('superadmin', 'admin')
        and p.deleted_at is null
    )
    -- El usuario al que se le asignan permisos debe ser de la misma organización
    and exists (
      select 1 from public.profiles target
      where target.id = user_permissions.user_id
        and target.organization_id = user_permissions.organization_id
    )
  );

commit;
