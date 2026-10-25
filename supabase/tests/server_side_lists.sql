begin;
select set_config('qa.l_a', gen_random_uuid()::text, true);
select set_config('qa.l_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.l_a')::uuid, current_setting('qa.l_a') || '@example.invalid', '{"first_name":"Listas","last_name":"A","job_title":"Ventas","organization_name":"QA Listas A","organization_nit":"999990000001101"}'),
  (current_setting('qa.l_b')::uuid, current_setting('qa.l_b') || '@example.invalid', '{"first_name":"Listas","last_name":"B","job_title":"Ventas","organization_name":"QA Listas B","organization_nit":"999990000001102"}');
select set_config('qa.l_org', (select organization_id::text from public.profiles where id = current_setting('qa.l_a')::uuid), true);
select set_config('qa.l_org_b', (select organization_id::text from public.profiles where id = current_setting('qa.l_b')::uuid), true);

-- Un contacto de la otra empresa: nunca debe aparecer.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.l_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.l_org_b')::uuid, 'Clara', 'Ajena', 'clara@gmail.com', '3000000000', current_setting('qa.l_b')::uuid);
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.l_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- 60 contactos con correo gratuito (sin empresa automática).
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
select current_setting('qa.l_org')::uuid, 'Persona', lpad(n::text, 3, '0'), 'persona' || n || '@gmail.com', '300' || n, current_setting('qa.l_a')::uuid
from generate_series(1, 60) n;
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.l_org')::uuid, 'Clínica', 'Ñandú', 'clinica@gmail.com', '3009999999', current_setting('qa.l_a')::uuid);
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by)
values (current_setting('qa.l_org')::uuid, 'contact', 'segmento', 'Segmento', 'select', array['A', 'B'], current_setting('qa.l_a')::uuid);
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select current_setting('qa.l_org')::uuid, c.id, f.id, case when c.last_name <= '010' then 'A' else 'B' end, current_setting('qa.l_a')::uuid
from public.contacts c, public.custom_fields f
where f.field_key = 'segmento' and c.first_name = 'Persona' and c.last_name <= '020';

insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.l_org')::uuid, 'Ventas', current_setting('qa.l_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.l_org')::uuid, p.id, s.name, s.pos, s.outcome, current_setting('qa.l_a')::uuid
from public.pipelines p, (values ('Abierto', 0, 'open'), ('Ganado', 1, 'won')) as s(name, pos, outcome);
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.l_org')::uuid, 'Negocio ' || n, n * 1000, s.pipeline_id, s.id, current_setting('qa.l_a')::uuid
from public.pipeline_stages s, generate_series(1, 3) n where s.name = 'Abierto';
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, created_by)
select current_setting('qa.l_org')::uuid, 'Cerrado', 50000, s.pipeline_id, s.id, current_setting('qa.l_a')::uuid
from public.pipeline_stages s where s.name = 'Ganado';

do $$
declare
  v_total bigint;
  v_rows integer;
  v_first uuid;
begin
  -- Página de 50 con el total de la empresa (sin la otra).
  select count(*), max(total) into v_rows, v_total from public.list_records('contact');
  if v_rows <> 50 or v_total <> 61 then raise exception 'Página o total inesperados: % filas, total %', v_rows, v_total; end if;
  select count(*) into v_rows from public.list_records('contact', p_offset => 50);
  if v_rows <> 11 then raise exception 'La segunda página trajo % filas', v_rows; end if;
  -- Búsqueda sin tildes ni mayúsculas.
  select count(*) into v_rows from public.list_records('contact', 'clinica nandu');
  if v_rows <> 1 then raise exception 'La búsqueda sin tildes no encontró el contacto'; end if;
  select count(*) into v_rows from public.list_records('contact', 'Clara');
  if v_rows <> 0 then raise exception 'Se listó un contacto de otra empresa'; end if;
  -- Orden por nombre ascendente.
  select id into v_first from public.list_records('contact', p_sort => 'name', p_desc => false) limit 1;
  if (select first_name from public.contacts where id = v_first) <> 'Clínica' then raise exception 'Orden por nombre inesperado'; end if;
  -- Filtros de campos: «Y» y «O».
  select max(total) into v_total from public.list_records('contact', p_all => jsonb_build_object((select id from public.custom_fields where field_key = 'segmento')::text, 'A'));
  if v_total <> 10 then raise exception 'Filtro Y inesperado: %', v_total; end if;
  select max(total) into v_total from public.list_records('contact', p_any => jsonb_build_object((select id from public.custom_fields where field_key = 'segmento')::text, 'B'));
  if v_total <> 10 then raise exception 'Filtro O inesperado: %', v_total; end if;
  -- Columna del tablero y resumen por etapa.
  select max(total) into v_total from public.list_records('deal', p_stage => (select id from public.pipeline_stages where name = 'Abierto'));
  if v_total <> 3 then raise exception 'Negocios por etapa inesperados: %', v_total; end if;
  if (select amount from public.deal_stage_summary() where stage_id = (select id from public.pipeline_stages where name = 'Abierto')) <> 6000 then
    raise exception 'Resumen por etapa inesperado';
  end if;
  if (select count(*) from public.deal_stage_summary(p_search => 'cerrado')) <> 1 then raise exception 'El resumen no aplicó la búsqueda'; end if;
  -- Orden desconocido: no falla, ordena por creación.
  perform * from public.list_records('company', p_sort => 'drop table');
end;
$$;
reset role;
select 'PASS: listas paginadas, búsqueda, filtros, orden y resumen por etapa' as result;
rollback;
