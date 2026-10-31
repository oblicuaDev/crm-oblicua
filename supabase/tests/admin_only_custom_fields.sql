begin;
set local lock_timeout = '5s';
select set_config('qa.o_a', gen_random_uuid()::text, true);
select set_config('qa.o_s', gen_random_uuid()::text, true);
select set_config('qa.o_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.o_a')::uuid, current_setting('qa.o_a') || '@example.invalid', '{"first_name":"Clave","last_name":"A","job_title":"Gerencia","organization_name":"QA Clave A","organization_nit":"999990000002201"}'),
  (current_setting('qa.o_s')::uuid, current_setting('qa.o_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Clave S","organization_nit":"999990000002202"}'),
  (current_setting('qa.o_b')::uuid, current_setting('qa.o_b') || '@example.invalid', '{"first_name":"Clave","last_name":"B","job_title":"Gerencia","organization_name":"QA Clave B","organization_nit":"999990000002203"}');
select set_config('qa.o_org', (select organization_id::text from public.profiles where id = current_setting('qa.o_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.o_org')::uuid, role = 'sales' where id = current_setting('qa.o_s')::uuid;

-- El superadministrador crea un contacto (del asesor, para que lo vea) con un campo
-- normal y otro solo para administradores.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.o_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- Al crear, el propietario es quien crea; luego se cede al asesor.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.o_org')::uuid, 'Ana', 'Clave', 'ana.clave@example.invalid', '3001234567', current_setting('qa.o_a')::uuid);
update public.contacts set owner_id = current_setting('qa.o_s')::uuid where email = 'ana.clave@example.invalid';
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, admin_only, created_by) values
  (current_setting('qa.o_org')::uuid, 'contact', 'qa_clave', 'Contraseña', 'text', true, current_setting('qa.o_a')::uuid),
  (current_setting('qa.o_org')::uuid, 'contact', 'qa_normal', 'Normal', 'text', false, current_setting('qa.o_a')::uuid);
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.o_org')::uuid, c.id, f.id, case f.field_key when 'qa_clave' then 'secreto-zafiro-77' else 'visible-77' end, current_setting('qa.o_a')::uuid
from public.contacts c cross join public.custom_fields f
where c.email = 'ana.clave@example.invalid' and f.field_key in ('qa_clave', 'qa_normal');
do $$
begin
  if (select count(*) from public.contact_custom_values v join public.custom_fields f on f.id = v.field_id where f.field_key in ('qa_clave', 'qa_normal')) <> 2 then
    raise exception 'El administrador no ve los dos valores';
  end if;
  -- Ni siquiera el administrador busca por la contraseña.
  if exists (select 1 from oblicua_private.custom_value_matches('contact', 'secreto-zafiro')) then raise exception 'Se buscó por un campo solo para administradores'; end if;
  if not exists (select 1 from oblicua_private.custom_value_matches('contact', 'visible-77')) then raise exception 'No se buscó por el campo normal'; end if;
end;
$$;

-- El asesor ve el contacto y el campo normal, pero no el campo ni el valor restringidos.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.o_s'), 'role', 'authenticated')::text, true);
do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.clave@example.invalid');
begin
  if contact is null then raise exception 'El asesor no ve su contacto'; end if;
  if exists (select 1 from public.custom_fields where field_key = 'qa_clave') then raise exception 'El asesor ve el campo restringido'; end if;
  if not exists (select 1 from public.custom_fields where field_key = 'qa_normal') then raise exception 'El asesor no ve el campo normal'; end if;
  if (select count(*) from public.contact_custom_values where contact_id = contact) <> 1 then raise exception 'El asesor ve valores restringidos'; end if;
  -- Solo alcanza el valor normal; el restringido no lo ve ni lo cambia.
  update public.contact_custom_values set value = 'cambiado' where contact_id = contact;
end;
$$;
reset role;
do $$
declare
  contact uuid := (select id from public.contacts where email = 'ana.clave@example.invalid');
  payload jsonb := oblicua_private.webhook_custom_fields('contact', (select id from public.contacts where email = 'ana.clave@example.invalid'));
begin
  if (select v.value from public.contact_custom_values v join public.custom_fields f on f.id = v.field_id where v.contact_id = contact and f.field_key = 'qa_clave') <> 'secreto-zafiro-77' then
    raise exception 'El asesor cambió el valor restringido';
  end if;
  -- Webhooks y API: el campo restringido no sale en el payload.
  if payload ? 'qa_clave' or not payload ? 'qa_normal' then raise exception 'Payload inesperado: %', payload; end if;
end;
$$;

-- El asesor no escribe un valor restringido aunque conozca el id del campo.
select set_config('qa.o_field', (select id::text from public.custom_fields where field_key = 'qa_clave'), true);
update public.contact_custom_values set deleted_at = now(), deleted_by = current_setting('qa.o_a')::uuid
where field_id = current_setting('qa.o_field')::uuid;
delete from public.contact_custom_values where field_id = current_setting('qa.o_field')::uuid;
set local role authenticated;
do $$
begin
  insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
  values (current_setting('qa.o_org')::uuid, (select id from public.contacts where email = 'ana.clave@example.invalid'),
    current_setting('qa.o_field')::uuid, 'del asesor', current_setting('qa.o_s')::uuid);
  raise exception 'El asesor escribió un valor restringido';
-- Lo rechaza la política o, antes, el validador del valor (tampoco ve el campo).
exception when insufficient_privilege then null;
  when raise_exception then
    if sqlerrm <> 'Campo personalizado inválido' then raise; end if;
end;
$$;

-- Otra cuenta no ve nada.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.o_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.custom_fields where field_key in ('qa_clave', 'qa_normal')) then raise exception 'B ve campos de A'; end if;
end;
$$;
select 'PASS: campos solo para administradores: el asesor no ve el campo ni sus valores ni los escribe, no salen en webhooks ni API, no se buscan, y otra cuenta no los ve' as result;
rollback;
