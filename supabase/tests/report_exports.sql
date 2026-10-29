begin;
-- report_exports y el bucket report-exports (20261111120000): bucket privado,
-- límite de 5 exportaciones por usuario por hora y cada usuario ve solo las suyas.
select set_config('qa.e_a', gen_random_uuid()::text, true);
select set_config('qa.e_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.e_a')::uuid, current_setting('qa.e_a') || '@example.invalid', '{"first_name":"Export","last_name":"A","job_title":"Gerente","organization_name":"QA Exportaciones","organization_nit":"999990000002301"}'),
  (current_setting('qa.e_b')::uuid, current_setting('qa.e_b') || '@example.invalid', '{"first_name":"Export","last_name":"B","job_title":"Asesor","organization_name":"QA Exportaciones B","organization_nit":"999990000002302"}');
select set_config('qa.e_org', (select organization_id::text from public.profiles where id = current_setting('qa.e_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.e_org')::uuid, role = 'sales' where id = current_setting('qa.e_b')::uuid;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'report-exports' and not public) then
    raise exception 'Falta el bucket privado report-exports';
  end if;
end;
$$;

-- La función registra como service_role: 5 por hora y la sexta se rechaza.
set local role service_role;
do $$
begin
  for i in 1..5 loop
    insert into public.report_exports(organization_id, user_id, kind, params, recipient_email)
    values (current_setting('qa.e_org')::uuid, current_setting('qa.e_a')::uuid, 'general',
      jsonb_build_object('from', '2026-10-01', 'to', '2026-10-31'), 'a@example.invalid');
  end loop;
  begin
    insert into public.report_exports(organization_id, user_id, kind, params, recipient_email)
    values (current_setting('qa.e_org')::uuid, current_setting('qa.e_a')::uuid, 'owners', '{}', 'a@example.invalid');
    raise exception 'Se aceptó una sexta exportación en la hora';
  exception when sqlstate 'P0429' then null;
  end;
  -- Otro usuario tiene su propio límite.
  insert into public.report_exports(organization_id, user_id, kind, params, recipient_email)
  values (current_setting('qa.e_org')::uuid, current_setting('qa.e_b')::uuid, 'owners', '{}', 'b@example.invalid');
  -- Terminar exige la ruta del archivo.
  begin
    update public.report_exports set status = 'done', finished_at = now() where user_id = current_setting('qa.e_b')::uuid;
    raise exception 'Se marcó como lista sin archivo';
  exception when check_violation then null;
  end;
  update public.report_exports set status = 'done', finished_at = now(), row_count = 3, file_path = 'x/y/z.xlsx'
  where user_id = current_setting('qa.e_b')::uuid;
end;
$$;
reset role;

-- Cada usuario ve solo sus exportaciones y no puede crearlas ni cambiarlas.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.e_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.report_exports) <> 1 then raise exception 'B no ve solo su exportación'; end if;
  begin
    insert into public.report_exports(organization_id, user_id, kind, params, recipient_email)
    values (current_setting('qa.e_org')::uuid, current_setting('qa.e_b')::uuid, 'owners', '{}', 'b@example.invalid');
    raise exception 'El cliente registró una exportación';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.report_exports set status = 'failed';
    raise exception 'El cliente cambió una exportación';
  exception when insufficient_privilege then null;
  end;
  -- El bucket no tiene políticas: el cliente no lista ni lee archivos.
  if exists (select 1 from storage.objects where bucket_id = 'report-exports') then
    raise exception 'El cliente vio archivos de exportaciones';
  end if;
end;
$$;
reset role;
select 'PASS: exportaciones con bucket privado, límite por hora y lectura solo propia' as result;
rollback;
