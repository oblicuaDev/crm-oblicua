begin;

-- Tabla inmutable de auditoría: solo INSERT, nunca UPDATE ni DELETE
create table public.audit_logs (
  id          bigserial   primary key,
  org_id      uuid        not null references public.organizations(id),
  user_id     uuid        references auth.users(id),
  user_name   text,
  action      text        not null,
  entity_type text        not null,
  entity_id   text,
  entity_name text,
  details     jsonb,
  created_at  timestamptz not null default now()
);

create index audit_logs_org_time_idx    on public.audit_logs(org_id, created_at desc);
create index audit_logs_entity_idx      on public.audit_logs(org_id, entity_type, entity_id);

alter table public.audit_logs enable row level security;

-- Solo admins y superadmins pueden leer los logs de su organización
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

create policy audit_logs_read on public.audit_logs for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where  p.id              = auth.uid()
      and  p.organization_id = audit_logs.org_id
      and  p.role            in ('superadmin', 'admin')
      and  p.deleted_at      is null
  ));

-- Los logs solo se insertan desde funciones security definer, nunca directamente
-- desde el cliente.

-- Función principal para registrar eventos desde código de la app o triggers
create or replace function public.log_audit_event(
  p_action      text,
  p_entity_type text,
  p_entity_id   text    default null,
  p_entity_name text    default null,
  p_details     jsonb   default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id    uuid;
  v_user_name text;
begin
  select p.organization_id,
         p.first_name || ' ' || p.last_name
  into   v_org_id, v_user_name
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.deleted_at is null;

  if v_org_id is null then return; end if;

  insert into public.audit_logs(org_id, user_id, user_name, action, entity_type, entity_id, entity_name, details)
  values (v_org_id, auth.uid(), v_user_name, p_action, p_entity_type, p_entity_id, p_entity_name, p_details);
end;
$$;

-- Solo la llaman funciones definer y triggers: un usuario no puede escribir
-- entradas a su nombre.
revoke all on function public.log_audit_event(text, text, text, text, jsonb) from public, anon, authenticated;

-- Función de trigger para contactos, empresas y negocios
create or replace function public.audit_entity_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action      text;
  v_entity_id   text;
  v_entity_name text;
  v_org_id      uuid;
  v_user_name   text;
begin
  if    tg_op = 'INSERT' then v_action := 'created';
  elsif tg_op = 'UPDATE' then v_action := 'updated';
  elsif tg_op = 'DELETE' then v_action := 'deleted';
  end if;

  case tg_table_name
    when 'contacts' then
      v_entity_id   := coalesce(new.id, old.id)::text;
      v_entity_name := case tg_op when 'DELETE' then old.first_name || ' ' || old.last_name
                                                  else new.first_name || ' ' || new.last_name end;
      v_org_id      := coalesce(new.organization_id, old.organization_id);
    when 'companies' then
      v_entity_id   := coalesce(new.id, old.id)::text;
      v_entity_name := case tg_op when 'DELETE' then old.name else new.name end;
      v_org_id      := coalesce(new.organization_id, old.organization_id);
    when 'deals' then
      v_entity_id   := coalesce(new.id, old.id)::text;
      v_entity_name := case tg_op when 'DELETE' then old.name else new.name end;
      v_org_id      := coalesce(new.organization_id, old.organization_id);
    else
      return coalesce(new, old);
  end case;

  if v_org_id is null then return coalesce(new, old); end if;

  select p.first_name || ' ' || p.last_name
  into   v_user_name
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.deleted_at is null;

  insert into public.audit_logs(org_id, user_id, user_name, action, entity_type, entity_id, entity_name)
  values (v_org_id, auth.uid(), v_user_name, v_action, tg_table_name::text, v_entity_id, v_entity_name);

  return coalesce(new, old);
end;
$$;

create trigger contacts_audit
  after insert or update or delete on public.contacts
  for each row execute function public.audit_entity_changes();

create trigger companies_audit
  after insert or update or delete on public.companies
  for each row execute function public.audit_entity_changes();

create trigger deals_audit
  after insert or update or delete on public.deals
  for each row execute function public.audit_entity_changes();

revoke all on function public.audit_entity_changes() from public, anon, authenticated;

-- Funciones de gestión de equipo: mismas reglas y firmas que en
-- 20261108095000_member_invitations.sql (el frontend llama con esos nombres de
-- parámetro), y además registran auditoría.

-- invite_member: superadmin o admin; nunca a un miembro activo.
create or replace function public.invite_member(
  p_email      text,
  p_role       text,
  p_first_name text default null,
  p_last_name  text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_inv_id uuid;
  v_email  text := lower(btrim(p_email));
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = (select auth.uid())
    and  p.role in ('superadmin', 'admin')
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo los administradores pueden invitar usuarios'; end if;
  if p_role not in ('admin', 'manager', 'sales') then raise exception 'Rol inválido'; end if;
  if exists (
    select 1 from auth.users u join public.profiles pr on pr.id = u.id
    where lower(u.email) = v_email and pr.organization_id = v_org_id and pr.deleted_at is null
  ) then
    raise exception 'Este correo ya pertenece a un miembro activo de la empresa';
  end if;

  insert into public.member_invitations(organization_id, email, role, first_name, last_name, invited_by)
  values (
    v_org_id, v_email, p_role,
    nullif(btrim(coalesce(p_first_name, '')), ''),
    nullif(btrim(coalesce(p_last_name,  '')), ''),
    (select auth.uid())
  )
  returning id into v_inv_id;

  perform public.log_audit_event('invited', 'user', v_inv_id::text,
    coalesce(nullif(btrim(concat_ws(' ', p_first_name, p_last_name)), ''), v_email),
    jsonb_build_object('email', v_email, 'role', p_role));

  return v_inv_id;
end;
$$;
revoke all on function public.invite_member(text, text, text, text) from public, anon;
grant execute on function public.invite_member(text, text, text, text) to authenticated;

-- update_member_role: solo superadmin, solo roles asignables y nunca el propio.
create or replace function public.update_member_role(p_member_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_name text;
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede cambiar roles';
  end if;
  if p_role not in ('admin', 'manager', 'sales') then
    raise exception 'Rol inválido';
  end if;
  update public.profiles
  set    role = p_role, updated_at = now()
  where  id = p_member_id
    and  organization_id = oblicua_private.current_organization_id()
    and  id <> (select auth.uid())
    and  deleted_at is null
  returning first_name || ' ' || last_name into v_member_name;
  if not found then
    raise exception 'Miembro no encontrado o no pertenece a tu empresa';
  end if;

  perform public.log_audit_event('role_changed', 'user', p_member_id::text, v_member_name,
    jsonb_build_object('new_role', p_role));
end;
$$;
revoke all on function public.update_member_role(uuid, text) from public, anon;
grant execute on function public.update_member_role(uuid, text) to authenticated;

-- deactivate_member: solo superadmin, nunca a sí mismo.
create or replace function public.deactivate_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_name text;
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede desactivar miembros';
  end if;
  update public.profiles
  set    deleted_at = now(), deleted_by = (select auth.uid()), updated_at = now()
  where  id = p_member_id
    and  organization_id = oblicua_private.current_organization_id()
    and  id <> (select auth.uid())
    and  deleted_at is null
  returning first_name || ' ' || last_name into v_member_name;
  if not found then
    raise exception 'Miembro no encontrado o ya desactivado';
  end if;

  perform public.log_audit_event('deactivated', 'user', p_member_id::text, v_member_name);
end;
$$;
revoke all on function public.deactivate_member(uuid) from public, anon;
grant execute on function public.deactivate_member(uuid) to authenticated;

-- reactivate_member: solo superadmin.
create or replace function public.reactivate_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_name text;
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede reactivar miembros';
  end if;
  update public.profiles
  set    deleted_at = null, deleted_by = null, updated_at = now()
  where  id = p_member_id
    and  organization_id = oblicua_private.current_organization_id()
    and  id <> (select auth.uid())
  returning first_name || ' ' || last_name into v_member_name;
  if not found then
    raise exception 'Miembro no encontrado o no pertenece a tu empresa';
  end if;

  perform public.log_audit_event('reactivated', 'user', p_member_id::text, v_member_name);
end;
$$;
revoke all on function public.reactivate_member(uuid) from public, anon;
grant execute on function public.reactivate_member(uuid) to authenticated;

-- save_role_permissions con auditoría (esquema v1; 20261109120000 la reemplaza).
create or replace function public.save_role_permissions(p_permissions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_perm   jsonb;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = (select auth.uid())
    and  p.role = 'superadmin'
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo el superadmin puede modificar permisos'; end if;

  for v_perm in select * from jsonb_array_elements(p_permissions)
  loop
    if v_perm->>'role' not in ('admin', 'manager', 'sales') then continue; end if;
    update public.role_permissions
    set
      contact_permission = (v_perm->>'contact'),
      company_permission = (v_perm->>'company'),
      deal_permission    = (v_perm->>'deal'),
      can_manage_team    = (v_perm->>'canManageTeam')::boolean,
      can_export         = (v_perm->>'canExport')::boolean
    where organization_id = v_org_id
      and role            = (v_perm->>'role');
  end loop;

  perform public.log_audit_event('permissions_changed', 'permissions', v_org_id::text, 'Matriz de permisos',
    p_permissions);
end;
$$;
revoke all on function public.save_role_permissions(jsonb) from public, anon;
grant execute on function public.save_role_permissions(jsonb) to authenticated;

commit;
