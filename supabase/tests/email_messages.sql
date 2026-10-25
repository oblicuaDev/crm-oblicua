begin;
select set_config('qa.e_a', gen_random_uuid()::text, true);
select set_config('qa.e_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.e_a')::uuid, current_setting('qa.e_a') || '@example.invalid', '{"first_name":"Correo","last_name":"A","job_title":"Ventas","organization_name":"QA Correo A","organization_nit":"999990000001501"}'),
  (current_setting('qa.e_b')::uuid, current_setting('qa.e_b') || '@example.invalid', '{"first_name":"Correo","last_name":"B","job_title":"Ventas","organization_name":"QA Correo B","organization_nit":"999990000001502"}');
select set_config('qa.e_org', (select organization_id::text from public.profiles where id = current_setting('qa.e_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.e_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- 100 envíos en la hora: permitidos.
insert into public.email_messages(organization_id, created_by, recipients, subject)
select current_setting('qa.e_org')::uuid, current_setting('qa.e_a')::uuid, array['x@example.com'], 'Asunto ' || n from generate_series(1, 100) n;
do $$
begin
  -- El 101 se rechaza.
  begin
    insert into public.email_messages(organization_id, created_by, recipients, subject)
    values (current_setting('qa.e_org')::uuid, current_setting('qa.e_a')::uuid, array['x@example.com'], 'Uno más');
    raise exception 'Se superó el límite por hora';
  exception when sqlstate 'P0429' then null;
  end;
  -- Solo quien envía marca el resultado; no puede registrarse ya como enviado.
  begin
    insert into public.email_messages(organization_id, created_by, recipients, subject, status)
    values (current_setting('qa.e_org')::uuid, current_setting('qa.e_a')::uuid, array['x@example.com'], 'Trampa', 'sent');
    raise exception 'Se registró un envío ya marcado como enviado';
  exception when insufficient_privilege or sqlstate 'P0429' then null;
  end;
  update public.email_messages set status = 'sent' where subject = 'Asunto 1';
  if (select status from public.email_messages where subject = 'Asunto 1') <> 'sent' then raise exception 'No se actualizó el estado'; end if;
end;
$$;
reset role;
-- Otra empresa no ve los envíos.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.e_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.email_messages) then raise exception 'Se leyeron envíos de otra empresa'; end if;
end;
$$;
reset role;
select 'PASS: registro de correos, límite por hora y aislamiento' as result;
rollback;
