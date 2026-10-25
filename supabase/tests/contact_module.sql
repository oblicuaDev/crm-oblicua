begin;
select set_config('qa.contact_user_a', gen_random_uuid()::text, true);
select set_config('qa.contact_user_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.contact_user_a')::uuid, current_setting('qa.contact_user_a') || '@example.invalid', '{"first_name":"Prueba","last_name":"Contacto A","job_title":"Dirección","organization_name":"QA Contactos A","organization_nit":"999990000000101"}'),
  (current_setting('qa.contact_user_b')::uuid, current_setting('qa.contact_user_b') || '@example.invalid', '{"first_name":"Prueba","last_name":"Contacto B","job_title":"Dirección","organization_name":"QA Contactos B","organization_nit":"999990000000102"}');
select set_config('qa.contact_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.contact_user_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.contact_user_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.contact_org_a')::uuid, 'Ada', 'Prueba', 'ada@example.invalid', '3001234567', current_setting('qa.contact_user_a')::uuid);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by)
values (current_setting('qa.contact_org_a')::uuid, 'contact', 'canal', 'Canal', 'select', array['Web', 'Referido'], current_setting('qa.contact_user_a')::uuid);
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.contact_org_a')::uuid, c.id, f.id, 'Web', current_setting('qa.contact_user_a')::uuid
from public.contacts c cross join public.custom_fields f where c.email = 'ada@example.invalid' and f.field_key = 'canal';
do $$
begin
  if (select count(*) from public.contacts where email = 'ada@example.invalid') <> 1 then raise exception 'No se pudo crear el contacto'; end if;
  if (select count(*) from public.contact_custom_values where value = 'Web') <> 1 then raise exception 'No se pudo guardar el campo personalizado'; end if;
  begin
    update public.contacts set organization_id = gen_random_uuid() where email = 'ada@example.invalid';
    raise exception 'Se permitió mover un contacto de empresa';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.contacts where email = 'ada@example.invalid';
    raise exception 'Se permitió hard delete de contactos';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.contact_custom_values set value = 'No permitido' where value = 'Web';
    raise exception 'Se permitió una opción ajena a la lista';
  exception when raise_exception then
    if sqlerrm = 'Se permitió una opción ajena a la lista' then raise; end if;
  end;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.contact_user_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.contacts where email = 'ada@example.invalid') then raise exception 'RLS filtró mal contactos'; end if;
  if exists (select 1 from public.custom_fields where field_key = 'canal') then raise exception 'RLS filtró mal campos'; end if;
  if exists (select 1 from public.contact_custom_values where value = 'Web') then raise exception 'RLS filtró mal valores'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.contact_user_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.custom_fields set deleted_at = now(), deleted_by = current_setting('qa.contact_user_a')::uuid where field_key = 'canal';
do $$
begin
  if exists (select 1 from public.custom_fields where field_key = 'canal' and deleted_at is null) then raise exception 'El campo archivado sigue activo'; end if;
  if not exists (select 1 from public.custom_fields where field_key = 'canal' and deleted_at is not null) then raise exception 'El superadmin no puede auditar el campo archivado'; end if;
end;
$$;
reset role;
select 'PASS: contactos, campos, valores, aislamiento y soft delete' as result;
rollback;
