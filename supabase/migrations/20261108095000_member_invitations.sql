begin;

-- is_pending: verdadero para usuarios invitados que aún no completaron su perfil.
alter table public.profiles
  add column is_pending boolean not null default false;

-- El usuario puede poner su propio is_pending en false al completar el perfil.
grant update (is_pending) on public.profiles to authenticated;

-- Invitaciones pendientes de nuevos miembros al equipo.
create table public.member_invitations (
  id              uuid        primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations(id),
  email           text        not null check (lower(btrim(email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role            text        not null default 'sales' check (role in ('admin', 'manager', 'sales')),
  first_name      text        check (first_name is null or length(btrim(first_name)) between 1 and 80),
  last_name       text        check (last_name  is null or length(btrim(last_name))  between 1 and 80),
  invited_by      uuid        not null references auth.users(id),
  created_at      timestamptz not null default now(),
  accepted_at     timestamptz
);

-- Una sola invitación activa por correo y empresa.
create unique index member_invitations_active_idx
  on public.member_invitations (organization_id, lower(email))
  where accepted_at is null;

alter table public.member_invitations enable row level security;
revoke all on public.member_invitations from anon, authenticated;
grant select on public.member_invitations to authenticated;

-- Los miembros de la empresa pueden ver las invitaciones activas (para evitar duplicados).
create policy member_invitations_read on public.member_invitations for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());

-- organization_members: agrega is_pending al resultado. Cambiar las columnas
-- devueltas exige recrear la función; replace solo no lo permite.
drop function public.organization_members();
create function public.organization_members()
returns table (id uuid, first_name text, last_name text, job_title text, role text, email text, is_pending boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, p.job_title, p.role, u.email::text, p.is_pending
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.deleted_at is null
    and p.organization_id = oblicua_private.current_organization_id()
  order by p.first_name, p.last_name
$$;
revoke all on function public.organization_members() from public, anon;
grant execute on function public.organization_members() to authenticated;

-- Vista ampliada para superadmin/admin: incluye miembros desactivados.
create function public.organization_members_admin()
returns table (id uuid, first_name text, last_name text, job_title text, role text, email text, is_pending boolean, deleted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, p.job_title, p.role, u.email::text, p.is_pending, p.deleted_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.organization_id = oblicua_private.current_organization_id()
    and exists (
      select 1 from public.profiles me
      where me.id = (select auth.uid())
        and me.organization_id = oblicua_private.current_organization_id()
        and me.role in ('superadmin', 'admin')
        and me.deleted_at is null
    )
  order by p.deleted_at nulls first, p.first_name, p.last_name
$$;
revoke all on function public.organization_members_admin() from public, anon;
grant execute on function public.organization_members_admin() to authenticated;

-- Crear invitación en la base (solo superadmin o admin).
create function public.invite_member(
  p_email      text,
  p_role       text,
  p_first_name text default null,
  p_last_name  text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org_id      uuid;
  v_caller_role text;
  v_inv_id      uuid;
  v_email       text := lower(btrim(p_email));
begin
  select p.organization_id, p.role into v_org_id, v_caller_role
  from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is null;

  if v_caller_role not in ('superadmin', 'admin') then
    raise exception 'Solo los administradores pueden invitar usuarios';
  end if;
  if p_role not in ('admin', 'manager', 'sales') then
    raise exception 'Rol inválido';
  end if;
  if exists (
    select 1 from auth.users u join public.profiles pr on pr.id = u.id
    where u.email = v_email and pr.organization_id = v_org_id and pr.deleted_at is null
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

  return v_inv_id;
end;
$$;
revoke all on function public.invite_member from public, anon;
grant execute on function public.invite_member to authenticated;

-- Cambiar rol de un miembro (solo superadmin).
create function public.update_member_role(p_member_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede cambiar roles';
  end if;
  if p_role not in ('admin', 'manager', 'sales') then
    raise exception 'Rol inválido';
  end if;
  update public.profiles
  set role = p_role, updated_at = now()
  where id = p_member_id
    and organization_id = oblicua_private.current_organization_id()
    and id <> (select auth.uid())
    and deleted_at is null;
  if not found then
    raise exception 'Miembro no encontrado o no pertenece a tu empresa';
  end if;
end;
$$;
revoke all on function public.update_member_role from public, anon;
grant execute on function public.update_member_role to authenticated;

-- Desactivar un miembro (borrado lógico, solo superadmin).
create function public.deactivate_member(p_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede desactivar miembros';
  end if;
  update public.profiles
  set deleted_at = now(), deleted_by = (select auth.uid()), updated_at = now()
  where id = p_member_id
    and organization_id = oblicua_private.current_organization_id()
    and id <> (select auth.uid())
    and deleted_at is null;
  if not found then
    raise exception 'Miembro no encontrado o ya desactivado';
  end if;
end;
$$;
revoke all on function public.deactivate_member from public, anon;
grant execute on function public.deactivate_member to authenticated;

-- Reactivar un miembro (solo superadmin).
create function public.reactivate_member(p_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not oblicua_private.is_superadmin() then
    raise exception 'Solo el superadministrador puede reactivar miembros';
  end if;
  update public.profiles
  set deleted_at = null, deleted_by = null, updated_at = now()
  where id = p_member_id
    and organization_id = oblicua_private.current_organization_id()
    and id <> (select auth.uid());
  if not found then
    raise exception 'Miembro no encontrado o no pertenece a tu empresa';
  end if;
end;
$$;
revoke all on function public.reactivate_member from public, anon;
grant execute on function public.reactivate_member to authenticated;

-- Modificar register_account para manejar usuarios invitados.
-- Si hay una invitación activa para el correo, se une a la empresa existente
-- con is_pending = true; si no, crea empresa nueva (flujo original).
create or replace function oblicua_private.register_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid;
  details    jsonb := new.raw_user_meta_data;
  inv        record;
begin
  if tg_table_schema <> 'auth' or tg_table_name <> 'users' or tg_op <> 'INSERT' then
    raise exception 'Invalid registration context';
  end if;
  if new.email is null or new.is_anonymous then
    raise exception 'Email account required';
  end if;

  select i.id, i.organization_id, i.role, i.first_name, i.last_name
  into inv
  from public.member_invitations i
  where lower(i.email) = lower(new.email) and i.accepted_at is null
  order by i.created_at desc limit 1;

  if inv.organization_id is not null then
    -- Usuario invitado: perfil pendiente en la empresa existente.
    insert into public.profiles(id, organization_id, first_name, last_name, job_title, role, is_pending)
    values (
      new.id,
      inv.organization_id,
      coalesce(nullif(btrim(coalesce(inv.first_name, '')), ''), split_part(new.email, '@', 1)),
      coalesce(nullif(btrim(coalesce(inv.last_name,  '')), ''), '-'),
      '-',
      inv.role,
      true
    );
    update public.member_invitations set accepted_at = now() where id = inv.id;
  else
    -- Registro normal: nueva empresa.
    insert into public.organizations(name, nit, created_by)
    values (
      btrim(details->>'organization_name'),
      regexp_replace(details->>'organization_nit', '[.[:space:]]', '', 'g'),
      new.id
    ) returning id into company_id;
    insert into public.profiles(id, organization_id, first_name, last_name, job_title, role)
    values (new.id, company_id, btrim(details->>'first_name'), btrim(details->>'last_name'),
      btrim(details->>'job_title'), 'superadmin');
  end if;

  return new;
end;
$$;

commit;
