begin;
-- Todo se revierte. No se envían correos ni se conservan usuarios de prueba.
select set_config('qa.user_a', gen_random_uuid()::text, true);
select set_config('qa.user_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data)
values
(current_setting('qa.user_a')::uuid, current_setting('qa.user_a') || '@example.invalid',
 '{"first_name":"Prueba","last_name":"Uno","job_title":"Dirección","organization_name":"QA A","organization_nit":"999990000000001","role":"sales"}'),
(current_setting('qa.user_b')::uuid, current_setting('qa.user_b') || '@example.invalid',
 '{"first_name":"Prueba","last_name":"Dos","job_title":"Dirección","organization_name":"QA B","organization_nit":"999990000000002","organization_id":"00000000-0000-0000-0000-000000000000"}');
do $$
begin
  if (select count(*) from public.profiles where id in (current_setting('qa.user_a')::uuid, current_setting('qa.user_b')::uuid) and role = 'superadmin') <> 2 then
    raise exception 'El primer usuario debe ser superadmin sin confiar en metadata';
  end if;
  if (select count(distinct organization_id) from public.profiles where id in (current_setting('qa.user_a')::uuid, current_setting('qa.user_b')::uuid)) <> 2 then
    raise exception 'Cada registro debe crear una empresa independiente';
  end if;
  begin
    insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), 'duplicate@example.invalid',
      '{"first_name":"A","last_name":"B","job_title":"C","organization_name":"Duplicada","organization_nit":"999990000000001"}');
    raise exception 'Se permitió un NIT duplicado';
  exception when unique_violation then null;
  end;
  begin
    insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), 'duplicate-dv@example.invalid',
      '{"first_name":"A","last_name":"B","job_title":"C","organization_name":"Duplicada DV","organization_nit":"999990000000001-7"}');
    raise exception 'Se permitió duplicar una empresa agregando el DV al NIT';
  exception when unique_violation then null;
  end;
  begin
    insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), 'incomplete@example.invalid', '{}');
    raise exception 'Se permitió un usuario sin empresa';
  exception when not_null_violation then null;
  end;
end;
$$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.user_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.profiles) <> 1 or (select count(*) from public.organizations) <> 1 then
    raise exception 'RLS no aísla las empresas';
  end if;
  if exists (select 1 from public.profiles where id = current_setting('qa.user_b')::uuid) then
    raise exception 'Se permitió leer otro usuario';
  end if;
  begin
    update public.profiles set role = 'sales' where id = current_setting('qa.user_a')::uuid;
    raise exception 'Se permitió cambiar roles desde el cliente';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set organization_id = gen_random_uuid() where id = current_setting('qa.user_a')::uuid;
    raise exception 'Se permitió cambiar de empresa desde el cliente';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.profiles where id = current_setting('qa.user_a')::uuid;
    raise exception 'Se permitió hard delete de perfiles';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.organizations;
    raise exception 'Se permitió hard delete de empresas';
  exception when insufficient_privilege then null;
  end;
  update public.profiles set job_title = 'Dirección actualizada' where id = current_setting('qa.user_a')::uuid;
  if not found then raise exception 'No se pudo editar el perfil propio'; end if;
end;
$$;
reset role;
update public.profiles set deleted_at = now(), deleted_by = id where id = current_setting('qa.user_a')::uuid;
set local role authenticated;
do $$
begin
  if exists (select 1 from public.profiles) or exists (select 1 from public.organizations) then
    raise exception 'Una cuenta archivada conserva acceso';
  end if;
end;
$$;
reset role;
update public.profiles set deleted_at = null, deleted_by = null where id = current_setting('qa.user_a')::uuid;
set local role authenticated;
do $$
begin
  if (select count(*) from public.organizations) <> 1 then raise exception 'No se pudo restaurar el acceso'; end if;
end;
$$;
reset role;
select 'PASS: registro atómico, superadmin, aislamiento, permisos y soft delete' as result;
rollback;
