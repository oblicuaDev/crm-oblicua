begin;
-- get_sales_reports y get_invoice_reports (20261111100000): campos
-- personalizados tipados, base de fecha (creación / cierre, emisión / pago),
-- zona horaria, todos los asesores de la cuenta visibles, páginas y aislamiento
-- entre cuentas.
-- Fechas de la sesión en UTC: los límites no dependen de la zona del servidor.
set local timezone = 'UTC';
select set_config('qa.r_a', gen_random_uuid()::text, true);
select set_config('qa.r_b', gen_random_uuid()::text, true);
select set_config('qa.r_c', gen_random_uuid()::text, true);
select set_config('qa.r_x', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.r_a')::uuid, current_setting('qa.r_a') || '@example.invalid', '{"first_name":"Informe","last_name":"A","job_title":"Gerente","organization_name":"QA Informes","organization_nit":"999990000002201"}'),
  (current_setting('qa.r_b')::uuid, current_setting('qa.r_b') || '@example.invalid', '{"first_name":"Informe","last_name":"B","job_title":"Asesor","organization_name":"QA Informes B","organization_nit":"999990000002202"}'),
  (current_setting('qa.r_c')::uuid, current_setting('qa.r_c') || '@example.invalid', '{"first_name":"Informe","last_name":"C","job_title":"Asesor","organization_name":"QA Informes C","organization_nit":"999990000002204"}'),
  (current_setting('qa.r_x')::uuid, current_setting('qa.r_x') || '@example.invalid', '{"first_name":"Informe","last_name":"X","job_title":"Ventas","organization_name":"QA Informes X","organization_nit":"999990000002203"}');
select set_config('qa.r_org', (select organization_id::text from public.profiles where id = current_setting('qa.r_a')::uuid), true);
select set_config('qa.r_org_x', (select organization_id::text from public.profiles where id = current_setting('qa.r_x')::uuid), true);
-- B y C son asesores (sales) de la cuenta de A.
update public.profiles set organization_id = current_setting('qa.r_org')::uuid, role = 'sales'
where id in (current_setting('qa.r_b')::uuid, current_setting('qa.r_c')::uuid);

-- Configuración de la cuenta como superadministrador A (pasa la RLS: created_by = sub y su cuenta).
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.pipelines(organization_id, name, created_by) values (current_setting('qa.r_org')::uuid, 'Cotizaciones', current_setting('qa.r_a')::uuid);
insert into public.pipeline_stages(organization_id, pipeline_id, name, position, outcome, created_by)
select current_setting('qa.r_org')::uuid, p.id, s.name, s.pos, s.outcome, current_setting('qa.r_a')::uuid
from public.pipelines p, (values ('Enviada', 0, 'open'), ('Facturada', 1, 'won')) as s(name, pos, outcome)
where p.organization_id = current_setting('qa.r_org')::uuid;
insert into public.custom_fields(organization_id, object_type, field_key, label, field_type, options, created_by) values
  (current_setting('qa.r_org')::uuid, 'deal', 'numero_factura', 'Número de factura', 'digits', '{}', current_setting('qa.r_a')::uuid),
  (current_setting('qa.r_org')::uuid, 'deal', 'comision_pct', 'Comisión %', 'number', '{}', current_setting('qa.r_a')::uuid),
  (current_setting('qa.r_org')::uuid, 'deal', 'pagado', 'Pagado', 'checkbox', '{}', current_setting('qa.r_a')::uuid),
  (current_setting('qa.r_org')::uuid, 'deal', 'canal', 'Canal', 'select', '{Web,Referido}', current_setting('qa.r_a')::uuid),
  (current_setting('qa.r_org')::uuid, 'deal', 'obsoleto', 'Obsoleto', 'text', '{}', current_setting('qa.r_a')::uuid);
insert into public.contacts(organization_id, first_name, last_name, email, phone, owner_id, created_by)
values (current_setting('qa.r_org')::uuid, 'Clara', 'Cliente', 'clara.informes@example.invalid', '3000000000', current_setting('qa.r_a')::uuid, current_setting('qa.r_a')::uuid);
insert into public.deals(organization_id, name, amount, pipeline_id, stage_id, owner_id, created_by)
select current_setting('qa.r_org')::uuid, d.name, d.amount, s.pipeline_id, s.id, d.owner::uuid, current_setting('qa.r_a')::uuid
from (values ('Factura A1', 1000, 'Facturada', current_setting('qa.r_a')),
             ('Cotización B1', 500, 'Enviada', current_setting('qa.r_b')),
             ('Factura B2', 2000, 'Facturada', current_setting('qa.r_b')),
             ('Negocio C', 300, 'Enviada', current_setting('qa.r_c')),
             ('Fin de mes', 9999, 'Facturada', current_setting('qa.r_a')),
             ('Archivado', 7777, 'Facturada', current_setting('qa.r_a'))) as d(name, amount, stage, owner)
join public.pipeline_stages s on s.organization_id = current_setting('qa.r_org')::uuid and s.name = d.stage;
-- created_by = sub y organization_id de su cuenta: los INSERT pasan deal_custom_values_insert.
insert into public.deal_custom_values(organization_id, deal_id, field_id, value, created_by)
select current_setting('qa.r_org')::uuid, d.id, f.id, v.value, current_setting('qa.r_a')::uuid
from (values ('Factura A1', 'numero_factura', '00123'), ('Factura A1', 'comision_pct', '10.5'), ('Factura A1', 'pagado', 'true'),
             ('Factura A1', 'canal', 'Web'), ('Factura A1', 'obsoleto', 'x'),
             ('Factura B2', 'numero_factura', '00124'), ('Factura B2', 'pagado', 'false'), ('Factura B2', 'comision_pct', ''),
             ('Cotización B1', 'canal', 'Referido')) as v(deal, field_key, value)
join public.deals d on d.organization_id = current_setting('qa.r_org')::uuid and d.name = v.deal
join public.custom_fields f on f.organization_id = current_setting('qa.r_org')::uuid and f.field_key = v.field_key;
-- Un campo archivado no aparece en custom_properties (el superadmin puede ver campos archivados).
update public.custom_fields set deleted_at = now(), deleted_by = current_setting('qa.r_a')::uuid
where organization_id = current_setting('qa.r_org')::uuid and field_key = 'obsoleto';
update public.deals set deleted_at = now(), deleted_by = current_setting('qa.r_a')::uuid
where organization_id = current_setting('qa.r_org')::uuid and name = 'Archivado';
reset role;

-- Un valor archivado tampoco. Se archiva como postgres: deal_custom_values_read
-- solo deja ver valores activos, y Postgres exige que la fila actualizada siga
-- siendo visible para quien la cambia (por eso fallaba con 42501 desde el cliente).
update public.deal_custom_values set deleted_at = now(), deleted_by = current_setting('qa.r_a')::uuid
where deal_id = (select id from public.deals where organization_id = current_setting('qa.r_org')::uuid and name = 'Cotización B1');
-- Fechas de creación (UTC). «Fin de mes» es el 30 de noviembre en Bogotá pero el 1 de diciembre en UTC.
update public.deals set created_at = case name
    when 'Factura A1' then '2026-11-01 12:00:00+00'::timestamptz
    when 'Cotización B1' then '2026-11-15 12:00:00+00'
    when 'Factura B2' then '2026-11-30 12:00:00+00'
    when 'Negocio C' then '2026-11-10 12:00:00+00'
    when 'Fin de mes' then '2026-12-01 03:00:00+00'
    else '2026-11-05 12:00:00+00' end
where organization_id = current_setting('qa.r_org')::uuid;

-- Facturas: borrador con una línea y luego el estado final (como en el módulo de facturas).
create function pg_temp.invoice(p_number text, p_owner uuid, p_deal text, p_issue date, p_price numeric, p_tax numeric, p_status text, p_paid date default null)
returns void language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.invoices(organization_id, number, issue_date, owner_id, contact_id, deal_id, created_by)
  values (current_setting('qa.r_org')::uuid, p_number, p_issue, p_owner,
    (select id from public.contacts where organization_id = current_setting('qa.r_org')::uuid and email = 'clara.informes@example.invalid'),
    (select id from public.deals where organization_id = current_setting('qa.r_org')::uuid and name = p_deal),
    current_setting('qa.r_a')::uuid)
  returning id into v_id;
  insert into public.invoice_items(organization_id, invoice_id, name, quantity, unit_price, tax_rate, created_by)
  values (current_setting('qa.r_org')::uuid, v_id, 'Servicio', 1, p_price, p_tax, current_setting('qa.r_a')::uuid);
  if p_status in ('issued', 'paid') then update public.invoices set status = 'issued' where id = v_id; end if;
  if p_status = 'paid' then update public.invoices set status = 'paid', paid_on = p_paid where id = v_id; end if;
end;
$$;
select pg_temp.invoice('FV-1', current_setting('qa.r_a')::uuid, 'Factura A1', '2026-11-03', 100000, 19, 'paid', '2026-11-10');
select pg_temp.invoice('FV-2', current_setting('qa.r_b')::uuid, 'Factura B2', '2026-11-20', 200000, 0, 'issued');
-- Emitida en octubre, pagada en noviembre, de un asesor que luego se desactiva.
select pg_temp.invoice('FV-3', current_setting('qa.r_c')::uuid, null, '2026-10-25', 50000, 0, 'paid', '2026-11-02');
select pg_temp.invoice('FV-4', current_setting('qa.r_b')::uuid, 'Cotización B1', '2026-11-05', 70000, 0, 'draft');
select pg_temp.invoice('FV-5', current_setting('qa.r_b')::uuid, 'Cotización B1', '2026-12-02', 80000, 0, 'issued');
-- C deja la cuenta: sus ventas y su nombre siguen en los informes.
update public.profiles set deleted_at = now(), deleted_by = current_setting('qa.r_a')::uuid where id = current_setting('qa.r_c')::uuid;

-- B es asesor (sales) y ve los negocios y facturas de todos los asesores de su cuenta.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_org uuid := current_setting('qa.r_org')::uuid;
  a1 record;
  fv1 record;
begin
  -- Negocios por creación (UTC): sin «Fin de mes» (1 de diciembre) ni el archivado.
  if (select string_agg(name, ',' order by created_at) from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30'))
      <> 'Factura A1,Negocio C,Cotización B1,Factura B2' then
    raise exception 'Negocios por creación inesperados: %', (select string_agg(name, ',') from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30'));
  end if;
  -- En Bogotá «Fin de mes» es del 30 de noviembre.
  if not exists (select 1 from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'created', 'America/Bogota') where name = 'Fin de mes') then
    raise exception 'La zona horaria no se aplicó a la fecha de creación';
  end if;
  -- Asesor desactivado: sigue con su nombre.
  if (select owner_name from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30') where name = 'Negocio C') is distinct from 'Informe C' then
    raise exception 'Falta el nombre del asesor desactivado';
  end if;

  select * into a1 from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30') where name = 'Factura A1';
  -- Tipos: dígitos como texto (conserva ceros), número, casilla y lista; sin el campo archivado.
  if a1.custom_properties <> '{"numero_factura": "00123", "comision_pct": 10.5, "pagado": true, "canal": "Web"}'::jsonb then
    raise exception 'custom_properties inesperado: %', a1.custom_properties;
  end if;
  if a1.pipeline_name <> 'Cotizaciones' or a1.stage_name <> 'Facturada' or a1.stage_outcome <> 'won'
    or a1.owner_name <> 'Informe A' or a1.amount <> 1000 or a1.total_rows <> 4
    or a1.closed_on <> '2026-11-03' or a1.invoiced_total <> 119000 or a1.paid_total <> 119000 then
    raise exception 'Propiedades estándar inesperadas: %', to_jsonb(a1);
  end if;
  -- Valor vacío y valores archivados no aparecen; un negocio sin valores trae {}.
  if (select custom_properties from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30') where name = 'Factura B2')
      <> '{"numero_factura": "00124", "pagado": false}'::jsonb
    or (select custom_properties from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30') where name = 'Cotización B1') <> '{}'::jsonb then
    raise exception 'Valores vacíos o archivados en custom_properties';
  end if;

  -- Negocios por cierre (primera factura emitida o pagada): sin el borrador FV-4 ni FV-5 (diciembre).
  if (select string_agg(name || ':' || invoiced_total || ':' || paid_total, ',' order by name)
      from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'closed'))
      <> 'Factura A1:119000.00:119000.00,Factura B2:200000.00:0' then
    raise exception 'Negocios por cierre inesperados: %',
      (select string_agg(name || ':' || invoiced_total || ':' || paid_total, ',') from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'closed'));
  end if;
  -- Por asesor.
  if (select count(*) from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', current_setting('qa.r_b')::uuid)) <> 2 then
    raise exception 'El filtro por asesor no funcionó';
  end if;
  -- Páginas: mismo total en cada fila, sin repetir ni saltar negocios.
  if (select array_agg(name order by created_at) from (
        select name, created_at from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'created', 'UTC', 0, 3)
        union all
        select name, created_at from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'created', 'UTC', 3, 3)) pages)
      <> array['Factura A1', 'Negocio C', 'Cotización B1', 'Factura B2']
    or (select bool_and(total_rows = 4) from public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'created', 'UTC', 3, 3)) is not true then
    raise exception 'Paginación inesperada';
  end if;

  -- Facturas por fecha de pago (base de comisiones): FV-1 y FV-3 (emitida en octubre, pagada en noviembre).
  if (select string_agg(number, ',' order by number) from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30')) <> 'FV-1,FV-3' then
    raise exception 'Facturas por pago inesperadas: %', (select string_agg(number, ',') from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30'));
  end if;
  select * into fv1 from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30') where number = 'FV-1';
  if fv1.owner_name <> 'Informe A' or fv1.subtotal <> 100000 or fv1.tax_total <> 19000 or fv1.total <> 119000 or fv1.paid_total <> 119000
    or fv1.deal_name <> 'Factura A1' or fv1.pipeline_name <> 'Cotizaciones' or fv1.contact_name <> 'Clara Cliente'
    or fv1.deal_custom_properties ->> 'numero_factura' <> '00123' or fv1.total_rows <> 2 then
    raise exception 'Factura inesperada: %', to_jsonb(fv1);
  end if;
  if (select owner_name from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30') where number = 'FV-3') is distinct from 'Informe C'
    or (select deal_custom_properties from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30') where number = 'FV-3') <> '{}'::jsonb then
    raise exception 'Factura sin negocio o de asesor desactivado inesperada';
  end if;
  -- Por emisión: FV-1 y FV-2 (la emitida aún sin pagar suma 0 pagado); el borrador solo si se pide.
  if (select string_agg(number || ':' || paid_total, ',' order by number) from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30', null, 'issue'))
      <> 'FV-1:119000.00,FV-2:0' then
    raise exception 'Facturas por emisión inesperadas';
  end if;
  if (select count(*) from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30', null, 'issue', array['draft', 'issued', 'paid'])) <> 3 then
    raise exception 'No se incluyó el borrador al pedirlo';
  end if;
  if (select string_agg(number, ',') from public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30', current_setting('qa.r_b')::uuid, 'issue')) <> 'FV-2' then
    raise exception 'El filtro de facturas por asesor no funcionó';
  end if;

  -- Parámetros inválidos.
  begin
    perform public.get_sales_reports(v_org, '2026-12-01', '2026-11-01');
    raise exception 'Se aceptó un rango invertido';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un rango invertido' then raise; end if;
  end;
  begin
    perform public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30', null, 'vencimiento');
    raise exception 'Se aceptó una base de fecha inválida';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó una base de fecha inválida' then raise; end if;
  end;
  begin
    perform public.get_invoice_reports(v_org, '2026-11-01', '2026-11-30', null, 'paid', array['pagada']);
    raise exception 'Se aceptó un estado inválido';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó un estado inválido' then raise; end if;
  end;
  begin
    perform public.get_sales_reports(v_org, '2026-11-01', '2026-11-30', null, 'created', 'Marte/Olimpo');
    raise exception 'Se aceptó una zona horaria inválida';
  exception when raise_exception then
    if sqlerrm = 'Se aceptó una zona horaria inválida' then raise; end if;
  end;
end;
$$;
reset role;

-- Ventas por producto: líneas del catálogo agrupadas por producto (con su nombre
-- actual) y líneas libres por nombre sin mayúsculas ni espacios de más.
insert into public.products(organization_id, name, unit_price, tax_rate, created_by)
values (current_setting('qa.r_org')::uuid, 'Asesoría visa', 50000, 0, current_setting('qa.r_a')::uuid);
do $$
declare
  v_id uuid;
begin
  insert into public.invoices(organization_id, number, issue_date, owner_id, contact_id, created_by)
  values (current_setting('qa.r_org')::uuid, 'FV-6', '2026-11-25', current_setting('qa.r_a')::uuid,
    (select id from public.contacts where organization_id = current_setting('qa.r_org')::uuid and email = 'clara.informes@example.invalid'),
    current_setting('qa.r_a')::uuid)
  returning id into v_id;
  insert into public.invoice_items(organization_id, invoice_id, product_id, name, quantity, unit_price, tax_rate, created_by) values
    (current_setting('qa.r_org')::uuid, v_id, (select id from public.products where organization_id = current_setting('qa.r_org')::uuid and name = 'Asesoría visa'),
      'Asesoría (texto editado en la línea)', 2, 50000, 0, current_setting('qa.r_a')::uuid),
    (current_setting('qa.r_org')::uuid, v_id, null, '  servicio ', 1, 10000, 0, current_setting('qa.r_a')::uuid);
  update public.invoices set status = 'issued' where id = v_id;
end;
$$;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  -- Noviembre por emisión: FV-1 y FV-2 («Servicio»), FV-6 («Asesoría visa» y «servicio»); sin el borrador FV-4.
  if (select string_agg(product_name || ':' || invoices || ':' || quantity || ':' || subtotal || ':' || total || ':' || paid_total, ' | ' order by subtotal desc)
      from public.get_sales_by_product(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30'))
      <> 'Servicio:3:3.000:310000.00:329000.00:119000.00 | Asesoría visa:1:2.000:100000.00:100000.00:0' then
    raise exception 'Ventas por producto inesperadas: %', (select string_agg(product_name || ':' || invoices || ':' || quantity || ':' || subtotal || ':' || total || ':' || paid_total, ' | ')
      from public.get_sales_by_product(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30'));
  end if;
  if (select product_id from public.get_sales_by_product(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30') where product_name = 'Asesoría visa')
      is distinct from (select id from public.products where organization_id = current_setting('qa.r_org')::uuid and name = 'Asesoría visa') then
    raise exception 'La línea del catálogo no quedó con su producto';
  end if;
  if (select count(*) from public.get_sales_by_product(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30', current_setting('qa.r_b')::uuid)) <> 1 then
    raise exception 'El filtro por asesor no se aplicó a los productos';
  end if;
end;
$$;
reset role;

-- Otra cuenta: pedir la cuenta ajena es un error; la suya no trae nada de la otra.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.r_x'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.get_sales_reports(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30');
    raise exception 'Otra cuenta leyó los negocios';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_invoice_reports(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30');
    raise exception 'Otra cuenta leyó las facturas';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_sales_by_product(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30');
    raise exception 'Otra cuenta leyó las ventas por producto';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.get_sales_reports(current_setting('qa.r_org_x')::uuid, '2000-01-01', '2100-01-01'))
    or exists (select 1 from public.get_invoice_reports(current_setting('qa.r_org_x')::uuid, '2000-01-01', '2100-01-01', null, 'issue')) then
    raise exception 'La cuenta X vio registros que no son suyos';
  end if;
end;
$$;
reset role;

-- service_role (sin usuario) consulta cualquier cuenta indicándola.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
begin
  if (select count(*) from public.get_invoice_reports(current_setting('qa.r_org')::uuid, '2026-11-01', '2026-11-30')) <> 2 then
    raise exception 'service_role no obtuvo el informe';
  end if;
end;
$$;
reset role;

-- Sin sesión (anon) no se puede llamar.
set local role anon;
do $$
begin
  begin
    perform public.get_sales_reports(gen_random_uuid(), '2026-11-01', '2026-11-30');
    raise exception 'anon llamó al informe de negocios';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_invoice_reports(gen_random_uuid(), '2026-11-01', '2026-11-30');
    raise exception 'anon llamó al informe de facturas';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select 'PASS: informes de negocios, facturas y productos por cuenta, con base de fecha, zona horaria, campos tipados y páginas' as result;
rollback;
