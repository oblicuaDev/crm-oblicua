begin;
select set_config('qa.aa', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.aa')::uuid, current_setting('qa.aa') || '@example.invalid', '{"first_name":"Hist","last_name":"A","job_title":"Ventas","organization_name":"QA Historial","organization_nit":"999990000001101"}');
select set_config('qa.aa_org', (select organization_id::text from public.profiles where id = current_setting('qa.aa')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.aa'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- Contacto con dominio corporativo: crea empresa y asociación automáticas.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.aa_org')::uuid, 'Ana', 'Hist', 'ana@qa-historial.co', '3001234567', current_setting('qa.aa')::uuid);
do $$
declare contact uuid; company uuid; org uuid := current_setting('qa.aa_org')::uuid;
begin
  select id into contact from public.contacts where email = 'ana@qa-historial.co';
  select id into company from public.companies where domain = 'qa-historial.co';
  -- Una sola actividad por asociación, legible desde ambos registros.
  if (select count(*) from public.activities where activity_type = 'association'
      and ((contact_id = contact and related_type = 'company' and related_id = company)
        or (company_id = company and related_type = 'contact' and related_id = contact))) <> 1 then
    raise exception 'Debe haber exactamente una actividad por asociación';
  end if;
  if (select count(*) from public.contact_companies where contact_id = contact and company_id = company and deleted_at is null) <> 1 then
    raise exception 'Debe haber exactamente una fila de asociación';
  end if;
  if (select created_by from public.activities where activity_type = 'association' and contact_id = contact) <> current_setting('qa.aa')::uuid then
    raise exception 'Autor incorrecto';
  end if;
  if (select last_activity_at from public.companies where id = company) is null then raise exception 'No actualizó la última actividad'; end if;
  -- Adjunto directo: queda como actividad del registro.
  insert into storage.objects(bucket_id, name, owner) values ('record-attachments', org || '/contact/' || contact || '/h.pdf', current_setting('qa.aa')::uuid);
  insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
  values (org, contact, org || '/contact/' || contact || '/h.pdf', 'h.pdf', 'application/pdf', 10, current_setting('qa.aa')::uuid);
  if not exists (select 1 from public.activities where activity_type = 'attachment' and contact_id = contact and related_type = 'attachment') then
    raise exception 'Falta la actividad del adjunto';
  end if;
  -- Una nota sin texto sigue sin permitirse.
  begin
    insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by) values (org, 'note', contact, ' ', current_setting('qa.aa')::uuid);
    raise exception 'Se aceptó una nota vacía';
  exception when check_violation then null;
  end;
end;
$$;
reset role;
select 'PASS: una fila y una actividad por asociación, visible en ambos registros' as result;
rollback;
