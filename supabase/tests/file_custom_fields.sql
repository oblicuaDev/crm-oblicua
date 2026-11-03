begin;
select set_config('qa.ff_a', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.ff_a')::uuid, current_setting('qa.ff_a') || '@example.invalid', '{"first_name":"Archivos","last_name":"A","job_title":"Dirección","organization_name":"QA Archivos","organization_nit":"999990000001301"}');
select set_config('qa.ff_org', (select organization_id::text from public.profiles where id = current_setting('qa.ff_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.ff_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare org uuid := current_setting('qa.ff_org')::uuid; me uuid := current_setting('qa.ff_a')::uuid;
  company uuid; archivos uuid; texto uuid; de_negocio uuid;
begin
  insert into public.companies(organization_id, owner_id, created_by, name, domain) values (org, me, me, 'QA', 'qa-archivos.example') returning id into company;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'company', 'soportes', 'Soportes', 'file', me) returning id into archivos;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'company', 'nota', 'Nota', 'text', me) returning id into texto;
  insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by) values (org, 'deal', 'soportes', 'Soportes', 'file', me) returning id into de_negocio;
  begin
    insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, required, created_by) values (org, 'company', 'obligado', 'Obligado', 'file', true, me);
    raise exception 'Un campo de archivos quedó obligatorio';
  exception when check_violation then null;
  end;
  insert into public.attachments(organization_id, company_id, storage_path, file_name, mime_type, size_bytes, created_by, custom_field_id)
    values (org, company, org::text || '/company/a.pdf', 'a.pdf', 'application/pdf', 10, me, archivos);
  if (select count(*) from public.attachments where custom_field_id = archivos) <> 1 then raise exception 'El archivo no quedó en su campo'; end if;
  begin
    insert into public.attachments(organization_id, company_id, storage_path, file_name, mime_type, size_bytes, created_by, custom_field_id)
      values (org, company, org::text || '/company/b.pdf', 'b.pdf', 'application/pdf', 10, me, texto);
    raise exception 'Se adjuntó a un campo que no es de archivos';
  exception when raise_exception then
    if sqlerrm not like 'El campo no admite%' then raise; end if;
  end;
  begin
    insert into public.attachments(organization_id, company_id, storage_path, file_name, mime_type, size_bytes, created_by, custom_field_id)
      values (org, company, org::text || '/company/c.pdf', 'c.pdf', 'application/pdf', 10, me, de_negocio);
    raise exception 'Se adjuntó a un campo de otro objeto';
  exception when raise_exception then
    if sqlerrm not like 'El campo no admite%' then raise; end if;
  end;
  begin
    insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by) values (org, company, archivos, 'x', me);
    raise exception 'Un campo de archivos guardó un valor';
  exception when raise_exception then
    if sqlerrm not like 'Un campo de archivos no guarda%' then raise; end if;
  end;
  insert into public.company_custom_values(organization_id, company_id, field_id, value, created_by) values (org, company, texto, 'x', me);
end $$;
reset role;
rollback;
select 'PASS: campos de archivos por objeto, sin valores y nunca obligatorios' as result;
