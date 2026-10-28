begin;

-- Matriz de permisos por rol, configurable por empresa.
-- Una fila por rol; los valores reflejan lo que el superadmin configuró en
-- Configuración → Permisos. La autorización real la aplican las políticas RLS
-- existentes por empresa; esta tabla guarda la configuración visible en la UI.
create table public.role_permissions (
  organization_id    uuid not null references public.organizations(id),
  role               text not null check (role in ('admin', 'manager', 'sales')),
  contact_permission text not null default 'edit'   check (contact_permission in ('none', 'view', 'edit', 'delete')),
  company_permission text not null default 'view'   check (company_permission in ('none', 'view', 'edit', 'delete')),
  deal_permission    text not null default 'edit'   check (deal_permission    in ('none', 'view', 'edit', 'delete')),
  can_manage_team    boolean not null default false,
  can_export         boolean not null default false,
  primary key (organization_id, role)
);

alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from anon, authenticated;
grant select on public.role_permissions to authenticated;

create policy role_permissions_read on public.role_permissions for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());

-- Siembra los valores predeterminados para una empresa.
create function oblicua_private.seed_role_permissions(p_org_id uuid)
returns void language sql set search_path = '' as $$
  insert into public.role_permissions(
    organization_id, role,
    contact_permission, company_permission, deal_permission,
    can_manage_team, can_export
  )
  values
    (p_org_id, 'admin',   'delete', 'delete', 'delete', true,  true),
    (p_org_id, 'manager', 'edit',   'edit',   'delete', false, true),
    (p_org_id, 'sales',   'edit',   'view',   'edit',   false, false)
  on conflict do nothing;
$$;

-- Sembrar para las empresas ya existentes.
do $$
declare v_id uuid;
begin
  for v_id in select id from public.organizations loop
    perform oblicua_private.seed_role_permissions(v_id);
  end loop;
end;
$$;

-- Sembrar automáticamente al registrar una empresa nueva.
create function oblicua_private.after_organization_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform oblicua_private.seed_role_permissions(new.id);
  return new;
end;
$$;
create trigger organizations_seed_permissions
  after insert on public.organizations
  for each row execute function oblicua_private.after_organization_insert();

-- Guardar la matriz completa de permisos (solo superadmin).
create function public.save_role_permissions(p_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org_id uuid;
  v_item   jsonb;
  v_role   text;
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede modificar los permisos';
  end if;
  select oblicua_private.current_organization_id() into v_org_id;

  for v_item in select value from jsonb_array_elements(p_permissions)
  loop
    v_role := v_item->>'role';
    if v_role not in ('admin', 'manager', 'sales') then continue; end if;
    insert into public.role_permissions(
      organization_id, role,
      contact_permission, company_permission, deal_permission,
      can_manage_team, can_export
    )
    values (
      v_org_id, v_role,
      v_item->>'contact', v_item->>'company', v_item->>'deal',
      (v_item->>'canManageTeam')::boolean,
      (v_item->>'canExport')::boolean
    )
    on conflict (organization_id, role) do update set
      contact_permission = excluded.contact_permission,
      company_permission = excluded.company_permission,
      deal_permission    = excluded.deal_permission,
      can_manage_team    = excluded.can_manage_team,
      can_export         = excluded.can_export;
  end loop;
end;
$$;
revoke all on function public.save_role_permissions from public, anon;
grant execute on function public.save_role_permissions to authenticated;

commit;
