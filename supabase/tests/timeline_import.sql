begin;
select set_config('qa.t_a', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.t_a')::uuid, current_setting('qa.t_a') || '@example.invalid', '{"first_name":"Import","last_name":"A","job_title":"Ventas","organization_name":"QA Cronologia A","organization_nit":"999990000001401"}');
select set_config('qa.t_org', (select organization_id::text from public.profiles where id = current_setting('qa.t_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.t_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.t_org')::uuid, 'Hilda', 'Historia', 'hilda@gmail.com', '3001', current_setting('qa.t_a')::uuid);
-- Importación: varias actividades en un lote con la fecha de cada fila.
insert into public.activities(organization_id, created_by, activity_type, contact_id, body_html, created_at, occurred_at, title, call_direction, participant_contact_ids)
select current_setting('qa.t_org')::uuid, current_setting('qa.t_a')::uuid, v.t, c.id, v.body, v.at::timestamptz,
  case when v.t = 'note' then null else v.at::timestamptz end,
  case when v.t = 'meeting' then 'Revisión' end,
  case when v.t in ('call', 'whatsapp') then 'inbound' end,
  case when v.t = 'note' then '{}'::uuid[] else array[c.id] end
from public.contacts c, (values
  ('note', '<p>Primera nota</p>', '2025-01-10 09:00-05'),
  ('call', '', '2025-02-10 10:00-05'),
  ('meeting', '', '2025-03-10 11:00-05'),
  ('whatsapp', '<p>Hola</p>', '2025-04-10 12:00-05')
) as v(t, body, at) where c.first_name = 'Hilda';
do $$
begin
  if (select count(*) from public.activities where contact_id = (select id from public.contacts where first_name = 'Hilda')) <> 4 then
    raise exception 'No se importaron las 4 actividades';
  end if;
  if (select min(created_at) from public.activities where contact_id = (select id from public.contacts where first_name = 'Hilda')) <> '2025-01-10 09:00-05'::timestamptz then
    raise exception 'No se conservó la fecha histórica';
  end if;
  if (select last_activity_at from public.contacts where first_name = 'Hilda') <> '2025-04-10 12:00-05'::timestamptz then
    raise exception 'Última actividad inesperada tras importar';
  end if;
end;
$$;
reset role;
select 'PASS: importación de cronología con fechas históricas y última actividad' as result;
rollback;
