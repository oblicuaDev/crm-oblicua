begin;
select set_config('qa.at_a', gen_random_uuid()::text, true);
select set_config('qa.at_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.at_a')::uuid, current_setting('qa.at_a') || '@example.invalid', '{"first_name":"Adj","last_name":"A","job_title":"Ventas","organization_name":"QA Adjuntos A","organization_nit":"999990000001001"}'),
  (current_setting('qa.at_b')::uuid, current_setting('qa.at_b') || '@example.invalid', '{"first_name":"Adj","last_name":"B","job_title":"Ventas","organization_name":"QA Adjuntos B","organization_nit":"999990000001002"}');
select set_config('qa.at_org', (select organization_id::text from public.profiles where id = current_setting('qa.at_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.at_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.at_org')::uuid, 'Adj', 'Uno', 'adj@example.invalid', '3001234567', current_setting('qa.at_a')::uuid);
do $$
declare contact uuid; org uuid := current_setting('qa.at_org')::uuid;
begin
  select id into contact from public.contacts where email = 'adj@example.invalid';
  -- Objeto en la carpeta de la propia cuenta: permitido.
  insert into storage.objects(bucket_id, name, owner) values ('record-attachments', org || '/contact/' || contact || '/x-propuesta.pdf', current_setting('qa.at_a')::uuid);
  insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
  values (org, contact, org || '/contact/' || contact || '/x-propuesta.pdf', 'Propuesta.pdf', 'application/pdf', 1024, current_setting('qa.at_a')::uuid);
  -- Adjunto de una nota: misma nota y mismo registro.
  insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
  values (org, 'note', contact, 'con adjunto', current_setting('qa.at_a')::uuid);
  insert into public.attachments(organization_id, contact_id, activity_id, storage_path, file_name, mime_type, size_bytes, created_by)
  select org, contact, a.id, org || '/contact/' || contact || '/nota.png', 'nota.png', 'image/png', 10, current_setting('qa.at_a')::uuid
  from public.activities a where a.body_html = 'con adjunto';
  -- La nota es de este contacto: no puede usarse para un adjunto de otro registro.
  insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
  values (org, 'Otro', 'Contacto', 'otro@example.invalid', '3001234567', current_setting('qa.at_a')::uuid);
  begin
    insert into public.attachments(organization_id, contact_id, activity_id, storage_path, file_name, mime_type, size_bytes, created_by)
    select org, c.id, a.id, org || '/contact/' || c.id || '/x.png', 'x.png', 'image/png', 10, current_setting('qa.at_a')::uuid
    from public.activities a, public.contacts c where a.body_html = 'con adjunto' and c.email = 'otro@example.invalid';
    raise exception 'Se aceptó un adjunto de nota en otro registro';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un adjunto de nota en otro registro' then raise; end if;
  end;
  -- Carpeta de otra cuenta en Storage: no permitido.
  begin
    insert into storage.objects(bucket_id, name, owner) values ('record-attachments', gen_random_uuid() || '/contact/x/y.pdf', current_setting('qa.at_a')::uuid);
    raise exception 'Se subió a la carpeta de otra cuenta';
  exception when insufficient_privilege then null;
  end;
  -- Extensión no permitida.
  begin
    insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
    values (org, contact, org || '/contact/' || contact || '/x.exe', 'virus.exe', 'application/octet-stream', 10, current_setting('qa.at_a')::uuid);
    raise exception 'Se aceptó un .exe';
  exception when check_violation then null;
  end;
  -- Más de 20 MB.
  begin
    insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
    values (org, contact, org || '/contact/' || contact || '/big.zip', 'grande.zip', 'application/zip', 20971521, current_setting('qa.at_a')::uuid);
    raise exception 'Se aceptó más de 20 MB';
  exception when check_violation then null;
  end;
  -- Audio de una nota: hasta 25 MB.
  insert into public.attachments(organization_id, contact_id, activity_id, storage_path, file_name, mime_type, size_bytes, created_by)
  select org, contact, a.id, org || '/contact/' || contact || '/llamada.mp3', 'Llamada.mp3', 'audio/mpeg', 26214400, current_setting('qa.at_a')::uuid
  from public.activities a where a.body_html = 'con adjunto';
  -- Audio de más de 25 MB.
  begin
    insert into public.attachments(organization_id, contact_id, activity_id, storage_path, file_name, mime_type, size_bytes, created_by)
    select org, contact, a.id, org || '/contact/' || contact || '/larga.m4a', 'larga.m4a', 'audio/mp4', 26214401, current_setting('qa.at_a')::uuid
    from public.activities a where a.body_html = 'con adjunto';
    raise exception 'Se aceptó un audio de más de 25 MB';
  exception when check_violation then null;
  end;
  -- Audio fuera de una nota (caja de adjuntos): no permitido.
  begin
    insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
    values (org, contact, org || '/contact/' || contact || '/suelto.mp3', 'suelto.mp3', 'audio/mpeg', 10, current_setting('qa.at_a')::uuid);
    raise exception 'Se aceptó un audio fuera de una nota';
  exception when check_violation then null;
  end;
  -- Ruta fuera de la carpeta de la cuenta.
  begin
    insert into public.attachments(organization_id, contact_id, storage_path, file_name, mime_type, size_bytes, created_by)
    values (org, contact, 'otra/ruta.pdf', 'x.pdf', 'application/pdf', 10, current_setting('qa.at_a')::uuid);
    raise exception 'Se aceptó una ruta ajena';
  exception when check_violation then null;
  end;
  begin
    delete from public.attachments;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
  -- Quitar (borrado lógico) por quien lo subió.
  update public.attachments set deleted_at = now(), deleted_by = current_setting('qa.at_a')::uuid where file_name = 'Propuesta.pdf';
  if exists (select 1 from public.attachments where file_name = 'Propuesta.pdf' and deleted_at is null) then raise exception 'No se quitó'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.at_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.attachments) then raise exception 'Se leyó un adjunto ajeno'; end if;
  if exists (select 1 from storage.objects where bucket_id = 'record-attachments' and name like current_setting('qa.at_org') || '/%') then
    raise exception 'Se leyó un archivo ajeno';
  end if;
end;
$$;
reset role;
select 'PASS: adjuntos por cuenta, tipos, 20 MB, audios de notas (25 MB), rutas, notas y borrado lógico' as result;
rollback;
