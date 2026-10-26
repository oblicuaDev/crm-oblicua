begin;
select set_config('qa.t_a', gen_random_uuid()::text, true);
select set_config('qa.t_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.t_a')::uuid, current_setting('qa.t_a') || '@example.invalid', '{"first_name":"Tareas","last_name":"A","job_title":"Ventas","organization_name":"QA Tareas A","organization_nit":"999990000001601"}'),
  (current_setting('qa.t_b')::uuid, current_setting('qa.t_b') || '@example.invalid', '{"first_name":"Tareas","last_name":"B","job_title":"Ventas","organization_name":"QA Tareas B","organization_nit":"999990000001602"}');
select set_config('qa.t_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.t_a')::uuid), true);
select set_config('qa.t_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.t_b')::uuid), true);

-- Cada cuenta nueva recibe los tres tipos base.
do $$
begin
  if (select array_agg(system_key order by position) from public.task_types
      where organization_id = current_setting('qa.t_org_a')::uuid) is distinct from array['call', 'email', 'meeting'] then
    raise exception 'La cuenta nueva no recibió los tipos base';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.t_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- El superadministrador agrega un tipo personalizado.
insert into public.task_types(organization_id, name, position, created_by)
values (current_setting('qa.t_org_a')::uuid, 'Visita', 3, current_setting('qa.t_a')::uuid);
insert into public.tasks(organization_id, title, task_type_id, created_by)
select current_setting('qa.t_org_a')::uuid, 'Llamar a Ana', id, current_setting('qa.t_a')::uuid
from public.task_types where system_key = 'call';
insert into public.tasks(organization_id, title, task_type_id, created_by)
select current_setting('qa.t_org_a')::uuid, 'Visitar planta', id, current_setting('qa.t_a')::uuid
from public.task_types where name = 'Visita';
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.t_org_a')::uuid, id, current_setting('qa.t_a')::uuid, current_setting('qa.t_a')::uuid
from public.tasks where title = 'Llamar a Ana';
do $$
begin
  if (select count(*) from public.task_types) <> 4 then raise exception 'Tipos inesperados en la cuenta A'; end if;
  -- Los tipos base no se renombran ni se archivan.
  begin
    update public.task_types set name = 'Llamadas' where system_key = 'call';
    raise exception 'Se renombró un tipo base';
  exception when raise_exception then
    if sqlerrm = 'Se renombró un tipo base' then raise; end if;
  end;
  begin
    update public.task_types set deleted_at = now(), deleted_by = current_setting('qa.t_a')::uuid where system_key = 'email';
    raise exception 'Se archivó un tipo base';
  exception when check_violation then null;
  end;
  -- El cliente no crea tipos base.
  begin
    insert into public.task_types(organization_id, name, system_key, created_by)
    values (current_setting('qa.t_org_a')::uuid, 'Otra llamada', 'call', current_setting('qa.t_a')::uuid);
    raise exception 'Se creó un tipo base desde el cliente';
  exception when insufficient_privilege or unique_violation then null;
  end;
  -- Un tipo con tareas activas no se archiva.
  begin
    update public.task_types set deleted_at = now(), deleted_by = current_setting('qa.t_a')::uuid where name = 'Visita';
    raise exception 'Se archivó un tipo en uso';
  exception when raise_exception then
    if sqlerrm = 'Se archivó un tipo en uso' then raise; end if;
  end;
  -- El progreso no se escribe desde el cliente.
  begin
    update public.tasks set progress = 100 where title = 'Llamar a Ana';
    raise exception 'Se escribió el progreso a mano';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.tasks;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.task_assignees;
    raise exception 'Se permitió hard delete de responsables';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Asociaciones: la tarea se vincula a contactos, empresas y negocios activos de la cuenta.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by) values
  (current_setting('qa.t_org_a')::uuid, 'Ana', 'Tarea', 'ana.tarea@example.invalid', '3001234567', current_setting('qa.t_a')::uuid),
  (current_setting('qa.t_org_a')::uuid, 'Archivado', 'Tarea', 'archivado.tarea@example.invalid', '3001234567', current_setting('qa.t_a')::uuid);
