begin;
select set_config('qa.la', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.la')::uuid, current_setting('qa.la') || '@example.invalid', '{"first_name":"Ultima","last_name":"Actividad","job_title":"Ventas","organization_name":"QA Ultima actividad","organization_nit":"999990000000701"}');
select set_config('qa.la_org', (select organization_id::text from public.profiles where id = current_setting('qa.la')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.la'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.la_org')::uuid, 'Ana', 'Uno', 'ana.qaultima@gmail.com', '3001234567', current_setting('qa.la')::uuid);
insert into public.companies(organization_id, name, domain, created_by)
values (current_setting('qa.la_org')::uuid, 'Ultima', 'qa-ultima.co', current_setting('qa.la')::uuid);
do $$
declare contact uuid; company uuid; first_note uuid;
begin
  select id into contact from public.contacts where email = 'ana.qaultima@gmail.com';
  select id into company from public.companies where domain = 'qa-ultima.co';
  if (select last_activity_at from public.contacts where id = contact) is not null then raise exception 'Debe iniciar vacía'; end if;
  insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by, created_at)
  values (current_setting('qa.la_org')::uuid, 'note', contact, 'uno', current_setting('qa.la')::uuid, '2026-01-01T10:00:00Z') returning id into first_note;
  insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by, created_at)
  values (current_setting('qa.la_org')::uuid, 'note', contact, 'dos', current_setting('qa.la')::uuid, '2026-02-01T10:00:00Z');
  if (select last_activity_at from public.contacts where id = contact) <> '2026-02-01T10:00:00Z' then raise exception 'No tomó la más reciente'; end if;
  update public.activities set deleted_at = now(), deleted_by = current_setting('qa.la')::uuid where body_html = 'dos';
  if (select last_activity_at from public.contacts where id = contact) <> '2026-01-01T10:00:00Z' then raise exception 'No recalculó al archivar'; end if;
  insert into public.activities(organization_id, activity_type, company_id, body_html, created_by, created_at)
  values (current_setting('qa.la_org')::uuid, 'note', company, 'empresa', current_setting('qa.la')::uuid, '2026-03-01T10:00:00Z');
  if (select last_activity_at from public.companies where id = company) <> '2026-03-01T10:00:00Z' then raise exception 'No actualizó la empresa'; end if;
  begin
    update public.contacts set last_activity_at = now() where id = contact;
    raise exception 'El cliente pudo escribir la fecha';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select 'PASS: fecha de última actividad en contactos y empresas' as result;
rollback;
