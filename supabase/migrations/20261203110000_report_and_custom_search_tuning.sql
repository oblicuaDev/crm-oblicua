begin;

-- Medido en producción el 2026-11-14:
--   · custom_value_matches: con un texto común («visa» está en un campo de casi
--     todos los negocios) tardaba ~1,2 s porque current_organization_id() quedaba
--     como filtro y se ejecutaba por cada valor encontrado (~46 mil veces).
--     Calculado una vez: ~0,4 s, mismo resultado.
--   · get_sales_reports: el filtro de fechas era un CASE sobre p_date_field con
--     `created_at <@ rango`, que no usa índices: cada página recorría los ~42 mil
--     negocios (un año: ~1,3 s por página de 1.000). Ahora cada base de fecha es
--     su propia consulta, con un rango que usa deals_active_organization_idx o,
--     para el cierre, las facturas emitidas en el rango. Mismas columnas, filas y
--     orden que en 20261111100000_sales_reports_invoices.sql.

-- Igual que en 20261123090000_admin_only_custom_fields.sql salvo la organización,
-- que se calcula una vez y entra como parámetro.
create or replace function oblicua_private.custom_value_matches(p_object text, p_search text)
returns table (record_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  v_text text := oblicua_private.fold(btrim(p_search));
  v_table text := case p_object when 'contact' then 'contact_custom_values' when 'company' then 'company_custom_values' when 'deal' then 'deal_custom_values' end;
  v_fk text := p_object || '_id';
  v_org uuid;
begin
  if v_table is null then raise exception 'Tipo de registro no válido'; end if;
  if char_length(v_text) < 3 then return; end if;
  v_org := oblicua_private.current_organization_id();
  if v_org is null then return; end if;
  return query execute format($q$
    select v.%2$I from public.%1$I v
    join public.custom_fields cf on cf.id = v.field_id
    where v.deleted_at is null and cf.deleted_at is null and not cf.admin_only
      and v.organization_id = $1
      and cf.field_type in ('text', 'textarea', 'number', 'digits')
      and oblicua_private.fold(v.value) like %3$L
  $q$, v_table, v_fk, '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%') using v_org;
end;
$$;

-- ─── Negocios ─────────────────────────────────────────────────────────────────
-- p_date_field: 'created' (creación del negocio) o 'closed' (cierre: emisión de
-- su primera factura emitida o pagada; sin factura no tiene cierre). Cada
-- negocio trae lo facturado y lo pagado de sus facturas.
create or replace function public.get_sales_reports(
  p_organization_id uuid,
  p_start_date date,
  p_end_date date,
  p_owner_id uuid default null,
  p_date_field text default 'created',
  p_time_zone text default 'UTC',
  p_offset integer default 0,
  p_limit integer default 1000
)
returns table (
  id uuid,
  name text,
  amount bigint,
  pipeline_id uuid,
  pipeline_name text,
  stage_id uuid,
  stage_name text,
  stage_outcome text,
  owner_id uuid,
  owner_name text,
  created_at timestamptz,
  last_activity_at timestamptz,
  closed_on date,
  invoiced_total numeric,
  paid_total numeric,
  custom_properties jsonb,
  total_rows bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_range tstzrange;
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform oblicua_private.require_report_access(p_organization_id);
  v_range := oblicua_private.report_range(p_start_date, p_end_date, p_time_zone);
  if p_date_field not in ('created', 'closed') then raise exception 'Base de fecha inválida: %', p_date_field; end if;

  if p_date_field = 'created' then
    -- Rango [desde, hasta) como comparaciones: usa el índice por cuenta y creación.
    return query
    select d.id, d.name, d.amount, d.pipeline_id, pl.name, d.stage_id, s.name, s.outcome,
      d.owner_id, nullif(btrim(p.first_name || ' ' || p.last_name), ''), d.created_at, d.last_activity_at,
      inv.closed_on, inv.invoiced_total, inv.paid_total,
      oblicua_private.deal_custom_properties(d.id), count(*) over ()
    from public.deals d
    join public.pipelines pl on pl.id = d.pipeline_id
    join public.pipeline_stages s on s.id = d.stage_id
    join public.profiles p on p.id = d.owner_id
    cross join lateral (
      select min(i.issue_date) as closed_on,
        coalesce(sum(i.total), 0)::numeric as invoiced_total,
        coalesce(sum(i.total) filter (where i.status = 'paid'), 0)::numeric as paid_total
      from public.invoices i
      where i.organization_id = d.organization_id and i.deal_id = d.id
        and i.deleted_at is null and i.status in ('issued', 'paid')
    ) inv
    where d.organization_id = p_organization_id
      and d.deleted_at is null
      and (p_owner_id is null or d.owner_id = p_owner_id)
      and d.created_at >= lower(v_range) and d.created_at < upper(v_range)
    order by d.created_at, d.id
    offset v_offset
    limit v_limit;
  else
    -- Un negocio cerrado en el rango tiene una factura emitida o pagada en el rango:
    -- se parte de esas facturas y se confirma que la primera cae en el rango.
    return query
    select d.id, d.name, d.amount, d.pipeline_id, pl.name, d.stage_id, s.name, s.outcome,
      d.owner_id, nullif(btrim(p.first_name || ' ' || p.last_name), ''), d.created_at, d.last_activity_at,
      inv.closed_on, inv.invoiced_total, inv.paid_total,
      oblicua_private.deal_custom_properties(d.id), count(*) over ()
    from public.deals d
    join public.pipelines pl on pl.id = d.pipeline_id
    join public.pipeline_stages s on s.id = d.stage_id
    join public.profiles p on p.id = d.owner_id
    cross join lateral (
      select min(i.issue_date) as closed_on,
        coalesce(sum(i.total), 0)::numeric as invoiced_total,
        coalesce(sum(i.total) filter (where i.status = 'paid'), 0)::numeric as paid_total
      from public.invoices i
      where i.organization_id = d.organization_id and i.deal_id = d.id
        and i.deleted_at is null and i.status in ('issued', 'paid')
    ) inv
    where d.organization_id = p_organization_id
      and d.deleted_at is null
      and (p_owner_id is null or d.owner_id = p_owner_id)
      and d.id in (
        select i.deal_id from public.invoices i
        where i.organization_id = p_organization_id and i.deleted_at is null
          and i.status in ('issued', 'paid') and i.deal_id is not null
          and i.issue_date between p_start_date and p_end_date)
      and inv.closed_on between p_start_date and p_end_date
    order by d.created_at, d.id
    offset v_offset
    limit v_limit;
  end if;
end;
$$;

commit;
