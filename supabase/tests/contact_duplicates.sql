begin;
select set_config('qa.dup_a', gen_random_uuid()::text, true);
select set_config('qa.dup_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.dup_a')::uuid, current_setting('qa.dup_a') || '@example.invalid', '{"first_name":"Dup","last_name":"A","job_title":"Ventas","organization_name":"QA Duplicados A","organization_nit":"999990000002001"}'),
  (current_setting('qa.dup_b')::uuid, current_setting('qa.dup_b') || '@example.invalid', '{"first_name":"Dup","last_name":"B","job_title":"Ventas","organization_name":"QA Duplicados B","organization_nit":"999990000002002"}');
select set_config('qa.dup_org', (select organization_id::text from public.profiles where id = current_setting('qa.dup_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.dup_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.dup_org')::uuid, 'Ana', 'Activa', 'Ana.Activa@example.invalid', '+57 300 111 2233', current_setting('qa.dup_a')::uuid),
  (current_setting('qa.dup_org')::uuid, 'Elena', 'Eliminada', 'elena@example.invalid', '3009998877', current_setting('qa.dup_a')::uuid),
  (current_setting('qa.dup_org')::uuid, 'Sin', 'Teléfono', 'sin@example.invalid', 'Sin teléfono', current_setting('qa.dup_a')::uuid);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, created_by)
values (current_setting('qa.dup_org')::uuid, 'contact', 'documento_de_identidad', 'Documento de identidad', 'text', current_setting('qa.dup_a')::uuid);
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.dup_org')::uuid, c.id, f.id, v.value, current_setting('qa.dup_a')::uuid
from (values ('Ana.Activa@example.invalid', '1.020.304.050'), ('elena@example.invalid', 'AB123 / 778899')) v(email, value)
join public.contacts c on c.email = v.email
cross join public.custom_fields f where f.field_key = 'documento_de_identidad';
update public.contacts set deleted_at = now(), deleted_by = current_setting('qa.dup_a')::uuid where email = 'elena@example.invalid';
do $$
begin
  -- Correo sin distinguir mayúsculas, teléfono sin +57 ni espacios, cédula sin puntos.
  if public.contact_duplicate_fields(' ana.activa@EXAMPLE.invalid ', '3001112233', '1020304050') <> array['document', 'email', 'phone'] then
    raise exception 'No detectó los tres datos repetidos';
  end if;
  -- Nada repetido.
  if public.contact_duplicate_fields('nueva@example.invalid', '3105556677', '99887766') <> '{}' then
    raise exception 'Marcó como repetido un contacto nuevo';
  end if;
  -- Un contacto eliminado (borrado lógico) sigue reservando sus datos; «A / B» cuenta para ambos.
  if public.contact_duplicate_fields('ELENA@example.invalid', '', '') <> array['email'] then raise exception 'Ignoró el correo de un contacto eliminado'; end if;
  if public.contact_duplicate_fields('', '573009998877', '') <> array['phone'] then raise exception 'Ignoró el teléfono de un contacto eliminado'; end if;
  if public.contact_duplicate_fields('', '', 'ab-123') <> array['document'] then raise exception 'Ignoró el primer documento de «A / B»'; end if;
  if public.contact_duplicate_fields('', '', '778899') <> array['document'] then raise exception 'Ignoró el segundo documento de «A / B»'; end if;
  -- «Sin teléfono» no tiene dígitos: no se compara.
  if public.contact_duplicate_fields('', 'Sin teléfono', '') <> '{}' then raise exception 'Comparó un teléfono sin dígitos'; end if;
end;
$$;
reset role;
-- Otra cuenta no ve los datos de esta.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.dup_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if public.contact_duplicate_fields('ana.activa@example.invalid', '3001112233', '1020304050') <> '{}' then
    raise exception 'Se detectaron datos de otra cuenta';
  end if;
end;
$$;
reset role;
select 'PASS: duplicados de cédula, correo y teléfono por cuenta, normalizados e incluidos los eliminados' as result;
rollback;
