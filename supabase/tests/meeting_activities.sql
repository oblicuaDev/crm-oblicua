begin;
select set_config('qa.m_a', gen_random_uuid()::text, true);
select set_config('qa.m_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.m_a')::uuid, current_setting('qa.m_a') || '@example.invalid', '{"first_name":"Reunion","last_name":"A","job_title":"Ventas","organization_name":"QA Reuniones A","organization_nit":"999990000001201"}'),
  (current_setting('qa.m_b')::uuid, current_setting('qa.m_b') || '@example.invalid', '{"first_name":"Reunion","last_name":"B","job_title":"Ventas","organization_name":"QA Reuniones B","organization_nit":"999990000001202"}');
select set_config('qa.m_org', (select organization_id::text from public.profiles where id = current_setting('qa.m_a')::uuid), true);
select set_config('qa.m_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.m_b')::uuid), true);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.m_org_b')::uuid, 'Ajeno', 'B', 'ajeno@gmail.com', '3000000000', current_setting('qa.m_b')::uuid);
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.m_org')::uuid, 'Ana', 'Anfitriona', 'ana@gmail.com', '3001', current_setting('qa.m_a')::uuid),
  (current_setting('qa.m_org')::uuid, 'Pablo', 'Participante', 'pablo@gmail.com', '3002', current_setting('qa.m_a')::uuid);
-- Reunión en la ficha de Ana con Pablo como participante, sin notas.
insert into public.activities(organization_id, activity_type, contact_id, title, occurred_at, participant_contact_ids, body_html, created_by)
select current_setting('qa.m_org')::uuid, 'meeting', a.id, 'Kickoff', '2026-10-30 15:00-05', array[p.id], '', current_setting('qa.m_a')::uuid
from public.contacts a, public.contacts p where a.first_name = 'Ana' and p.first_name = 'Pablo';
do $$
begin
  -- Cuenta como última actividad del participante, con la fecha de la reunión.
  if (select last_activity_at from public.contacts where first_name = 'Pablo') <> '2026-10-30 15:00-05'::timestamptz then
    raise exception 'No se actualizó la última actividad del participante';
  end if;
  -- Sin título: no permitido.
  begin
    insert into public.activities(organization_id, activity_type, contact_id, occurred_at, body_html, created_by)
    select current_setting('qa.m_org')::uuid, 'meeting', id, now(), '', current_setting('qa.m_a')::uuid from public.contacts where first_name = 'Ana';
    raise exception 'Se aceptó una reunión sin título';
  exception when check_violation then null;
  end;
  -- Participante de otra empresa: no permitido.
  begin
    update public.activities set participant_contact_ids = array[(select id from public.contacts where first_name = 'Pablo'), '00000000-0000-0000-0000-000000000001'::uuid]
    where title = 'Kickoff';
    raise exception 'Se aceptó un participante no válido';
  exception when raise_exception then
    if sqlerrm <> 'Participante no válido' then raise; end if;
  end;
  -- Notas sin participantes.
  begin
    insert into public.activities(organization_id, activity_type, contact_id, participant_contact_ids, body_html, created_by)
    select current_setting('qa.m_org')::uuid, 'note', id, array[id], 'x', current_setting('qa.m_a')::uuid from public.contacts where first_name = 'Ana';
    raise exception 'Una nota aceptó participantes';
  exception when raise_exception then
    if sqlerrm <> 'Solo las reuniones, llamadas y mensajes de WhatsApp tienen participantes' then raise; end if;
  end;
  -- Archivar la reunión recalcula la última actividad del participante.
  update public.activities set deleted_at = now(), deleted_by = current_setting('qa.m_a')::uuid where title = 'Kickoff';
  if (select last_activity_at from public.contacts where first_name = 'Pablo') is not null then
    raise exception 'La última actividad no se recalculó al archivar';
  end if;
end;
$$;
reset role;
select 'PASS: reuniones con título, fecha, participantes válidos y última actividad' as result;
rollback;
