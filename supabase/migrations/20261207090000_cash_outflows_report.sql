begin;

-- ─── Salidas de caja (egresos) ────────────────────────────────────────────────
-- Dinero que sale de la caja de una sede: compras, pagos a proveedores, gastos.
-- No se borran: se anulan con motivo, para que el informe de caja sea auditable.
-- Los registra quien tiene el permiso «Gestionar facturas» (administradores y
-- gerentes por defecto); toda la cuenta los consulta.
create table public.cash_outflows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default oblicua_private.current_organization_id() references public.organizations(id),
  location_id uuid not null,
  outflow_date date not null,
  concept text not null check (concept = btrim(concept) and length(concept) between 1 and 200),
  amount numeric(15,2) not null check (amount > 0),
  payment_method_id uuid,
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  voided_at timestamptz,
  voided_by uuid references auth.users(id),
  void_reason text,
  foreign key (organization_id, location_id) references public.locations(organization_id, id),
  foreign key (organization_id, payment_method_id) references public.payment_methods(organization_id, id),
  check ((voided_at is null) = (voided_by is null) and (voided_at is null) = (void_reason is null)),
  check (void_reason is null or length(btrim(void_reason)) between 1 and 500)
);
create index cash_outflows_location_date_idx on public.cash_outflows(organization_id, location_id, outflow_date) where voided_at is null;
create index cash_outflows_date_idx on public.cash_outflows(organization_id, outflow_date) where voided_at is null;
create trigger cash_outflows_stamp before insert or update on public.cash_outflows
  for each row execute function oblicua_private.stamp_updated_by();

-- Fecha no futura; sede y método nuevos activos y de la cuenta.
create function oblicua_private.validate_cash_outflow()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.outflow_date > current_date + 1 then raise exception 'La fecha del egreso no puede ser futura'; end if;
  if (tg_op = 'INSERT' or new.location_id is distinct from old.location_id)
      and not exists (select 1 from public.locations l
        where l.id = new.location_id and l.organization_id = new.organization_id and l.deleted_at is null and l.is_active) then
    raise exception 'La sede no existe o no está activa';
  end if;
  if new.payment_method_id is not null and (tg_op = 'INSERT' or new.payment_method_id is distinct from old.payment_method_id)
      and not exists (select 1 from public.payment_methods m
        where m.id = new.payment_method_id and m.organization_id = new.organization_id and m.deleted_at is null and m.is_active) then
    raise exception 'El método de pago no existe o no está activo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_cash_outflow() from public, anon, authenticated;
create trigger cash_outflows_validate before insert or update on public.cash_outflows
  for each row execute function oblicua_private.validate_cash_outflow();

alter table public.cash_outflows enable row level security;
revoke all on public.cash_outflows from anon, authenticated;
grant select, insert on public.cash_outflows to authenticated;
-- La anulación va por void_cash_outflow: el cliente no escribe voided_*.
grant update (location_id, outflow_date, concept, amount, payment_method_id, notes) on public.cash_outflows to authenticated;
create policy cash_outflows_read on public.cash_outflows for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());
create policy cash_outflows_insert on public.cash_outflows for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and voided_at is null and oblicua_private.can_manage_invoices());
create policy cash_outflows_update on public.cash_outflows for update to authenticated
  using (organization_id = oblicua_private.current_organization_id() and voided_at is null and oblicua_private.can_manage_invoices())
  with check (organization_id = oblicua_private.current_organization_id());

