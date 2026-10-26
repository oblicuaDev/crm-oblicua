begin;
select set_config('qa.p_1', gen_random_uuid()::text, true);
select set_config('qa.p_2', gen_random_uuid()::text, true);
select set_config('qa.p_3', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.p_1')::uuid, current_setting('qa.p_1') || '@example.invalid', '{"first_name":"Progreso","last_name":"Uno","job_title":"Ventas","organization_name":"QA Progreso 1","organization_nit":"999990000001701"}'),
  (current_setting('qa.p_2')::uuid, current_setting('qa.p_2') || '@example.invalid', '{"first_name":"Progreso","last_name":"Dos","job_title":"Ventas","organization_name":"QA Progreso 2","organization_nit":"999990000001702"}'),
  (current_setting('qa.p_3')::uuid, current_setting('qa.p_3') || '@example.invalid', '{"first_name":"Progreso","last_name":"Tres","job_title":"Ventas","organization_name":"QA Progreso 3","organization_nit":"999990000001703"}');
select set_config('qa.p_org', (select organization_id::text from public.profiles where id = current_setting('qa.p_1')::uuid), true);
-- Aún no hay invitaciones: se mueven los usuarios 2 y 3 a la cuenta del 1.
update public.profiles set organization_id = current_setting('qa.p_org')::uuid, role = 'sales'
where id in (current_setting('qa.p_2')::uuid, current_setting('qa.p_3')::uuid);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_1'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.tasks(organization_id, title, task_type_id, created_by)
select current_setting('qa.p_org')::uuid, t.title, (select id from public.task_types where system_key = 'meeting'), current_setting('qa.p_1')::uuid
from (values ('Sin responsables'), ('Tres responsables'), ('Dos responsables')) as t(title);
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.p_org')::uuid, (select id from public.tasks where title = 'Tres responsables'), u.id, current_setting('qa.p_1')::uuid
from (values (current_setting('qa.p_1')::uuid), (current_setting('qa.p_2')::uuid), (current_setting('qa.p_3')::uuid)) as u(id);
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.p_org')::uuid, (select id from public.tasks where title = 'Dos responsables'), u.id, current_setting('qa.p_1')::uuid
from (values (current_setting('qa.p_1')::uuid), (current_setting('qa.p_2')::uuid)) as u(id);
do $$
begin
  -- Sin responsables: el estado es manual y el progreso es 0 o 100.
  if (select progress from public.tasks where title = 'Sin responsables') <> 0 then raise exception 'Progreso inicial distinto de 0'; end if;
  update public.tasks set status = 'done' where title = 'Sin responsables';
  if (select progress from public.tasks where title = 'Sin responsables') <> 100 or (select completed_at from public.tasks where title = 'Sin responsables') is null then
    raise exception 'Terminar sin responsables no dejó 100 %%';
  end if;
  update public.tasks set status = 'todo' where title = 'Sin responsables';
  if (select progress from public.tasks where title = 'Sin responsables') <> 0 or (select completed_at from public.tasks where title = 'Sin responsables') is not null then
    raise exception 'Reabrir sin responsables no volvió a 0 %%';
  end if;

  if (select progress from public.tasks where title = 'Tres responsables') <> 0 or (select status from public.tasks where title = 'Tres responsables') <> 'todo' then
    raise exception 'Una tarea recién asignada no está en 0 %%';
  end if;
  -- Nadie marca la parte de otro.
  begin
    update public.task_assignees set is_completed = true
    where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = current_setting('qa.p_2')::uuid;
    raise exception 'Se completó la parte de otro usuario';
  exception when raise_exception then
    if sqlerrm = 'Se completó la parte de otro usuario' then raise; end if;
  end;
  begin
    insert into public.task_assignees(organization_id, task_id, user_id, is_completed, created_by)
    values (current_setting('qa.p_org')::uuid, (select id from public.tasks where title = 'Sin responsables'), current_setting('qa.p_2')::uuid, true, current_setting('qa.p_1')::uuid);
    raise exception 'Se asignó a otro usuario ya completado';
  exception when raise_exception then
    if sqlerrm = 'Se asignó a otro usuario ya completado' then raise; end if;
  end;
  -- La fecha de completitud la pone la base.
  begin
    update public.task_assignees set completed_at = now() where user_id = current_setting('qa.p_1')::uuid;
    raise exception 'Se escribió completed_at a mano';
  exception when insufficient_privilege then null;
  end;
  -- Con responsables, el estado no se cambia a mano.
  begin
    update public.tasks set status = 'done' where title = 'Tres responsables';
    raise exception 'Se terminó a mano una tarea con responsables';
  exception when raise_exception then
    if sqlerrm = 'Se terminó a mano una tarea con responsables' then raise; end if;
  end;

  update public.task_assignees set is_completed = true
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = auth.uid() and deleted_at is null;
  if (select progress from public.tasks where title = 'Tres responsables') <> 33.33 then raise exception 'Se esperaba 33.33 %% con 1 de 3'; end if;
  -- Marcar dos veces no suma dos veces.
  update public.task_assignees set is_completed = true
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = auth.uid() and deleted_at is null;
  if (select progress from public.tasks where title = 'Tres responsables') <> 33.33 then raise exception 'Marcar de nuevo cambió el progreso'; end if;
  if (select completed_at from public.task_assignees
      where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = current_setting('qa.p_1')::uuid) is null then
    raise exception 'La base no registró la fecha de completitud';
  end if;

  update public.task_assignees set is_completed = true
  where task_id = (select id from public.tasks where title = 'Dos responsables') and user_id = auth.uid() and deleted_at is null;
  if (select progress from public.tasks where title = 'Dos responsables') <> 50 then raise exception 'Se esperaba 50 %% con 1 de 2'; end if;
  -- Una parte completada no afecta otras tareas.
  if (select progress from public.tasks where title = 'Sin responsables') <> 0 then raise exception 'El progreso se cruzó entre tareas'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_2'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.task_assignees set is_completed = true
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = auth.uid() and deleted_at is null;
do $$
begin
  if (select progress from public.tasks where title = 'Tres responsables') <> 66.67 then raise exception 'Se esperaba 66.67 %% con 2 de 3'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_3'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.task_assignees set is_completed = true
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = auth.uid() and deleted_at is null;
do $$
begin
  if (select progress from public.tasks where title = 'Tres responsables') <> 100 or (select status from public.tasks where title = 'Tres responsables') <> 'done'
    or (select completed_at from public.tasks where title = 'Tres responsables') is null then
    raise exception 'Con 3 de 3 la tarea debe quedar terminada al 100 %%';
  end if;
  -- Desmarcar reabre la tarea.
  update public.task_assignees set is_completed = false
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = auth.uid() and deleted_at is null;
  if (select progress from public.tasks where title = 'Tres responsables') <> 66.67 or (select status from public.tasks where title = 'Tres responsables') <> 'todo'
    or (select completed_at from public.tasks where title = 'Tres responsables') is not null then
    raise exception 'Desmarcar no reabrió la tarea';
  end if;
  -- Quitar al único pendiente: 2 de 2.
  update public.task_assignees set deleted_at = now(), deleted_by = current_setting('qa.p_3')::uuid
  where task_id = (select id from public.tasks where title = 'Tres responsables') and user_id = current_setting('qa.p_3')::uuid;
  if (select progress from public.tasks where title = 'Tres responsables') <> 100 or (select status from public.tasks where title = 'Tres responsables') <> 'done' then
    raise exception 'Quitar un responsable pendiente no recalculó el progreso';
  end if;
  -- Volver a asignarlo: 2 de 3 y la tarea se reabre.
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  values (current_setting('qa.p_org')::uuid, (select id from public.tasks where title = 'Tres responsables'), current_setting('qa.p_3')::uuid, current_setting('qa.p_3')::uuid);
  if (select progress from public.tasks where title = 'Tres responsables') <> 66.67 or (select status from public.tasks where title = 'Tres responsables') <> 'todo' then
    raise exception 'Agregar un responsable no recalculó el progreso';
  end if;
  -- El mismo usuario no queda asignado dos veces.
  begin
    insert into public.task_assignees(organization_id, task_id, user_id, created_by)
    values (current_setting('qa.p_org')::uuid, (select id from public.tasks where title = 'Tres responsables'), current_setting('qa.p_3')::uuid, current_setting('qa.p_3')::uuid);
    raise exception 'Se duplicó un responsable';
  exception when unique_violation then null;
  end;
  -- La tarea archivada no recibe cambios de responsables.
  update public.tasks set deleted_at = now(), deleted_by = current_setting('qa.p_3')::uuid where title = 'Dos responsables';
  begin
    insert into public.task_assignees(organization_id, task_id, user_id, created_by)
    select current_setting('qa.p_org')::uuid, id, current_setting('qa.p_3')::uuid, current_setting('qa.p_3')::uuid
    from public.tasks where title = 'Dos responsables';
    raise exception 'Se asignó en una tarea archivada';
  exception when raise_exception then
    if sqlerrm = 'Se asignó en una tarea archivada' then raise; end if;
  end;
end;
$$;
reset role;
select 'PASS: progreso de tareas repartido entre responsables' as result;
rollback;
