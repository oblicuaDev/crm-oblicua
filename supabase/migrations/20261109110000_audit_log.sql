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
set search_path = public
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

grant execute on function public.log_audit_event(text, text, text, text, jsonb) to authenticated;

-- Función de trigger para contactos, empresas y negocios
create or replace function public.audit_entity_changes()
returns trigger
language plpgsql
security definer
set search_path = public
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

-- Actualizar las funciones de gestión de equipo para que también registren auditoría
-- invite_member
create or replace function public.invite_member(
  p_email      text,
  p_role       text,
  p_first_name text default null,
  p_last_name  text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id   uuid;
  v_inv_id   uuid;
  v_caller   text;
begin
  select p.organization_id, p.first_name || ' ' || p.last_name
  into   v_org_id, v_caller
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role in ('superadmin', 'admin')
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Sin permisos para invitar miembros'; end if;

  insert into public.member_invitations(organization_id, email, role, first_name, last_name, invited_by)
  values (v_org_id, lower(btrim(p_email)), p_role, p_first_name, p_last_name, auth.uid())
  returning id into v_inv_id;

  perform public.log_audit_event('invited', 'user', v_inv_id::text, coalesce(p_first_name || ' ' || p_last_name, p_email),
    jsonb_build_object('email', p_email, 'role', p_role));

  return v_inv_id;
end;
$$;

-- update_member_role
create or replace function public.update_member_role(p_member_id uuid, p_new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id     uuid;
  v_member_name text;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role in ('superadmin', 'admin')
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Sin permisos para cambiar roles'; end if;

  select p.first_name || ' ' || p.last_name into v_member_name
  from   public.profiles p where p.id = p_member_id and p.organization_id = v_org_id;

  update public.profiles
  set    role = p_new_role
  where  id   = p_member_id
    and  organization_id = v_org_id
    and  role <> 'superadmin';

  perform public.log_audit_event('role_changed', 'user', p_member_id::text, v_member_name,
    jsonb_build_object('new_role', p_new_role));
end;
$$;

-- deactivate_member
create or replace function public.deactivate_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id      uuid;
  v_member_name text;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role in ('superadmin', 'admin')
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Sin permisos'; end if;

  select p.first_name || ' ' || p.last_name into v_member_name
  from   public.profiles p where p.id = p_member_id and p.organization_id = v_org_id;

  update public.profiles
  set    deleted_at = now(),
         deleted_by = auth.uid()
  where  id              = p_member_id
    and  organization_id = v_org_id
    and  id             <> auth.uid()
    and  role           <> 'superadmin';

  perform public.log_audit_event('deactivated', 'user', p_member_id::text, v_member_name);
end;
$$;

-- reactivate_member
create or replace function public.reactivate_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id      uuid;
  v_member_name text;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role = 'superadmin'
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo el superadmin puede reactivar miembros'; end if;

  select p.first_name || ' ' || p.last_name into v_member_name
  from   public.profiles p where p.id = p_member_id and p.organization_id = v_org_id;

  update public.profiles
  set    deleted_at = null,
         deleted_by = null
  where  id              = p_member_id
    and  organization_id = v_org_id;

  perform public.log_audit_event('reactivated', 'user', p_member_id::text, v_member_name);
end;
$$;

-- save_role_permissions con auditoría
create or replace function public.save_role_permissions(p_permissions jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_perm   jsonb;
begin
  select p.organization_id
  into   v_org_id
  from   public.profiles p
  where  p.id = auth.uid()
    and  p.role = 'superadmin'
    and  p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo el superadmin puede modificar permisos'; end if;

  for v_perm in select * from jsonb_array_elements(p_permissions)
  loop
    update public.role_permissions
    set
      contact_permission = (v_perm->>'contact')::public.permission_level,
      company_permission = (v_perm->>'company')::public.permission_level,
      deal_permission    = (v_perm->>'deal')::public.permission_level,
      can_manage_team    = (v_perm->>'canManageTeam')::boolean,
      can_export         = (v_perm->>'canExport')::boolean
    where organization_id = v_org_id
      and role            = (v_perm->>'role');
  end loop;

  perform public.log_audit_event('permissions_changed', 'permissions', v_org_id::text, 'Matriz de permisos',
    p_permissions);
end;
$$;

commit;
