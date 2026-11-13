begin;
-- Menciones a uno mismo, edición de notas (autor o administrador) y recordatorio
-- de citas un día antes (migraciones 20261202090000 y 20261202120000).
-- Las peticiones de pg_net solo salen tras el commit: con el rollback final no se envía nada.
select set_config('qa.m_admin', gen_random_uuid()::text, true);
select set_config('qa.m_sales', gen_random_uuid()::text, true);
select set_config('qa.m_other', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.m_admin')::uuid, current_setting('qa.m_admin') || '@example.invalid', '{"first_name":"Admin","last_name":"Notas","job_title":"Gerencia","organization_name":"QA Notas","organization_nit":"999990000002301"}'),
  (current_setting('qa.m_sales')::uuid, current_setting('qa.m_sales') || '@example.invalid', '{"first_name":"Asesor","last_name":"Uno","job_title":"Ventas","organization_name":"QA Notas 2","organization_nit":"999990000002302"}'),
  (current_setting('qa.m_other')::uuid, current_setting('qa.m_other') || '@example.invalid', '{"first_name":"Asesor","last_name":"Dos","job_title":"Ventas","organization_name":"QA Notas 3","organization_nit":"999990000002303"}');
select set_config('qa.m_org', (select organization_id::text from public.profiles where id = current_setting('qa.m_admin')::uuid), true);
update public.profiles set organization_id = current_setting('qa.m_org')::uuid, role = 'sales'
where id in (current_setting('qa.m_sales')::uuid, current_setting('qa.m_other')::uuid);

-- ─── 1. Mencionarse a uno mismo ───────────────────────────────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_sales'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.m_org')::uuid, 'Cliente', 'Notas', 'cliente.notas@example.invalid', '3001234567', current_setting('qa.m_sales')::uuid);
insert into public.activities(organization_id, activity_type, contact_id, body_html, created_by)
select current_setting('qa.m_org')::uuid, 'note', id,
  '<p>Llamar el lunes <span data-mention="' || current_setting('qa.m_sales') || '">@Asesor Uno</span></p>', current_setting('qa.m_sales')::uuid
from public.contacts where email = 'cliente.notas@example.invalid';
do $$
begin
  if not exists (select 1 from public.notifications where user_id = current_setting('qa.m_sales')::uuid
      and actor_id = current_setting('qa.m_sales')::uuid and kind = 'mention' and excerpt like 'Llamar el lunes%') then
    raise exception 'Mencionarse a uno mismo no generó la notificación';
  end if;
end;
$$;
reset role;

-- ─── 2. Editar notas: el autor y los administradores; nadie más ───────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_other'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  changed integer;
begin
  update public.activities set body_html = '<p>Cambio ajeno</p>' where organization_id = current_setting('qa.m_org')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Otro asesor editó una nota ajena'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_admin'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  changed integer;
begin
  -- El administrador corrige la nota y, de paso, menciona a otro asesor.
  update public.activities set body_html = '<p>Llamar el martes <span data-mention="' || current_setting('qa.m_other') || '">@Asesor Dos</span></p>'
  where organization_id = current_setting('qa.m_org')::uuid and activity_type = 'note';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'El administrador no pudo editar la nota'; end if;
end;
$$;
reset role;
do $$
begin
  if not exists (select 1 from public.notifications where user_id = current_setting('qa.m_other')::uuid
      and actor_id = current_setting('qa.m_admin')::uuid and kind = 'mention') then
    raise exception 'La mención agregada al editar no se atribuyó a quien editó';
  end if;
  if not exists (select 1 from public.activities where organization_id = current_setting('qa.m_org')::uuid
      and created_by = current_setting('qa.m_sales')::uuid and body_html like '%martes%') then
    raise exception 'La edición cambió el autor o no se guardó';
  end if;
end;
$$;

-- ─── 3. Recordatorio de citas un día antes ────────────────────────────────────
insert into public.task_types(organization_id, name, position, created_by)
values (current_setting('qa.m_org')::uuid, 'Cita presencial', 10, current_setting('qa.m_admin')::uuid);
-- Creadas hace dos días (como postgres para fijar created_at).
insert into public.tasks(organization_id, title, task_type_id, due_at, created_at, created_by)
select current_setting('qa.m_org')::uuid, t.title, (select id from public.task_types where organization_id = current_setting('qa.m_org')::uuid and name = t.type_name),
  now() + t.due, now() - t.age, current_setting('qa.m_admin')::uuid
