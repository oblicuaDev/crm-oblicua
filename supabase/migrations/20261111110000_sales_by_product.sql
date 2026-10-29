begin;

-- ─── Informe: ventas por producto o servicio ──────────────────────────────────
-- Agrupa las líneas (invoice_items) de las facturas que cumplen los mismos
-- filtros de get_invoice_reports (cuenta, rango, base de fecha, asesor y
-- estados). Las líneas con producto del catálogo se agrupan por producto (con su
-- nombre actual); las libres, por su nombre sin mayúsculas ni espacios de más.
-- subtotal = valor neto (después de descuento, antes de IVA); total = neto + IVA,
-- así la suma de los totales coincide con el total de las facturas.
create function public.get_sales_by_product(
  p_organization_id uuid,
  p_start_date date,
  p_end_date date,
  p_owner_id uuid default null,
  p_date_field text default 'issue',
  p_statuses text[] default array['issued', 'paid'],
  p_time_zone text default 'UTC'
)
returns table (
  product_id uuid,
  product_name text,
  invoices bigint,
  quantity numeric,
  subtotal numeric,
  tax_total numeric,
  total numeric,
  paid_total numeric
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_range tstzrange;
begin
  perform oblicua_private.require_report_access(p_organization_id);
  v_range := oblicua_private.report_range(p_start_date, p_end_date, p_time_zone);
  if p_date_field not in ('issue', 'paid', 'created') then raise exception 'Base de fecha inválida: %', p_date_field; end if;
  if p_statuses is null or cardinality(p_statuses) = 0
      or not p_statuses <@ array['draft', 'issued', 'paid', 'cancelled'] then
    raise exception 'Estados de factura inválidos';
  end if;

  return query
  -- Nombre visible: el de la primera línea emitida del grupo (en productos del catálogo, siempre el del producto).
  select (array_agg(g.product_id))[1], (array_agg(g.name order by i.issue_date, i.number, it.position, it.id))[1],
    count(distinct it.invoice_id),
    sum(it.quantity)::numeric, sum(it.net_amount)::numeric, sum(it.tax_amount)::numeric,
    sum(it.net_amount + it.tax_amount)::numeric,
    coalesce(sum(it.net_amount + it.tax_amount) filter (where i.status = 'paid'), 0)::numeric
  from public.invoices i
  join public.invoice_items it on it.invoice_id = i.id and it.organization_id = i.organization_id and it.deleted_at is null
  left join public.products pr on pr.id = it.product_id
  cross join lateral (select it.product_id, coalesce(pr.name, btrim(it.name)) as name,
    coalesce(it.product_id::text, 'linea:' || lower(regexp_replace(btrim(it.name), '\s+', ' ', 'g'))) as group_key) g
  where i.organization_id = p_organization_id
    and i.deleted_at is null
    and i.status = any(p_statuses)
    and (p_owner_id is null or i.owner_id = p_owner_id)
    and case p_date_field
      when 'issue' then i.issue_date between p_start_date and p_end_date
      when 'paid' then i.paid_on between p_start_date and p_end_date
      else i.created_at <@ v_range end
  group by g.group_key
  order by sum(it.net_amount) desc, g.group_key
  limit 1000;
end;
$$;
revoke all on function public.get_sales_by_product(uuid, date, date, uuid, text, text[], text) from public, anon;
grant execute on function public.get_sales_by_product(uuid, date, date, uuid, text, text[], text) to authenticated, service_role;

commit;