-- Anula un egreso con su motivo (deja de contar en la caja).
create function public.void_cash_outflow(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not oblicua_private.can_manage_invoices() then
    raise exception 'Solo quien tiene el permiso «Gestionar facturas» anula egresos' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Escribe el motivo de la anulación'; end if;
  update public.cash_outflows
  set voided_at = now(), voided_by = (select auth.uid()), void_reason = btrim(p_reason)
  where id = p_id and organization_id = oblicua_private.current_organization_id() and voided_at is null;
  if not found then raise exception 'El egreso no existe o ya está anulado' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.void_cash_outflow(uuid, text) from public, anon;
grant execute on function public.void_cash_outflow(uuid, text) to authenticated, service_role;

-- ─── Informe de caja por sede ─────────────────────────────────────────────────
-- Movimientos de un rango de días (ambos inclusive), en filas uniformes:
--  · sale: facturas emitidas o pagadas por fecha de emisión (lo facturado);
--  · income: facturas pagadas por fecha de pago, con el método con que se pagó
--    (no hay pagos parciales: el ingreso es el total de la factura);
--  · outflow: egresos no anulados por su fecha.
-- La sede de una factura es su location_id; sin él, su punto de venta escrito
-- (lo importado de HubSpot que no coincidió) o «Sin sede». Con p_location_id
-- solo devuelve esa sede. Como los demás informes, cualquiera de la cuenta lo ve.
create function public.get_location_cash_movements(
  p_organization_id uuid,
  p_start_date date,
  p_end_date date,
  p_location_id uuid default null,
  p_offset integer default 0,
  p_limit integer default 1000
)
returns table (
  kind text,
  id uuid,
  movement_date date,
  reference text,
  status text,
  location_id uuid,
  location_name text,
  client_name text,
  payment_method_id uuid,
  payment_method_name text,
  subtotal numeric,
  discount_total numeric,
  tax_total numeric,
  total numeric,
  recorded_by_name text,
  total_rows bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform oblicua_private.require_report_access(p_organization_id);
  perform oblicua_private.report_range(p_start_date, p_end_date, 'UTC');

  return query
  with invoice_rows as (
    select i.id, i.number, i.status, i.issue_date, i.paid_on, i.location_id,
      coalesce(l.name, nullif(btrim(i.point_of_sale), ''), 'Sin sede') as location_name,
      coalesce(co.name, nullif(btrim(c.first_name || ' ' || c.last_name), ''), i.client_contact_info) as client_name,
      i.payment_method_id, i.paid_method_id,
      i.subtotal, i.discount_total, i.tax_total, i.total
    from public.invoices i
    left join public.locations l on l.id = i.location_id
    left join public.contacts c on c.id = i.contact_id
    left join public.companies co on co.id = i.company_id
    where i.organization_id = p_organization_id
      and i.deleted_at is null
      and i.status in ('issued', 'paid')
      and (p_location_id is null or i.location_id = p_location_id)
      and (i.issue_date between p_start_date and p_end_date
        or (i.status = 'paid' and i.paid_on between p_start_date and p_end_date))
  ),
  movements as (
    select 'sale'::text as kind, r.id, r.issue_date as movement_date, r.number as reference, r.status,
      r.location_id, r.location_name, r.client_name, r.payment_method_id, pm.name as payment_method_name,
      r.subtotal::numeric, r.discount_total::numeric, r.tax_total::numeric, r.total::numeric, null::text as recorded_by_name
    from invoice_rows r
    left join public.payment_methods pm on pm.id = r.payment_method_id
    where r.issue_date between p_start_date and p_end_date
    union all
    select 'income', r.id, r.paid_on, r.number, r.status,
      r.location_id, r.location_name, r.client_name, r.paid_method_id, pm.name,
      r.subtotal::numeric, r.discount_total::numeric, r.tax_total::numeric, r.total::numeric, null::text
    from invoice_rows r
    left join public.payment_methods pm on pm.id = r.paid_method_id
    where r.status = 'paid' and r.paid_on between p_start_date and p_end_date
    union all
    select 'outflow', o.id, o.outflow_date, o.concept, null::text,
      o.location_id, l.name, null::text, o.payment_method_id, pm.name,
      o.amount::numeric, 0::numeric, 0::numeric, o.amount::numeric,
      nullif(btrim(p.first_name || ' ' || p.last_name), '')
    from public.cash_outflows o
    join public.locations l on l.id = o.location_id
    left join public.payment_methods pm on pm.id = o.payment_method_id
    left join public.profiles p on p.id = o.created_by
    where o.organization_id = p_organization_id
      and o.voided_at is null
      and o.outflow_date between p_start_date and p_end_date
      and (p_location_id is null or o.location_id = p_location_id)
  )
  select m.kind, m.id, m.movement_date, m.reference, m.status, m.location_id, m.location_name, m.client_name,
    m.payment_method_id, m.payment_method_name, m.subtotal, m.discount_total, m.tax_total, m.total, m.recorded_by_name,
    count(*) over ()
  from movements m
  order by case m.kind when 'sale' then 0 when 'income' then 1 else 2 end, m.movement_date, m.reference, m.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end;
$$;
revoke all on function public.get_location_cash_movements(uuid, date, date, uuid, integer, integer) from public, anon;
grant execute on function public.get_location_cash_movements(uuid, date, date, uuid, integer, integer) to authenticated, service_role;

-- Ingresos por fecha de pago: hasta ahora ninguna consulta filtraba por paid_on.
create index invoices_paid_on_idx on public.invoices(organization_id, paid_on) where deleted_at is null and status = 'paid';

commit;
