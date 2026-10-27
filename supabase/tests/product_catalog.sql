begin;
select set_config('qa.p_a', gen_random_uuid()::text, true);
select set_config('qa.p_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.p_a')::uuid, current_setting('qa.p_a') || '@example.invalid', '{"first_name":"Productos","last_name":"A","job_title":"Ventas","organization_name":"QA Productos A","organization_nit":"999990000001701"}'),
  (current_setting('qa.p_b')::uuid, current_setting('qa.p_b') || '@example.invalid', '{"first_name":"Productos","last_name":"B","job_title":"Ventas","organization_name":"QA Productos B","organization_nit":"999990000001702"}');
select set_config('qa.p_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.p_a')::uuid), true);
select set_config('qa.p_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.p_b')::uuid), true);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- El superadministrador administra el catálogo.
insert into public.products(organization_id, name, code, unit, unit_price, tax_rate, created_by) values
  (current_setting('qa.p_org_a')::uuid, 'Asesoría visa de turismo', 'VT-01', 'servicio', 450000, 19, current_setting('qa.p_a')::uuid),
  (current_setting('qa.p_org_a')::uuid, 'Traducción oficial', null, 'página', 60000, 0, current_setting('qa.p_a')::uuid);
do $$
begin
  if (select count(*) from public.products) <> 2 then raise exception 'No quedaron los productos'; end if;
  -- Nombre y código únicos por cuenta (sin distinguir mayúsculas).
  begin
    insert into public.products(organization_id, name, created_by)
    values (current_setting('qa.p_org_a')::uuid, ' asesoría VISA de turismo ', current_setting('qa.p_a')::uuid);
    raise exception 'Se duplicó el nombre de un producto';
  exception when unique_violation then null;
  end;
  begin
    insert into public.products(organization_id, name, code, created_by)
    values (current_setting('qa.p_org_a')::uuid, 'Otro', 'vt-01', current_setting('qa.p_a')::uuid);
    raise exception 'Se duplicó el código de un producto';
  exception when unique_violation then null;
  end;
  begin
    insert into public.products(organization_id, name, unit_price, created_by)
    values (current_setting('qa.p_org_a')::uuid, 'Negativo', -1, current_setting('qa.p_a')::uuid);
    raise exception 'Se aceptó un precio negativo';
  exception when check_violation then null;
  end;
  update public.products set unit_price = 480000, is_active = false where code = 'VT-01';
  if (select unit_price from public.products where code = 'VT-01') <> 480000 then raise exception 'No se editó el producto'; end if;
  begin
    delete from public.products;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Otra cuenta no ve ni toca el catálogo de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.products) then raise exception 'B ve productos de A'; end if;
  update public.products set name = 'Hackeado';
  begin
    insert into public.products(organization_id, name, created_by)
    values (current_setting('qa.p_org_a')::uuid, 'Intruso', current_setting('qa.p_b')::uuid);
    raise exception 'B creó un producto en A';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Un usuario de ventas consulta, pero no administra.
reset role;
update public.profiles set role = 'sales' where id = current_setting('qa.p_a')::uuid;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.products where name <> 'Hackeado') <> 2 then raise exception 'Ventas no ve el catálogo'; end if;
  begin
    insert into public.products(organization_id, name, created_by)
    values (current_setting('qa.p_org_a')::uuid, 'Demo', current_setting('qa.p_a')::uuid);
    raise exception 'Ventas creó un producto';
  exception when insufficient_privilege then null;
  end;
  update public.products set unit_price = 1;
  if exists (select 1 from public.products where unit_price = 1) then raise exception 'Ventas editó un producto'; end if;
end;
$$;

-- Un administrador (admin) también administra; archivar lo oculta a los demás.
reset role;
update public.profiles set role = 'admin' where id = current_setting('qa.p_a')::uuid;
set local role authenticated;
do $$
begin
  update public.products set deleted_at = now(), deleted_by = current_setting('qa.p_a')::uuid where name = 'Traducción oficial';
  if not found then raise exception 'El administrador no archivó el producto'; end if;
  -- Un nombre archivado se puede volver a usar.
  insert into public.products(organization_id, name, created_by)
  values (current_setting('qa.p_org_a')::uuid, 'Traducción oficial', current_setting('qa.p_a')::uuid);
end;
$$;
reset role;
update public.profiles set role = 'sales' where id = current_setting('qa.p_a')::uuid;
set local role authenticated;
do $$
begin
  if (select count(*) from public.products) <> 2 then raise exception 'Ventas ve productos archivados'; end if;
end;
$$;
reset role;
select 'PASS: catálogo de productos, unicidad, permisos de administración y aislamiento por organization_id' as result;
rollback;
