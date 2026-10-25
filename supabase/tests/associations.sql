begin;
select set_config('qa.as2_a', gen_random_uuid()::text, true);
select set_config('qa.as2_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.as2_a')::uuid, current_setting('qa.as2_a') || '@example.invalid', '{"first_name":"Asoc","last_name":"A","job_title":"Ventas","organization_name":"QA Asociaciones 2 A","organization_nit":"999990000000901"}'),
  (current_setting('qa.as2_b')::uuid, current_setting('qa.as2_b') || '@example.invalid', '{"first_name":"Asoc","last_name":"B","job_title":"Ventas","organization_name":"QA Asociaciones 2 B","organization_nit":"999990000000902"}');
select set_config('qa.as2_org', (select organization_id::text from public.profiles where id = current_setting('qa.as2_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.as2_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.as2_org')::uuid, 'Uno', 'A', 'uno@example.invalid', '3001234567', current_setting('qa.as2_a')::uuid),
  (current_setting('qa.as2_org')::uuid, 'Dos', 'B', 'dos@example.invalid', '3001234567', current_setting('qa.as2_a')::uuid);
do $$
declare first_id uuid; second_id uuid;
begin
  select least(a.id, b.id), greatest(a.id, b.id) into first_id, second_id
  from public.contacts a, public.contacts b where a.email = 'uno@example.invalid' and b.email = 'dos@example.invalid';
  insert into public.contact_contacts(organization_id, contact_a_id, contact_b_id, created_by)
  values (current_setting('qa.as2_org')::uuid, first_id, second_id, current_setting('qa.as2_a')::uuid);
  -- Orden invertido: lo rechaza el check (un solo registro por par).
  begin
    insert into public.contact_contacts(organization_id, contact_a_id, contact_b_id, created_by)
    values (current_setting('qa.as2_org')::uuid, second_id, first_id, current_setting('qa.as2_a')::uuid);
    raise exception 'Se aceptó el par invertido';
  exception when check_violation then null;
  end;
  -- Duplicado activo: no permitido.
  begin
    insert into public.contact_contacts(organization_id, contact_a_id, contact_b_id, created_by)
    values (current_setting('qa.as2_org')::uuid, first_id, second_id, current_setting('qa.as2_a')::uuid);
    raise exception 'Se aceptó un duplicado';
  exception when unique_violation then null;
  end;
  -- Quitar (borrado lógico) y volver a asociar.
  update public.contact_contacts set deleted_at = now(), deleted_by = current_setting('qa.as2_a')::uuid where contact_a_id = first_id;
  insert into public.contact_contacts(organization_id, contact_a_id, contact_b_id, created_by)
  values (current_setting('qa.as2_org')::uuid, first_id, second_id, current_setting('qa.as2_a')::uuid);
  if (select count(*) from public.contact_contacts where contact_a_id = first_id and deleted_at is null) <> 1 then raise exception 'No se reasoció'; end if;
  begin
    delete from public.contact_contacts;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.as2_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.contact_contacts) then raise exception 'Se leyó una asociación ajena'; end if;
  -- No puede asociar contactos de otra cuenta.
  begin
    insert into public.contact_contacts(organization_id, contact_a_id, contact_b_id, created_by)
    select current_setting('qa.as2_org')::uuid, least(a.id, b.id), greatest(a.id, b.id), current_setting('qa.as2_b')::uuid
    from public.contacts a, public.contacts b limit 1;
    if found then raise exception 'Se asoció en otra cuenta'; end if;
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select 'PASS: asociaciones simétricas, únicas, reversibles y aisladas' as result;
rollback;
