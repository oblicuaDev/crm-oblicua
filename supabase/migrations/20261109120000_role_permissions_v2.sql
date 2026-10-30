begin;

-- ============================================================
-- Ampliar role_permissions: de un nivel único a permisos
-- granulares por acción (ver, crear, editar, eliminar) y
-- alcance (sin acceso / solo los propios / todos).
-- ============================================================

-- 1. Agregar nuevas columnas con valores derivados de los actuales.
--    Regla de conversión:
--      none   → view=none, create=false, edit=none,   delete=none
--      view   → view=all,  create=false, edit=none,   delete=none
--      edit   → view=all,  create=true,  edit=all,    delete=none
--      delete → view=all,  create=true,  edit=all,    delete=all

alter table public.role_permissions
  add column contact_view_scope    text not null default 'all'
    check (contact_view_scope   in ('none', 'own', 'all')),
  add column contact_can_create    boolean not null default true,
  add column contact_edit_scope    text not null default 'all'
    check (contact_edit_scope   in ('none', 'own', 'all')),
  add column contact_delete_scope  text not null default 'none'
    check (contact_delete_scope in ('none', 'own', 'all')),

  add column company_view_scope    text not null default 'all'
    check (company_view_scope   in ('none', 'own', 'all')),
  add column company_can_create    boolean not null default false,
  add column company_edit_scope    text not null default 'none'
    check (company_edit_scope   in ('none', 'own', 'all')),
  add column company_delete_scope  text not null default 'none'
    check (company_delete_scope in ('none', 'own', 'all')),

  add column deal_view_scope       text not null default 'all'
    check (deal_view_scope      in ('none', 'own', 'all')),
  add column deal_can_create       boolean not null default true,
  add column deal_edit_scope       text not null default 'all'
    check (deal_edit_scope      in ('none', 'own', 'all')),
  add column deal_delete_scope     text not null default 'none'
    check (deal_delete_scope    in ('none', 'own', 'all'));

-- 2. Migrar datos existentes usando los valores del permiso heredado.
update public.role_permissions set
  -- Contactos
  contact_view_scope   = case contact_permission when 'none' then 'none' else 'all' end,
  contact_can_create   = (contact_permission in ('edit', 'delete')),
  contact_edit_scope   = case contact_permission when 'none' then 'none' when 'view' then 'none' else 'all' end,
  contact_delete_scope = case contact_permission when 'delete' then 'all' else 'none' end,
  -- Empresas
  company_view_scope   = case company_permission when 'none' then 'none' else 'all' end,
  company_can_create   = (company_permission in ('edit', 'delete')),
  company_edit_scope   = case company_permission when 'none' then 'none' when 'view' then 'none' else 'all' end,
  company_delete_scope = case company_permission when 'delete' then 'all' else 'none' end,
  -- Negocios
  deal_view_scope      = case deal_permission when 'none' then 'none' else 'all' end,
  deal_can_create      = (deal_permission in ('edit', 'delete')),
  deal_edit_scope      = case deal_permission when 'none' then 'none' when 'view' then 'none' else 'all' end,
  deal_delete_scope    = case deal_permission when 'delete' then 'all' else 'none' end;

-- 3. Eliminar columnas antiguas.
alter table public.role_permissions
  drop column contact_permission,
  drop column company_permission,
  drop column deal_permission;

-- 4. Actualizar la función de siembra de permisos predeterminados.
create or replace function oblicua_private.seed_role_permissions(p_org_id uuid)
returns void language sql set search_path = '' as $$
  insert into public.role_permissions(
    organization_id, role,
    -- Contactos
    contact_view_scope, contact_can_create, contact_edit_scope, contact_delete_scope,
    -- Empresas
    company_view_scope, company_can_create, company_edit_scope, company_delete_scope,
    -- Negocios
    deal_view_scope, deal_can_create, deal_edit_scope, deal_delete_scope,
    -- General
    can_manage_team, can_export
  )
  values
    -- Admin: acceso total a todo
    (p_org_id, 'admin',
      'all',  true,  'all', 'all',
      'all',  true,  'all', 'all',
      'all',  true,  'all', 'all',
      true, true),
    -- Gerente: ve y edita todo, elimina negocios, no gestiona equipo
    (p_org_id, 'manager',
      'all',  true,  'all',  'none',
      'all',  true,  'all',  'none',
      'all',  true,  'all',  'all',
      false, true),
    -- Ventas: ve todo, edita solo los propios, no puede en empresas ni eliminar
    (p_org_id, 'sales',
      'all',  true,  'own',  'none',
      'all',  false, 'none', 'none',
      'all',  true,  'own',  'none',
      false, false)
  on conflict do nothing;
$$;

-- 5. Actualizar la función pública para guardar permisos con el nuevo esquema.
create or replace function public.save_role_permissions(p_permissions jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_item   jsonb;
  v_role   text;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role = 'superadmin'
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo el superadministrador puede modificar los permisos'; end if;

  for v_item in select * from jsonb_array_elements(p_permissions)
  loop
    v_role := v_item->>'role';
    if v_role not in ('admin', 'manager', 'sales') then continue; end if;

    update public.role_permissions set
      -- Contactos
      contact_view_scope   = coalesce(v_item->>'contactViewScope',   contact_view_scope),
      contact_can_create   = coalesce((v_item->>'contactCanCreate')::boolean, contact_can_create),
      contact_edit_scope   = coalesce(v_item->>'contactEditScope',   contact_edit_scope),
      contact_delete_scope = coalesce(v_item->>'contactDeleteScope', contact_delete_scope),
      -- Empresas
      company_view_scope   = coalesce(v_item->>'companyViewScope',   company_view_scope),
      company_can_create   = coalesce((v_item->>'companyCanCreate')::boolean, company_can_create),
      company_edit_scope   = coalesce(v_item->>'companyEditScope',   company_edit_scope),
      company_delete_scope = coalesce(v_item->>'companyDeleteScope', company_delete_scope),
      -- Negocios
      deal_view_scope      = coalesce(v_item->>'dealViewScope',      deal_view_scope),
      deal_can_create      = coalesce((v_item->>'dealCanCreate')::boolean, deal_can_create),
      deal_edit_scope      = coalesce(v_item->>'dealEditScope',      deal_edit_scope),
      deal_delete_scope    = coalesce(v_item->>'dealDeleteScope',    deal_delete_scope),
      -- General
      can_manage_team      = coalesce((v_item->>'canManageTeam')::boolean, can_manage_team),
      can_export           = coalesce((v_item->>'canExport')::boolean,     can_export)
    where organization_id = v_org_id
      and role            = v_role;
  end loop;

  perform public.log_audit_event('permissions_changed', 'permissions', v_org_id::text,
    'Matriz de permisos', p_permissions);
end;
$$;

commit;
