begin;
select set_config('qa.d_a', gen_random_uuid()::text, true);
select set_config('qa.d_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.d_a')::uuid, current_setting('qa.d_a') || '@example.invalid', '{"first_name":"Negocios","last_name":"A","job_title":"Ventas","organization_name":"QA Negocios A","organization_nit":"999990000000801"}'),
  (current_setting('qa.d_b')::uuid, current_setting('qa.d_b') || '@example.invalid', '{"first_name":"Negocios","last_name":"B","job_title":"Ventas","organization_name":"QA Negocios B","organization_nit":"999990000000802"}');
select set_config('qa.d_org', (select organization_id::text from public.profiles where id = current_setting('qa.d_a')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.d_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.d_org')::uuid, 'Ventas', current_setting('qa.d_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.d_org')::uuid, p.id, s.name, s.pos, s.outcome, current_setting('qa.d_a')::uuid
from public.pipelines p, (values ('Calificado', 0, 'open'), ('Ganado', 1, 'won')) as s(name, pos, outcome) where p.name = 'Ventas';
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.d_org')::uuid, 'Soporte', current_setting('qa.d_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, created_by)
select current_setting('qa.d_org')::uuid, id, 'Abierto', current_setting('qa.d_a')::uuid from public.pipelines where name = 'Soporte';
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.d_org')::uuid, 'Portal', 15000000, s.pipeline_id, s.id, current_setting('qa.d_a')::uuid
from public.pipeline_stages s where s.name = 'Calificado';
insert into public.activities(organization_id, activity_type, deal_id, body_html, created_by)
select current_setting('qa.d_org')::uuid, 'note', id, 'nota negocio', current_setting('qa.d_a')::uuid from public.deals where name = 'Portal';
do $$
begin
  if (select owner_id from public.deals where name = 'Portal') <> current_setting('qa.d_a')::uuid then raise exception 'Propietario por defecto inesperado'; end if;
  if (select last_activity_at from public.deals where name = 'Portal') is null then raise exception 'No se actualizó la última actividad'; end if;
  -- Etapa de otro pipeline: no permitido.
  begin
    update public.deals set stage_id = (select id from public.pipeline_stages where name = 'Abierto') where name = 'Portal';
    raise exception 'Se aceptó una etapa de otro pipeline';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se aceptó una etapa de otro pipeline' then raise; end if;
  end;
  -- Mover entre etapas del mismo pipeline.
  update public.deals set stage_id = (select id from public.pipeline_stages where name = 'Ganado') where name = 'Portal';
  -- Valor negativo: no permitido.
  begin
    update public.deals set amount = -1 where name = 'Portal';
    raise exception 'Se aceptó un valor negativo';
  exception when check_violation then null;
  end;
  -- No se archiva una etapa ni un pipeline con negocios.
  begin
    update public.pipeline_stages set deleted_at = now(), deleted_by = current_setting('qa.d_a')::uuid where name = 'Ganado';
    raise exception 'Se archivó una etapa en uso';
  exception when raise_exception then
    if sqlerrm = 'Se archivó una etapa en uso' then raise; end if;
  end;
  begin
    update public.pipelines set deleted_at = now(), deleted_by = current_setting('qa.d_a')::uuid where name = 'Ventas';
    raise exception 'Se archivó un pipeline en uso';
  exception when raise_exception then
    if sqlerrm = 'Se archivó un pipeline en uso' then raise; end if;
  end;
  -- Propietario de otra cuenta: no permitido.
  begin
    update public.deals set owner_id = current_setting('qa.d_b')::uuid where name = 'Portal';
    raise exception 'Se aceptó un propietario ajeno';
  exception when foreign_key_violation or raise_exception then
    if sqlerrm = 'Se aceptó un propietario ajeno' then raise; end if;
  end;
  begin
    delete from public.deals;
    raise exception 'Se permitió hard delete';
  exception when insufficient_privilege then null;
  end;
  -- Archivar pipeline sin negocios sí se permite.
  update public.pipelines set deleted_at = now(), deleted_by = current_setting('qa.d_a')::uuid where name = 'Soporte';
end;
$$;
reset role;
-- Un usuario no superadministrador no configura pipelines.
update public.profiles set role = 'sales' where id = current_setting('qa.d_a')::uuid;
set local role authenticated;
do $$
begin
  begin
    insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.d_org')::uuid, 'Otro', current_setting('qa.d_a')::uuid);
    raise exception 'Un usuario de ventas creó un pipeline';
  exception when insufficient_privilege then null;
  end;
  insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
  select current_setting('qa.d_org')::uuid, 'Por ventas', 1, s.pipeline_id, s.id, current_setting('qa.d_a')::uuid
  from public.pipeline_stages s where s.name = 'Calificado';
end;
$$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.d_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.deals) or exists (select 1 from public.pipelines) then raise exception 'Se leyeron datos de otra cuenta'; end if;
end;
$$;
reset role;
select 'PASS: pipelines, etapas, negocios, permisos, notas y aislamiento' as result;
rollback;
