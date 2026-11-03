begin;
select set_config('qa.g_a', gen_random_uuid()::text, true);
select set_config('qa.g_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.g_a')::uuid, current_setting('qa.g_a') || '@example.invalid', '{"first_name":"Grupo","last_name":"A","job_title":"Dirección","organization_name":"QA Grupos A","organization_nit":"999990000001201"}'),
  (current_setting('qa.g_b')::uuid, current_setting('qa.g_b') || '@example.invalid', '{"first_name":"Grupo","last_name":"B","job_title":"Dirección","organization_name":"QA Grupos B","organization_nit":"999990000001202"}');
select set_config('qa.g_org', (select organization_id::text from public.profiles where id = current_setting('qa.g_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare org uuid := current_setting('qa.g_org')::uuid; me uuid := current_setting('qa.g_a')::uuid; g uuid; otro uuid; f uuid;
begin
  insert into public.custom_field_groups(organization_id, object_type, name, created_by) values (org, 'contact', 'Datos', me) returning id into g;
  insert into public.custom_field_groups(organization_id, object_type, name, created_by) values (org, 'deal', 'Datos', me) returning id into otro;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by, group_id) values (org, 'contact', 'cedula', 'Cédula', 'digits', me, g) returning id into f;
  begin
    insert into public.custom_field_groups(organization_id, object_type, name, created_by) values (org, 'contact', 'datos', me);
    raise exception 'Se repitió el nombre del grupo';
  exception when unique_violation then null;
  end;
  begin
    insert into public.custom_field_groups(organization_id, object_type, name, created_by) values (org, 'contact', 'Información Clave', me);
    raise exception 'Se usó el nombre reservado';
  exception when check_violation then null;
  end;
  begin
    update public.custom_fields set group_id = otro where id = f;
    raise exception 'Un campo quedó en un grupo de otro objeto';
  exception when foreign_key_violation then null;
  end;
  update public.custom_field_groups set deleted_at = now(), deleted_by = me where id = g;
  if (select group_id from public.custom_fields where id = f) is not null then raise exception 'El campo no volvió a Información clave'; end if;
  perform set_config('qa.g_otro', otro::text, true);
end $$;
reset role;
update public.profiles set role = 'sales', organization_id = current_setting('qa.g_org')::uuid where id = current_setting('qa.g_b')::uuid;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if not exists (select 1 from public.custom_field_groups where id = current_setting('qa.g_otro')::uuid) then raise exception 'Un miembro no lee los grupos'; end if;
  update public.custom_field_groups set name = 'X' where id = current_setting('qa.g_otro')::uuid;
  if found then raise exception 'Un miembro cambió un grupo'; end if;
  begin
    insert into public.custom_field_groups(organization_id, object_type, name, created_by) values (current_setting('qa.g_org')::uuid, 'company', 'Y', current_setting('qa.g_b')::uuid);
    raise exception 'Un miembro creó un grupo';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select 'PASS: grupos de campos por cuenta y objeto, reservado, archivado y permisos' as result;
rollback;
