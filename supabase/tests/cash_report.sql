begin;
-- Egresos (cash_outflows, void_cash_outflow) y el informe de caja por sede
-- (get_location_cash_movements, 20261207090000): quién registra y anula
-- egresos, ventas por emisión, ingresos por fecha de pago, egresos anulados
-- fuera, filtro por sede, facturas sin sede y aislamiento entre cuentas.
set local timezone = 'UTC';
select set_config('qa.c_a', gen_random_uuid()::text, true);
select set_config('qa.c_m', gen_random_uuid()::text, true);
select set_config('qa.c_s', gen_random_uuid()::text, true);
select set_config('qa.c_x', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.c_a')::uuid, current_setting('qa.c_a') || '@example.invalid', '{"first_name":"Caja","last_name":"A","job_title":"Gerencia","organization_name":"QA Caja","organization_nit":"999990000002301"}'),
  (current_setting('qa.c_m')::uuid, current_setting('qa.c_m') || '@example.invalid', '{"first_name":"Caja","last_name":"Gerente","job_title":"Gerente","organization_name":"QA Caja M","organization_nit":"999990000002302"}'),
  (current_setting('qa.c_s')::uuid, current_setting('qa.c_s') || '@example.invalid', '{"first_name":"Caja","last_name":"Asesor","job_title":"Ventas","organization_name":"QA Caja S","organization_nit":"999990000002303"}'),
  (current_setting('qa.c_x')::uuid, current_setting('qa.c_x') || '@example.invalid', '{"first_name":"Caja","last_name":"X","job_title":"Ventas","organization_name":"QA Caja X","organization_nit":"999990000002304"}');
select set_config('qa.c_org', (select organization_id::text from public.profiles where id = current_setting('qa.c_a')::uuid), true);
select set_config('qa.c_org_x', (select organization_id::text from public.profiles where id = current_setting('qa.c_x')::uuid), true);
update public.profiles set organization_id = current_setting('qa.c_org')::uuid, role = 'manager' where id = current_setting('qa.c_m')::uuid;
update public.profiles set organization_id = current_setting('qa.c_org')::uuid, role = 'sales' where id = current_setting('qa.c_s')::uuid;

-- El superadministrador A configura sedes, un método y factura.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.c_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.locations(organization_id, name) values
  (current_setting('qa.c_org')::uuid, 'Norte'), (current_setting('qa.c_org')::uuid, 'Sur');
insert into public.payment_methods(organization_id, name, position) values (current_setting('qa.c_org')::uuid, 'Efectivo', 0);
insert into public.contacts(organization_id, first_name, last_name, email, phone, owner_id, created_by)
values (current_setting('qa.c_org')::uuid, 'Clara', 'Caja', 'clara.caja@example.invalid', '3000000001', current_setting('qa.c_a')::uuid, current_setting('qa.c_a')::uuid);

create function pg_temp.invoice(p_number text, p_location text, p_issue date, p_price numeric, p_tax numeric, p_status text,
  p_paid date default null, p_point_of_sale text default null)
returns void language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.invoices(organization_id, number, issue_date, owner_id, contact_id, location_id, point_of_sale, created_by)
  values (current_setting('qa.c_org')::uuid, p_number, p_issue, current_setting('qa.c_a')::uuid,
    (select id from public.contacts where email = 'clara.caja@example.invalid'),
    (select id from public.locations where organization_id = current_setting('qa.c_org')::uuid and name = p_location),
    p_point_of_sale, current_setting('qa.c_a')::uuid)
  returning id into v_id;
  insert into public.invoice_items(organization_id, invoice_id, name, quantity, unit_price, tax_rate, created_by)
  values (current_setting('qa.c_org')::uuid, v_id, 'Servicio', 1, p_price, p_tax, current_setting('qa.c_a')::uuid);
  if p_status in ('issued', 'paid', 'cancelled') then update public.invoices set status = 'issued' where id = v_id; end if;
  if p_status = 'cancelled' then update public.invoices set status = 'cancelled' where id = v_id; end if;
  if p_status = 'paid' then
    perform public.register_invoice_payment(v_id, p_paid,
      (select id from public.payment_methods where organization_id = current_setting('qa.c_org')::uuid and name = 'Efectivo'));
  end if;
end;
$$;
select pg_temp.invoice('N-1', 'Norte', '2026-11-05', 100000, 0, 'issued');
-- Emitida en noviembre y pagada en diciembre: venta de noviembre, ingreso de diciembre.
select pg_temp.invoice('N-2', 'Norte', '2026-11-20', 50000, 0, 'paid', '2026-12-02');
select pg_temp.invoice('S-1', 'Sur', '2026-11-10', 200000, 19, 'paid', '2026-11-10');
-- Punto de venta escrito que no coincide con ninguna sede (como lo importado de HubSpot).
select pg_temp.invoice('V-1', null, '2026-11-15', 30000, 0, 'issued', null, 'Vieja');
select pg_temp.invoice('D-1', 'Norte', '2026-11-12', 999, 0, 'draft');
select pg_temp.invoice('C-1', 'Norte', '2026-11-13', 888, 0, 'cancelled');
reset role;

-- El gerente M registra y anula egresos.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.c_m'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.cash_outflows(location_id, outflow_date, concept, amount, payment_method_id)
select l.id, '2026-11-06', 'Papelería', 20000, (select id from public.payment_methods where name = 'Efectivo' and organization_id = current_setting('qa.c_org')::uuid)
from public.locations l where l.organization_id = current_setting('qa.c_org')::uuid and l.name = 'Norte';
insert into public.cash_outflows(location_id, outflow_date, concept, amount)
select l.id, '2026-11-07', 'Error de digitación', 5000
from public.locations l where l.organization_id = current_setting('qa.c_org')::uuid and l.name = 'Sur';
do $$
declare
  wrong uuid := (select id from public.cash_outflows where concept = 'Error de digitación');
begin
  if (select organization_id from public.cash_outflows where id = wrong) is distinct from current_setting('qa.c_org')::uuid then
    raise exception 'El egreso no tomó la cuenta de quien lo registra';
  end if;
  begin
    perform public.void_cash_outflow(wrong, '  ');
    raise exception 'Anuló sin motivo';
  exception when raise_exception then
    if sqlerrm not like '%motivo%' then raise; end if;
  end;
  perform public.void_cash_outflow(wrong, 'Se registró dos veces');
  begin
    perform public.void_cash_outflow(wrong, 'Otra vez');
    raise exception 'Anuló dos veces';
  exception when no_data_found then null;
  end;
  -- Un egreso anulado ya no se edita.
  update public.cash_outflows set amount = 1 where id = wrong;
  if (select amount from public.cash_outflows where id = wrong) <> 5000 then raise exception 'Se editó un egreso anulado'; end if;
  begin
    insert into public.cash_outflows(location_id, outflow_date, concept, amount)
    select id, current_date + 5, 'Futuro', 1000 from public.locations where name = 'Norte' and organization_id = current_setting('qa.c_org')::uuid;
    raise exception 'Aceptó un egreso con fecha futura';
  exception when raise_exception then
    if sqlerrm not like '%futura%' then raise; end if;
  end;
  begin
    insert into public.cash_outflows(location_id, outflow_date, concept, amount)
    select id, '2026-11-08', 'Cero', 0 from public.locations where name = 'Norte' and organization_id = current_setting('qa.c_org')::uuid;
    raise exception 'Aceptó un egreso en cero';
  exception when check_violation then null;
  end;
  begin
    update public.cash_outflows set voided_at = null where id = wrong;
    raise exception 'El cliente cambió voided_at';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- El asesor S consulta el informe pero no registra ni anula egresos.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.c_s'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_org uuid := current_setting('qa.c_org')::uuid;
  norte uuid := (select id from public.locations where organization_id = current_setting('qa.c_org')::uuid and name = 'Norte');
  got text;
begin
  begin
    insert into public.cash_outflows(location_id, outflow_date, concept, amount) values (norte, '2026-11-06', 'No debería', 100);
    raise exception 'Un asesor registró un egreso';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.void_cash_outflow((select id from public.cash_outflows where concept = 'Papelería'), 'No');
    raise exception 'Un asesor anuló un egreso';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.cash_outflows) <> 2 then raise exception 'El asesor no ve los egresos de su cuenta'; end if;

  -- Noviembre, todas las sedes: ventas sin borradores ni anuladas; S-1 se pagó en noviembre; N-2 no.
  select string_agg(kind || ':' || reference || ':' || location_name || ':' || total::text, ',' order by kind, reference) into got
  from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30');
  if got <> 'income:S-1:Sur:238000.00,outflow:Papelería:Norte:20000.00,sale:N-1:Norte:100000.00,sale:N-2:Norte:50000.00,sale:S-1:Sur:238000.00,sale:V-1:Vieja:30000.00' then
    raise exception 'Movimientos de noviembre inesperados: %', got;
  end if;
  if (select max(total_rows) from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30')) <> 6 then
    raise exception 'total_rows inesperado';
  end if;
  -- El ingreso trae el método con que se pagó y el egreso quién lo registró.
  if (select payment_method_name from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30') where kind = 'income') <> 'Efectivo' then
    raise exception 'El ingreso no trae su método de pago';
  end if;
  if (select recorded_by_name from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30') where kind = 'outflow') <> 'Caja Gerente' then
    raise exception 'El egreso no trae quién lo registró';
  end if;

  -- Diciembre: el pago de N-2 es ingreso de Norte.
  select string_agg(kind || ':' || reference || ':' || location_name, ',') into got
  from public.get_location_cash_movements(v_org, '2026-12-01', '2026-12-31');
  if got is distinct from 'income:N-2:Norte' then raise exception 'Movimientos de diciembre inesperados: %', got; end if;

  -- Solo Norte en noviembre.
  select string_agg(kind || ':' || reference, ',' order by kind, reference) into got
  from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30', norte);
  if got <> 'outflow:Papelería,sale:N-1,sale:N-2' then raise exception 'Filtro por sede inesperado: %', got; end if;

  -- Páginas.
  if (select count(*) from public.get_location_cash_movements(v_org, '2026-11-01', '2026-11-30', null, 4, 1000)) <> 2 then
    raise exception 'La segunda página no trae el resto';
  end if;

  begin
    perform public.get_location_cash_movements(current_setting('qa.c_org_x')::uuid, '2026-11-01', '2026-11-30');
    raise exception 'Leyó la caja de otra cuenta';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_location_cash_movements(v_org, '2026-11-30', '2026-11-01');
    raise exception 'Aceptó un rango invertido';
  exception when raise_exception then
    if sqlerrm not like '%posterior%' then raise; end if;
  end;
end;
$$;
reset role;

-- Otra cuenta no ve los egresos.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.c_x'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.cash_outflows) then raise exception 'Otra cuenta ve los egresos'; end if;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform public.get_location_cash_movements(gen_random_uuid(), '2026-11-01', '2026-11-30');
    raise exception 'anon llamó al informe de caja';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select 'PASS: egresos por sede (registro, anulación, permisos) e informe de caja con ventas, ingresos y egresos' as result;
rollback;
