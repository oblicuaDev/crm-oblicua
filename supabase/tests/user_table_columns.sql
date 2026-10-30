begin;
select set_config('qa.tc_a', gen_random_uuid()::text, true);
select set_config('qa.tc_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.tc_a')::uuid, current_setting('qa.tc_a') || '@example.invalid', '{"first_name":"Vista","last_name":"A","job_title":"Ventas","organization_name":"QA Columnas A","organization_nit":"999990000001101"}'),
  (current_setting('qa.tc_b')::uuid, current_setting('qa.tc_b') || '@example.invalid', '{"first_name":"Vista","last_name":"B","job_title":"Ventas","organization_name":"QA Columnas B","organization_nit":"999990000001102"}');
select set_config('qa.tc_org', (select organization_id::text from public.profiles where id = current_setting('qa.tc_a')::uuid), true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.tc_a'), 'role', 'authenticated')::text, true);
insert into public.user_table_columns(user_id, organization_id, object_type, field_ids)
values (current_setting('qa.tc_a')::uuid, current_setting('qa.tc_org')::uuid, 'contact', array[gen_random_uuid()]);
insert into public.user_table_columns(user_id, organization_id, object_type, field_ids)
values (current_setting('qa.tc_a')::uuid, current_setting('qa.tc_org')::uuid, 'contact', '{}')
on conflict (user_id, object_type) do update set field_ids = excluded.field_ids;
update public.user_table_columns set column_order = array['owner', 'email'] where object_type = 'contact';
do $$
begin
  if (select column_order[1] from public.user_table_columns where object_type = 'contact') <> 'owner' then raise exception 'No se guardó el orden'; end if;
  if (select cardinality(field_ids) from public.user_table_columns where object_type = 'contact') <> 0 then raise exception 'No se actualizaron las columnas'; end if;
  begin
    insert into public.user_table_columns(user_id, organization_id, object_type) values (current_setting('qa.tc_a')::uuid, current_setting('qa.tc_org')::uuid, 'otra');
    raise exception 'Se aceptó un objeto inválido';
  exception when check_violation then null;
  end;
  begin
    insert into public.user_table_columns(user_id, organization_id, object_type) values (current_setting('qa.tc_b')::uuid, current_setting('qa.tc_org')::uuid, 'deal');
    raise exception 'Se escribió la configuración de otro usuario';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.tc_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.user_table_columns) then raise exception 'Se leyó la configuración de otro usuario'; end if;
end $$;
reset role;
select 'PASS: columnas por tipo de registro y por usuario, aisladas' as result;
rollback;
