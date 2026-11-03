begin;
select set_config('qa.vf_a', gen_random_uuid()::text, true);
select set_config('qa.vf_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.vf_a')::uuid, current_setting('qa.vf_a') || '@example.invalid', '{"first_name":"Vista","last_name":"A","job_title":"Ventas","organization_name":"QA Vistas A","organization_nit":"999990000000901"}'),
  (current_setting('qa.vf_b')::uuid, current_setting('qa.vf_b') || '@example.invalid', '{"first_name":"Vista","last_name":"B","job_title":"Ventas","organization_name":"QA Vistas B","organization_nit":"999990000000902"}');
select set_config('qa.vf_org', (select organization_id::text from public.profiles where id = current_setting('qa.vf_a')::uuid), true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.vf_a'), 'role', 'authenticated')::text, true);
insert into public.user_view_filters(user_id, organization_id, view_key, field_ids)
values (current_setting('qa.vf_a')::uuid, current_setting('qa.vf_org')::uuid, 'contact:all', array[gen_random_uuid()]);
insert into public.user_view_filters(user_id, organization_id, view_key, field_ids)
values (current_setting('qa.vf_a')::uuid, current_setting('qa.vf_org')::uuid, 'contact:all', '{}')
on conflict (user_id, view_key) do update set field_ids = excluded.field_ids;
do $$
begin
  if (select cardinality(field_ids) from public.user_view_filters where view_key = 'contact:all') <> 0 then raise exception 'No se actualizó la vista'; end if;
  begin
    insert into public.user_view_filters(user_id, organization_id, view_key) values (current_setting('qa.vf_a')::uuid, current_setting('qa.vf_org')::uuid, 'otra');
    raise exception 'Se aceptó una vista inválida';
  exception when check_violation then null;
  end;
  begin
    insert into public.user_view_filters(user_id, organization_id, view_key) values (current_setting('qa.vf_b')::uuid, current_setting('qa.vf_org')::uuid, 'deal:all');
    raise exception 'Se escribió la configuración de otro usuario';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.vf_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.user_view_filters) then raise exception 'Se leyó la configuración de otro usuario'; end if;
end $$;
reset role;
select 'PASS: filtros por vista y por usuario, aislados' as result;
rollback;