insert into public.companies(organization_id, name, domain, created_by)
values (current_setting('qa.t_org_a')::uuid, 'Tareas A', 'tareas-a.example.com', current_setting('qa.t_a')::uuid);
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.t_org_a')::uuid, 'Ventas', current_setting('qa.t_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, created_by)
select current_setting('qa.t_org_a')::uuid, id, 'Abierto', current_setting('qa.t_a')::uuid from public.pipelines where name = 'Ventas';
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.t_org_a')::uuid, 'Portal', 1, s.pipeline_id, s.id, current_setting('qa.t_a')::uuid
from public.pipeline_stages s where s.name = 'Abierto';
-- Archivar contactos aún no está habilitado para el cliente: se archiva como postgres.
reset role;
select set_config('qa.t_archived_a', (select id::text from public.contacts where email = 'archivado.tarea@example.invalid'), true);
update public.contacts set deleted_at = now(), deleted_by = current_setting('qa.t_a')::uuid where email = 'archivado.tarea@example.invalid';
set local role authenticated;
do $$
declare
  task uuid := (select id from public.tasks where title = 'Llamar a Ana');
begin
  insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
  select current_setting('qa.t_org_a')::uuid, task, id, current_setting('qa.t_a')::uuid from public.contacts where email = 'ana.tarea@example.invalid';
  insert into public.task_companies(organization_id, task_id, company_id, created_by)
  select current_setting('qa.t_org_a')::uuid, task, id, current_setting('qa.t_a')::uuid from public.companies where domain = 'tareas-a.example.com';
  insert into public.task_deals(organization_id, task_id, deal_id, created_by)
  select current_setting('qa.t_org_a')::uuid, task, id, current_setting('qa.t_a')::uuid from public.deals where name = 'Portal';
  if (select count(*) from public.task_contacts where task_id = task) <> 1
    or (select count(*) from public.task_companies where task_id = task) <> 1
    or (select count(*) from public.task_deals where task_id = task) <> 1 then
    raise exception 'No quedaron las asociaciones de la tarea';
  end if;
  -- Un par activo por tarea y registro.
  begin
    insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
    select current_setting('qa.t_org_a')::uuid, task, id, current_setting('qa.t_a')::uuid from public.contacts where email = 'ana.tarea@example.invalid';
    raise exception 'Se duplicó una asociación';
  exception when unique_violation then null;
  end;
  -- Quitar la asociación es borrado lógico; luego se puede volver a asociar.
  update public.task_deals set deleted_at = now(), deleted_by = current_setting('qa.t_a')::uuid where task_id = task;
  insert into public.task_deals(organization_id, task_id, deal_id, created_by)
  select current_setting('qa.t_org_a')::uuid, task, id, current_setting('qa.t_a')::uuid from public.deals where name = 'Portal';
  if (select count(*) from public.task_deals where task_id = task and deleted_at is null) <> 1 then
    raise exception 'No se pudo volver a asociar el negocio';
  end if;
  -- Un registro archivado no se asocia.
  begin
    insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
    values (current_setting('qa.t_org_a')::uuid, task, current_setting('qa.t_archived_a')::uuid, current_setting('qa.t_a')::uuid);
    raise exception 'Se asoció un contacto archivado';
  exception when raise_exception then
    if sqlerrm = 'Se asoció un contacto archivado' then raise; end if;
  end;
  begin
    delete from public.task_contacts;
    raise exception 'Se permitió hard delete de asociaciones';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select set_config('qa.t_contact_a', (select id::text from public.contacts where email = 'ana.tarea@example.invalid'), true);
select set_config('qa.t_type_a', (select id::text from public.task_types
  where organization_id = current_setting('qa.t_org_a')::uuid and system_key = 'call'), true);
