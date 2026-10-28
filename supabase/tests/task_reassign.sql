begin;
-- Lo que hace el formulario de tareas con los responsables: crear con el creador,
-- agregar varios, quitar al creador y reasignar. Ninguna política ni trigger debe bloquearlo.
select set_config('qa.r_1', gen_random_uuid()::text, true);
select set_config('qa.r_2', gen_random_uuid()::text, true);
select set_config('qa.r_3', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.r_1')::uuid, current_setting('qa.r_1') || '@example.invalid', '{"first_name":"Reasignar","last_name":"Uno","job_title":"Ventas","organization_name":"QA Reasignar 1","organization_nit":"999990000002001"}'),
  (current_setting('qa.r_2')::uuid, current_setting('qa.r_2') || '@example.invalid', '{"first_name":"Reasignar","last_name":"Dos","job_title":"Ventas","organization_name":"QA Reasignar 2","organization_nit":"999990000002002"}'),
  (current_setting('qa.r_3')::uuid, current_setting('qa.r_3') || '@example.invalid', '{"first_name":"Reasignar","last_name":"Tres","job_title":"Ventas","organization_name":"QA Reasignar 3","organization_nit":"999990000002003"}');
select set_config('qa.r_org', (select organization_id::text from public.profiles where id = current_setting('qa.r_1')::uuid), true);
update public.profiles set organization_id = current_setting('qa.r_org')::uuid, role = 'sales'
where id in (current_setting('qa.r_2')::uuid, current_setting('qa.r_3')::uuid);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_1'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.tasks(organization_id, title, task_type_id, created_by)
select current_setting('qa.r_org')::uuid, 'Reasignable', id, current_setting('qa.r_1')::uuid from public.task_types where system_key = 'email';
-- Creación: el creador como responsable por defecto (como el formulario).
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
values (current_setting('qa.r_org')::uuid, (select id from public.tasks where title = 'Reasignable'), current_setting('qa.r_1')::uuid, current_setting('qa.r_1')::uuid);
do $$
declare
  v_task uuid := (select id from public.tasks where title = 'Reasignable');
begin
  -- Edición 1: agregar a los otros dos en una sola sentencia.
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  select current_setting('qa.r_org')::uuid, v_task, u.id, current_setting('qa.r_1')::uuid
  from (values (current_setting('qa.r_2')::uuid), (current_setting('qa.r_3')::uuid)) as u(id);
  if (select count(*) from public.task_assignees where task_id = v_task and deleted_at is null) <> 3 then
    raise exception 'No quedaron los tres responsables';
  end if;
  -- Edición 2: quitar al creador (borrado lógico, como archiveAssignees).
  update public.task_assignees set deleted_at = now(), deleted_by = current_setting('qa.r_1')::uuid
  where task_id = v_task and user_id in (current_setting('qa.r_1')::uuid) and deleted_at is null;
  if not found then raise exception 'No se pudo quitar al creador'; end if;
  if (select array_agg(user_id order by user_id) from public.task_assignees where task_id = v_task and deleted_at is null)
      <> (select array_agg(id order by id) from (values (current_setting('qa.r_2')::uuid), (current_setting('qa.r_3')::uuid)) as u(id)) then
    raise exception 'Quedaron responsables inesperados';
  end if;
  -- Edición 3: reasignar quitando a dos y volviendo a agregar al creador.
  update public.task_assignees set deleted_at = now(), deleted_by = current_setting('qa.r_1')::uuid
  where task_id = v_task and user_id in (current_setting('qa.r_2')::uuid, current_setting('qa.r_3')::uuid) and deleted_at is null;
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  values (current_setting('qa.r_org')::uuid, v_task, current_setting('qa.r_1')::uuid, current_setting('qa.r_1')::uuid);
  if (select count(*) from public.task_assignees where task_id = v_task and deleted_at is null) <> 1
    or (select progress from public.tasks where id = v_task) <> 0 then
    raise exception 'La reasignación no dejó un solo responsable al 0 %%';
  end if;
end;
$$;
reset role;

-- Un usuario sin rol de creador (ventas) también reasigna.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_2'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_task uuid := (select id from public.tasks where title = 'Reasignable');
begin
  update public.task_assignees set deleted_at = now(), deleted_by = current_setting('qa.r_2')::uuid
  where task_id = v_task and user_id = current_setting('qa.r_1')::uuid and deleted_at is null;
  if not found then raise exception 'Otro miembro no pudo quitar al responsable'; end if;
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  values (current_setting('qa.r_org')::uuid, v_task, current_setting('qa.r_3')::uuid, current_setting('qa.r_2')::uuid);
end;
$$;
reset role;
select 'PASS: responsables múltiples, quitar al creador y reasignar' as result;
rollback;
