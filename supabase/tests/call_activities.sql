begin;
select set_config('qa.c_a', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.c_a')::uuid, current_setting('qa.c_a') || '@example.invalid', '{"first_name":"Llamada","last_name":"A","job_title":"Ventas","organization_name":"QA Llamadas A","organization_nit":"999990000001301"}');
select set_config('qa.c_org', (select organization_id::text from public.profiles where id = current_setting('qa.c_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.c_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.c_org')::uuid, 'Lina', 'Llamada', 'lina@gmail.com', '3001', current_setting('qa.c_a')::uuid),
  (current_setting('qa.c_org')::uuid, 'Otro', 'Contacto', 'otro@gmail.com', '3002', current_setting('qa.c_a')::uuid);
insert into public.companies(organization_id, name, domain, created_by)
values (current_setting('qa.c_org')::uuid, 'Llamadas SA', 'llamadas-qa.com', current_setting('qa.c_a')::uuid);
-- Llamada registrada en la empresa con Lina como contacto, sin notas.
insert into public.activities(organization_id, activity_type, company_id, call_direction, occurred_at, participant_contact_ids, body_html, created_by)
select current_setting('qa.c_org')::uuid, 'call', co.id, 'inbound', '2026-10-31 09:30-05', array[c.id], '', current_setting('qa.c_a')::uuid
from public.companies co, public.contacts c where co.name = 'Llamadas SA' and c.first_name = 'Lina';
do $$
begin
  if (select last_activity_at from public.contacts where first_name = 'Lina') <> '2026-10-31 09:30-05'::timestamptz then
    raise exception 'No se actualizó la última actividad del contacto de la llamada';
  end if;
  -- Sin sentido (entrante/saliente): no permitido.
  begin
    insert into public.activities(organization_id, activity_type, company_id, occurred_at, participant_contact_ids, body_html, created_by)
    select current_setting('qa.c_org')::uuid, 'call', co.id, now(), array[c.id], '', current_setting('qa.c_a')::uuid
    from public.companies co, public.contacts c where co.name = 'Llamadas SA' and c.first_name = 'Lina';
    raise exception 'Se aceptó una llamada sin sentido';
  exception when check_violation then null;
  end;
  -- Dos contactos: no permitido.
  begin
    insert into public.activities(organization_id, activity_type, company_id, call_direction, occurred_at, participant_contact_ids, body_html, created_by)
    select current_setting('qa.c_org')::uuid, 'call', co.id, 'outbound', now(), array(select id from public.contacts order by first_name), '', current_setting('qa.c_a')::uuid
    from public.companies co where co.name = 'Llamadas SA';
    raise exception 'Se aceptó una llamada con dos contactos';
  exception when check_violation then null;
  end;
end;
$$;
-- WhatsApp: mismos campos, otro tipo.
insert into public.activities(organization_id, activity_type, company_id, call_direction, occurred_at, participant_contact_ids, body_html, created_by)
select current_setting('qa.c_org')::uuid, 'whatsapp', co.id, 'outbound', '2026-11-01 10:00-05', array[c.id], '', current_setting('qa.c_a')::uuid
from public.companies co, public.contacts c where co.name = 'Llamadas SA' and c.first_name = 'Otro';
do $$
begin
  if (select last_activity_at from public.contacts where first_name = 'Otro') <> '2026-11-01 10:00-05'::timestamptz then
    raise exception 'No se actualizó la última actividad del contacto del WhatsApp';
  end if;
end;
$$;
reset role;
select 'PASS: llamadas y WhatsApp con un contacto, sentido, fecha y última actividad' as result;
rollback;
