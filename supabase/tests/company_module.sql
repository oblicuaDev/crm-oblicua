begin;
select set_config('qa.co_a', gen_random_uuid()::text, true);
select set_config('qa.co_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.co_a')::uuid, current_setting('qa.co_a') || '@example.invalid', '{"first_name":"Empresa","last_name":"A","job_title":"Ventas","organization_name":"QA Empresas A","organization_nit":"999990000000501"}'),
  (current_setting('qa.co_b')::uuid, current_setting('qa.co_b') || '@example.invalid', '{"first_name":"Empresa","last_name":"B","job_title":"Ventas","organization_name":"QA Empresas B","organization_nit":"999990000000502"}');
select set_config('qa.co_org', (select organization_id::text from public.profiles where id = current_setting('qa.co_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.co_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.companies(organization_id, name, domain, created_by)
values (current_setting('qa.co_org')::uuid, 'Acme', 'acme-qa.com', current_setting('qa.co_a')::uuid);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by)
values (current_setting('qa.co_org')::uuid, 'company', 'sector', 'Sector', 'select', array['Salud', 'Retail'], current_setting('qa.co_a')::uuid);
insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by)
select current_setting('qa.co_org')::uuid, c.id, f.id, 'Salud', current_setting('qa.co_a')::uuid
from public.companies c cross join public.custom_fields f where c.domain = 'acme-qa.com' and f.field_key = 'sector';
insert into public.activities(organization_id, activity_type, company_id, body_html, created_by)
select current_setting('qa.co_org')::uuid, 'note', id, 'Nota de empresa', current_setting('qa.co_a')::uuid from public.companies where domain = 'acme-qa.com';
do $$
begin
  if (select owner_id from public.companies where domain = 'acme-qa.com') <> current_setting('qa.co_a')::uuid then raise exception 'El propietario no es el creador'; end if;
  if (select count(*) from public.company_custom_values where value = 'Salud') <> 1 then raise exception 'No se guardó el campo personalizado'; end if;
  if (select count(*) from public.activities where body_html = 'Nota de empresa') <> 1 then raise exception 'No se guardó la nota de empresa'; end if;
  begin
    insert into public.companies(organization_id, name, domain, created_by) values (current_setting('qa.co_org')::uuid, 'Dup', 'acme-qa.com', current_setting('qa.co_a')::uuid);
    raise exception 'Se permitió un dominio duplicado';
  exception when unique_violation then null;
  end;
  begin
    insert into public.companies(organization_id, name, domain, created_by) values (current_setting('qa.co_org')::uuid, 'Gratis', 'gmail.com', current_setting('qa.co_a')::uuid);
    raise exception 'Se permitió un dominio gratuito';
  exception when raise_exception then
    if sqlerrm = 'Se permitió un dominio gratuito' then raise; end if;
  end;
  begin
    insert into public.companies(organization_id, name, domain, created_by) values (current_setting('qa.co_org')::uuid, 'Mayús', 'Acme.COM', current_setting('qa.co_a')::uuid);
    raise exception 'Se permitió un dominio sin normalizar';
  exception when check_violation then null;
  end;
  begin
    update public.company_custom_values set value = 'Otro' where value = 'Salud';
    raise exception 'Se permitió una opción ajena';
  exception when raise_exception then
    if sqlerrm = 'Se permitió una opción ajena' then raise; end if;
  end;
  begin
    insert into public.activities(organization_id, activity_type, contact_id, company_id, body_html, created_by)
    select current_setting('qa.co_org')::uuid, 'note', null, null, 'x', current_setting('qa.co_a')::uuid;
    raise exception 'Se permitió una nota sin registro';
  exception when check_violation then null;
  end;
  begin
    delete from public.companies;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.co_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.companies where domain = 'acme-qa.com') then raise exception 'Se leyó una empresa ajena'; end if;
end;
$$;
reset role;
select 'PASS: empresas, dominio, propietario, campos, notas y aislamiento' as result;
rollback;