from (values
  ('Cita mañana', 'Cita presencial', interval '20 hours', interval '2 days'),
  ('Reunión mañana', 'Reunión', interval '23 hours', interval '2 days'),
  ('Llamada mañana', 'Llamada', interval '20 hours', interval '2 days'),
  ('Cita en una semana', 'Cita presencial', interval '7 days', interval '2 days'),
  ('Cita creada hoy', 'Cita presencial', interval '20 hours', interval '1 hour'),
  ('Cita en 30 minutos', 'Cita presencial', interval '30 minutes', interval '2 days')
) as t(title, type_name, due, age);
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.m_org')::uuid, t.id, current_setting('qa.m_sales')::uuid, current_setting('qa.m_admin')::uuid
from public.tasks t where t.organization_id = current_setting('qa.m_org')::uuid;
insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
select current_setting('qa.m_org')::uuid, t.id, c.id, current_setting('qa.m_admin')::uuid
from public.tasks t, public.contacts c
where t.organization_id = current_setting('qa.m_org')::uuid and t.title = 'Cita mañana' and c.email = 'cliente.notas@example.invalid';

create function pg_temp.reminders(p_kind text) returns bigint language sql as $$
  select case p_kind
    when 'email' then (select count(*) from public.task_notifications where kind = 'day_before' and organization_id = current_setting('qa.m_org')::uuid)
    else (select count(*) from public.notifications where kind = 'task_reminder' and organization_id = current_setting('qa.m_org')::uuid)
  end
$$;

do $$
begin
  perform oblicua_private.enqueue_appointment_reminders();
  -- Solo «Cita mañana» (tipo con «cita») y «Reunión mañana» (tipo base de reunión).
  if pg_temp.reminders('email') <> 2 or pg_temp.reminders('bell') <> 2 then
    raise exception 'Se esperaban 2 recordatorios (correo y campana) y hubo % y %', pg_temp.reminders('email'), pg_temp.reminders('bell');
  end if;
  if exists (select 1 from public.notifications n join public.tasks t on t.id = n.task_id
      where n.organization_id = current_setting('qa.m_org')::uuid and n.kind = 'task_reminder'
        and t.title not in ('Cita mañana', 'Reunión mañana')) then
    raise exception 'Recordatorio para una tarea que no corresponde';
  end if;
  -- Llega al responsable, enlaza al contacto de la cita y muestra el título.
  if not exists (select 1 from public.notifications n join public.tasks t on t.id = n.task_id
      where t.title = 'Cita mañana' and n.user_id = current_setting('qa.m_sales')::uuid
        and n.object_type = 'contact' and n.object_id is not null and n.excerpt like 'Cita mañana · %') then
    raise exception 'El recordatorio no quedó con responsable, contacto y título';
  end if;
  -- El cron corre cada 5 minutos: no se repite.
  perform oblicua_private.enqueue_appointment_reminders();
  if pg_temp.reminders('email') <> 2 or pg_temp.reminders('bell') <> 2 then raise exception 'Se repitió el recordatorio'; end if;
  -- Reprogramar genera un recordatorio para la nueva fecha.
  update public.tasks set due_at = now() + interval '22 hours' where title = 'Cita mañana' and organization_id = current_setting('qa.m_org')::uuid;
  perform oblicua_private.enqueue_appointment_reminders();
  if pg_temp.reminders('email') <> 3 or pg_temp.reminders('bell') <> 3 then raise exception 'La nueva fecha no generó recordatorio'; end if;
end;
$$;

-- El responsable ve su recordatorio en la campana; otro asesor no.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_sales'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.notifications where kind = 'task_reminder') <> 3 then raise exception 'El responsable no ve sus recordatorios'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.m_other'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.notifications where kind = 'task_reminder') then raise exception 'Otro usuario ve recordatorios ajenos'; end if;
end;
$$;
reset role;

select 'PASS: mencionarse a uno mismo, edición de notas y recordatorio de citas' as result;
rollback;