select set_config('qa.t_task_a', (select id::text from public.tasks where title = 'Llamar a Ana'), true);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.t_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  -- B no ve nada de A y solo ve sus propios tipos base.
  if exists (select 1 from public.tasks) or exists (select 1 from public.task_assignees)
    or exists (select 1 from public.task_contacts) or exists (select 1 from public.task_companies)
    or exists (select 1 from public.task_deals) then
    raise exception 'Se leyeron tareas de otra cuenta';
  end if;
  if exists (select 1 from public.task_types where organization_id <> current_setting('qa.t_org_b')::uuid)
    or (select count(*) from public.task_types) <> 3 then
    raise exception 'Se leyeron tipos de otra cuenta';
  end if;
  -- B no escribe en A: ni la tarea ni sus responsables.
  update public.tasks set title = 'Hackeada' where id = current_setting('qa.t_task_a')::uuid;
  if found then raise exception 'Se editó una tarea de otra cuenta'; end if;
  begin
    insert into public.tasks(organization_id, title, task_type_id, created_by)
    select current_setting('qa.t_org_a')::uuid, 'Intrusa', id, current_setting('qa.t_b')::uuid
    from public.task_types where system_key = 'call';
    raise exception 'Se creó una tarea en otra cuenta';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  -- Ni con el tipo de A dentro de su propia cuenta (FK compuesta).
  begin
    insert into public.tasks(organization_id, title, task_type_id, created_by)
    values (current_setting('qa.t_org_b')::uuid, 'Tipo ajeno', current_setting('qa.t_type_a')::uuid, current_setting('qa.t_b')::uuid);
    raise exception 'Se aceptó un tipo de otra cuenta';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se aceptó un tipo de otra cuenta' then raise; end if;
  end;
  -- Ni asignarse a una tarea de A.
  begin
    insert into public.task_assignees(organization_id, task_id, user_id, created_by)
    values (current_setting('qa.t_org_a')::uuid, current_setting('qa.t_task_a')::uuid, current_setting('qa.t_b')::uuid, current_setting('qa.t_b')::uuid);
    raise exception 'Se asignó en otra cuenta';
  exception when insufficient_privilege or foreign_key_violation or raise_exception then
    if sqlerrm = 'Se asignó en otra cuenta' then raise; end if;
  end;
  -- B no puede asignar a un usuario de A en su propia tarea.
  insert into public.tasks(organization_id, title, task_type_id, created_by)
  select current_setting('qa.t_org_b')::uuid, 'Tarea de B', id, current_setting('qa.t_b')::uuid
  from public.task_types where system_key = 'email';
  begin
    insert into public.task_assignees(organization_id, task_id, user_id, created_by)
    select current_setting('qa.t_org_b')::uuid, id, current_setting('qa.t_a')::uuid, current_setting('qa.t_b')::uuid
    from public.tasks where title = 'Tarea de B';
    raise exception 'Se asignó un usuario de otra cuenta';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se asignó un usuario de otra cuenta' then raise; end if;
  end;
  -- Ni asociar su tarea a un contacto de A, ni asociar la tarea de A.
  begin
    insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
    select current_setting('qa.t_org_b')::uuid, id, current_setting('qa.t_contact_a')::uuid, current_setting('qa.t_b')::uuid
    from public.tasks where title = 'Tarea de B';
    raise exception 'Se asoció un contacto de otra cuenta';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se asoció un contacto de otra cuenta' then raise; end if;
  end;
  begin
    insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
    values (current_setting('qa.t_org_a')::uuid, current_setting('qa.t_task_a')::uuid, current_setting('qa.t_contact_a')::uuid, current_setting('qa.t_b')::uuid);
    raise exception 'Se asoció en otra cuenta';
  exception when insufficient_privilege or raise_exception then
    if sqlerrm = 'Se asoció en otra cuenta' then raise; end if;
  end;
  update public.task_contacts set deleted_at = now(), deleted_by = current_setting('qa.t_b')::uuid;
  if found then raise exception 'Se quitó una asociación de otra cuenta'; end if;
end;
$$;
reset role;

-- Las filas de A siguen intactas.
do $$
begin
  if (select title from public.tasks where id = current_setting('qa.t_task_a')::uuid) <> 'Llamar a Ana'
    or (select count(*) from public.task_assignees where task_id = current_setting('qa.t_task_a')::uuid) <> 1
    or (select count(*) from public.task_contacts where task_id = current_setting('qa.t_task_a')::uuid and deleted_at is null) <> 1 then
    raise exception 'B modificó una tarea de A';
  end if;
end;
$$;

-- Un usuario de ventas no configura tipos.
update public.profiles set role = 'sales' where id = current_setting('qa.t_a')::uuid;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.t_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    insert into public.task_types(organization_id, name, created_by)
    values (current_setting('qa.t_org_a')::uuid, 'Demo', current_setting('qa.t_a')::uuid);
    raise exception 'Un usuario de ventas creó un tipo';
  exception when insufficient_privilege then null;
  end;
  -- Archivar una tarea: queda visible solo para quien la archivó.
  update public.tasks set deleted_at = now(), deleted_by = current_setting('qa.t_a')::uuid where title = 'Visitar planta';
  if not exists (select 1 from public.tasks where title = 'Visitar planta' and deleted_at is not null) then
    raise exception 'Quien archivó no ve la tarea archivada';
  end if;
end;
$$;
reset role;
select 'PASS: tareas, tipos configurables, asociaciones, permisos y aislamiento por organization_id' as result;
rollback;
