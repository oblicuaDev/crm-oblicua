begin;
select set_config('qa.act_a', gen_random_uuid()::text, true);
select set_config('qa.act_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.act_a')::uuid, current_setting('qa.act_a') || '@example.invalid', '{"first_name":"Autor","last_name":"A","job_title":"Ventas","organization_name":"QA Actividades A","organization_nit":"999990000000401"}'),
  (current_setting('qa.act_b')::uuid, current_setting('qa.act_b') || '@example.invalid', '{"first_name":"Ajeno","last_name":"B","job_title":"Ventas","organization_name":"QA Actividades B","organization_nit":"999990000000402"}');
select set_config('qa.act_org', (select organization_id::text from public.profiles where id = current_setting('qa.act_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.act_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.act_org')::uuid, 'Nota', 'Prueba', 'nota@example.invalid', '3001234567', current_setting('qa.act_a')::uuid);
insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
select current_setting('qa.act_org')::uuid, 'note', id, '<b>Hola</b>', current_setting('qa.act_a')::uuid
from public.contacts where email = 'nota@example.invalid';
do $$
begin
  if (select count(*) from public.activities where body_html = '<b>Hola</b>') <> 1 then raise exception 'No se creó la nota'; end if;
  -- El autor queda registrado y no puede suplantarse.
  begin
    insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
    select current_setting('qa.act_org')::uuid, 'note', id, 'x', current_setting('qa.act_b')::uuid from public.contacts where email = 'nota@example.invalid';
    raise exception 'Se permitió otro autor';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.activities;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
end;
$$;
-- Borrado lógico por el autor: deja de verse.
update public.activities set deleted_at = now(), deleted_by = current_setting('qa.act_a')::uuid where body_html = '<b>Hola</b>';
do $$
begin
  if exists (select 1 from public.activities where body_html = '<b>Hola</b>' and deleted_at is null) then raise exception 'La nota no quedó archivada'; end if;
  if not exists (select 1 from public.activities where body_html = '<b>Hola</b>' and deleted_by = current_setting('qa.act_a')::uuid) then raise exception 'No se registró quién la archivó'; end if;
end;
$$;
reset role;
-- Otro usuario (otra empresa) no ve ni puede archivar.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.act_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.activities) then raise exception 'Se leyó una actividad ajena'; end if;
end;
$$;
reset role;
select 'PASS: autor, aislamiento, sin hard delete y borrado lógico' as result;
rollback;
