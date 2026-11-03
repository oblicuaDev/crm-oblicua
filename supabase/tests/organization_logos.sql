begin;
set local lock_timeout = '5s';
select set_config('qa.g_a', gen_random_uuid()::text, true);
select set_config('qa.g_s', gen_random_uuid()::text, true);
select set_config('qa.g_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.g_a')::uuid, current_setting('qa.g_a') || '@example.invalid', '{"first_name":"Logo","last_name":"A","job_title":"Gerencia","organization_name":"QA Logo A","organization_nit":"999990000002101"}'),
  (current_setting('qa.g_s')::uuid, current_setting('qa.g_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Logo S","organization_nit":"999990000002102"}'),
  (current_setting('qa.g_b')::uuid, current_setting('qa.g_b') || '@example.invalid', '{"first_name":"Logo","last_name":"B","job_title":"Gerencia","organization_name":"QA Logo B","organization_nit":"999990000002103"}');
select set_config('qa.g_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.g_a')::uuid), true);
select set_config('qa.g_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.g_b')::uuid), true);
-- S pasa a ser administrador de la cuenta A (no superadministrador).
update public.profiles set organization_id = current_setting('qa.g_org_a')::uuid, role = 'admin' where id = current_setting('qa.g_s')::uuid;

-- El superadministrador y un administrador de A suben el logo en la carpeta de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into storage.objects(bucket_id, name) values ('organization-logos', current_setting('qa.g_org_a') || '/qa-superadmin.png');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_s'), 'role', 'authenticated')::text, true);
insert into storage.objects(bucket_id, name) values ('organization-logos', current_setting('qa.g_org_a') || '/qa-admin.png');
do $$
begin
  if (select count(*) from storage.objects where bucket_id = 'organization-logos' and name like current_setting('qa.g_org_a') || '/qa-%') <> 2 then
    raise exception 'La cuenta A no ve sus logos';
  end if;
  -- Nadie sube en la carpeta de otra cuenta.
  begin
    insert into storage.objects(bucket_id, name) values ('organization-logos', current_setting('qa.g_org_b') || '/intruso.png');
    raise exception 'A subió un logo en la carpeta de B';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Un asesor de A no sube logos.
reset role;
update public.profiles set role = 'sales' where id = current_setting('qa.g_s')::uuid;
set local role authenticated;
do $$
begin
  insert into storage.objects(bucket_id, name) values ('organization-logos', current_setting('qa.g_org_a') || '/qa-sales.png');
  raise exception 'Un asesor subió un logo';
exception when insufficient_privilege then null;
end;
$$;

-- Otra cuenta no ve los logos de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'organization-logos' and name like current_setting('qa.g_org_a') || '/%') then
    raise exception 'B ve los logos de A';
  end if;
end;
$$;
select 'PASS: logos de la empresa: suben superadministrador y administradores en la carpeta de su cuenta, el asesor no, y otra cuenta no los ve' as result;
rollback;
