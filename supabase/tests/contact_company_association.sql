begin;
select set_config('qa.as_a', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.as_a')::uuid, current_setting('qa.as_a') || '@example.invalid', '{"first_name":"Asoc","last_name":"A","job_title":"Ventas","organization_name":"QA Asociaciones","organization_nit":"999990000000601"}');
select set_config('qa.as_org', (select organization_id::text from public.profiles where id = current_setting('qa.as_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.as_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.as_org')::uuid, 'Nestor', 'Uno', 'nestor@qa-oblicua.co', '3001234567', current_setting('qa.as_a')::uuid),
  (current_setting('qa.as_org')::uuid, 'Ana', 'Dos', 'Ana@QA-Oblicua.co', '3001234567', current_setting('qa.as_a')::uuid),
  (current_setting('qa.as_org')::uuid, 'Libre', 'Tres', 'libre@gmail.com', '3001234567', current_setting('qa.as_a')::uuid);
do $$
begin
  if (select count(*) from public.companies where domain = 'qa-oblicua.co') <> 1 then raise exception 'No se creó una sola empresa por dominio'; end if;
  if (select name from public.companies where domain = 'qa-oblicua.co') <> 'Qa-oblicua.co' then raise exception 'Nombre de empresa inesperado'; end if;
  if (select owner_id from public.companies where domain = 'qa-oblicua.co') <> current_setting('qa.as_a')::uuid then raise exception 'Propietario inesperado'; end if;
  if (select count(*) from public.contact_companies cc join public.companies co on co.id = cc.company_id where co.domain = 'qa-oblicua.co') <> 2 then
    raise exception 'No se asociaron los dos contactos';
  end if;
  if exists (select 1 from public.companies where domain like '%gmail%') then raise exception 'Se creó empresa para correo gratuito'; end if;
  if exists (select 1 from public.contact_companies cc join public.contacts c on c.id = cc.contact_id where c.email = 'libre@gmail.com') then
    raise exception 'Se asoció un correo gratuito';
  end if;
end;
$$;
reset role;
select 'PASS: empresa automática por dominio, asociación y correos gratuitos' as result;
rollback;
