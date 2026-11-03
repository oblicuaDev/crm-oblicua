begin;
-- Ajustes de la auditoría de seguridad del 2026-10-31.
--
-- En producción quedó aplicada la primera versión de 20261109110000_audit_log:
-- update_member_role(p_member_id, p_new_role) dejaba que un admin se asignara
-- superadmin, deactivate_member aceptaba admins y log_audit_event estaba abierto
-- a cualquier usuario. Esta migración deja las funciones como las corrige ahora
-- ese archivo, de modo que el resultado es el mismo en producción y en una base
-- nueva.

-- ─── Auditoría: solo la escriben funciones definer y triggers ─────────────────
alter function public.log_audit_event(text, text, text, text, jsonb) set search_path = '';
revoke all on function public.log_audit_event(text, text, text, text, jsonb) from public, anon, authenticated;
alter function public.audit_entity_changes() set search_path = '';
revoke all on function public.audit_entity_changes() from public, anon, authenticated;

-- ─── Gestión de equipo ────────────────────────────────────────────────────────
-- update_member_role vuelve a la firma (p_member_id, p_role) que usa el
-- frontend; renombrar un parámetro exige borrar la función.
drop function if exists public.update_member_role(uuid, text);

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

-- save_role_permissions (20261109120000): search_path vacío como el resto de
-- funciones definer (su cuerpo ya usa nombres calificados) y sin EXECUTE para
-- PUBLIC ni anon.
alter function public.save_role_permissions(jsonb) set search_path = '';
revoke all on function public.save_role_permissions(jsonb) from public, anon;
grant execute on function public.save_role_permissions(jsonb) to authenticated;

-- ─── Registro de correos ──────────────────────────────────────────────────────
-- El navegador y las funciones solo eligen empresa, autor, destinatarios, asunto
-- y estado. created_at, deleted_at y deleted_by quedan en manos de la base, así
-- el registro de envíos no se puede fechar a mano.
revoke insert on public.email_messages from authenticated;
grant insert (organization_id, created_by, recipients, subject, status) on public.email_messages to authenticated;

commit;
