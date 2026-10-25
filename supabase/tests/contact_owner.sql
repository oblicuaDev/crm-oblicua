begin;
select set_config('qa.owner_user_a', gen_random_uuid()::text, true);
select set_config('qa.owner_user_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.owner_user_a')::uuid, current_setting('qa.owner_user_a') || '@example.invalid', '{"first_name":"Prueba","last_name":"Dueño A","job_title":"Ventas","organization_name":"QA Propietario A","organization_nit":"999990000000201"}'),
  (current_setting('qa.owner_user_b')::uuid, current_setting('qa.owner_user_b') || '@example.invalid', '{"first_name":"Prueba","last_name":"Dueño B","job_title":"Ventas","organization_name":"QA Propietario B","organization_nit":"999990000000202"}');
select set_config('qa.owner_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.owner_user_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.owner_user_a'), 'role', 'authenticated')::text, true);
set local role authenticated;

-- Sin owner_id explícito, el propietario es quien crea.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.owner_org_a')::uuid, 'Olga', 'Dueña', 'olga@example.invalid', '3001234567', current_setting('qa.owner_user_a')::uuid);
do $$
begin
  if (select owner_id from public.contacts where email = 'olga@example.invalid') <> current_setting('qa.owner_user_a')::uuid then
    raise exception 'El propietario no quedó como el creador';
  end if;
  -- No se puede crear a nombre de otro usuario.
  begin
    insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by, owner_id)
    values (current_setting('qa.owner_org_a')::uuid, 'X', 'Y', 'x@example.invalid', '3001234567', current_setting('qa.owner_user_a')::uuid, current_setting('qa.owner_user_b')::uuid);
    raise exception 'Se permitió crear con otro propietario';
  exception when insufficient_privilege or raise_exception then
    if sqlerrm = 'Se permitió crear con otro propietario' then raise; end if;
  end;
  -- No se puede asignar un usuario de otra empresa.
  begin
    update public.contacts set owner_id = current_setting('qa.owner_user_b')::uuid where email = 'olga@example.invalid';
    raise exception 'Se permitió un propietario de otra empresa';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se permitió un propietario de otra empresa' then raise; end if;
  end;
  -- Solo se ven perfiles de la propia empresa.
  if exists (select 1 from public.profiles where id = current_setting('qa.owner_user_b')::uuid) then
    raise exception 'Se leyó un perfil de otra empresa';
  end if;
end;
$$;
reset role;
select 'PASS: propietario por defecto, misma empresa y lectura de perfiles' as result;
rollback;
