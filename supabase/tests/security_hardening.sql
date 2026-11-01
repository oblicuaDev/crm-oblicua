begin;
-- Auditoría de seguridad 2026-10-31: gestión de equipo, auditoría y registro de
-- correos. Todo se revierte.
select set_config('qa.owner', gen_random_uuid()::text, true);
select set_config('qa.admin', gen_random_uuid()::text, true);
select set_config('qa.sales', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.owner')::uuid, current_setting('qa.owner') || '@example.invalid', '{"first_name":"Dueña","last_name":"QA","job_title":"Gerencia","organization_name":"QA Seguridad","organization_nit":"999990000000901"}');
select set_config('qa.org', (select organization_id::text from public.profiles where id = current_setting('qa.owner')::uuid), true);
-- Admin y ventas llegan por invitación, como en producción.
insert into public.member_invitations(organization_id, email, role, invited_by) values
  (current_setting('qa.org')::uuid, current_setting('qa.admin') || '@example.invalid', 'admin', current_setting('qa.owner')::uuid),
  (current_setting('qa.org')::uuid, current_setting('qa.sales') || '@example.invalid', 'sales', current_setting('qa.owner')::uuid);
insert into auth.users(id, email) values
  (current_setting('qa.admin')::uuid, current_setting('qa.admin') || '@example.invalid'),
  (current_setting('qa.sales')::uuid, current_setting('qa.sales') || '@example.invalid');
do $$
begin
  if (select count(*) from public.profiles where organization_id = current_setting('qa.org')::uuid) <> 3 then
    raise exception 'Las invitaciones deben unir a los dos miembros a la empresa';
  end if;
end $$;

set local role authenticated;

-- Un admin no se asciende ni cambia roles, no desactiva miembros y no escribe auditoría.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.admin'), 'role', 'authenticated')::text, true);
do $$
begin
  begin
    perform public.update_member_role(current_setting('qa.admin')::uuid, 'superadmin');
    raise exception 'Un admin no debe poder ascenderse a superadmin';
  exception when raise_exception then
    if sqlerrm like 'Un admin%' then raise; end if;
  end;
  begin
    perform public.update_member_role(current_setting('qa.sales')::uuid, 'admin');
    raise exception 'Un admin no debe cambiar roles';
  exception when raise_exception then
    if sqlerrm like 'Un admin%' then raise; end if;
  end;
  begin
    perform public.deactivate_member(current_setting('qa.sales')::uuid);
    raise exception 'Un admin no debe desactivar miembros';
  exception when raise_exception then
    if sqlerrm like 'Un admin%' then raise; end if;
  end;
  begin
    perform public.log_audit_event('fake', 'user');
    raise exception 'Un usuario no debe escribir auditoría directamente';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.invite_member(current_setting('qa.sales') || '@example.invalid', 'sales');
    raise exception 'No se debe invitar a un miembro activo';
  exception when raise_exception then
    if sqlerrm not like 'Este correo ya pertenece%' then raise; end if;
  end;
  if (select role from public.profiles where id = current_setting('qa.admin')::uuid) <> 'admin' then
    raise exception 'El rol del admin no debe cambiar';
  end if;
end $$;

-- El superadmin solo asigna roles válidos, nunca a sí mismo, y queda en auditoría.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.owner'), 'role', 'authenticated')::text, true);
do $$
begin
  begin
    perform public.update_member_role(current_setting('qa.sales')::uuid, 'superadmin');
    raise exception 'superadmin no es un rol asignable';
  exception when raise_exception then
    if sqlerrm <> 'Rol inválido' then raise; end if;
  end;
  begin
    perform public.update_member_role(current_setting('qa.owner')::uuid, 'admin');
    raise exception 'El superadmin no debe cambiar su propio rol';
  exception when raise_exception then
    if sqlerrm not like 'Miembro no encontrado%' then raise; end if;
  end;
  perform public.update_member_role(current_setting('qa.sales')::uuid, 'manager');
  if (select role from public.profiles where id = current_setting('qa.sales')::uuid) <> 'manager' then
    raise exception 'El superadmin debe poder cambiar roles';
  end if;
  if not exists (select 1 from public.audit_logs where org_id = current_setting('qa.org')::uuid and action = 'role_changed'
      and entity_id = current_setting('qa.sales') and details->>'new_role' = 'manager') then
    raise exception 'El cambio de rol debe quedar en auditoría';
  end if;
end $$;

-- El registro de correos no acepta fechas ni borrados elegidos por el cliente.
do $$
begin
  begin
    insert into public.email_messages(organization_id, created_by, recipients, subject, created_at)
    values (current_setting('qa.org')::uuid, current_setting('qa.owner')::uuid, array['a@example.invalid'], 'QA', '2000-01-01');
    raise exception 'created_at no debe poder elegirse';
  exception when insufficient_privilege then null;
  end;
  insert into public.email_messages(organization_id, created_by, recipients, subject)
  values (current_setting('qa.org')::uuid, current_setting('qa.owner')::uuid, array['a@example.invalid'], 'QA');
end $$;

reset role;
rollback;
