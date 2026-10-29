begin;

-- ─── Informes de ventas y comisiones (reemplaza 20261111090000) ───────────────
-- - Solo aíslan por cuenta: cualquier miembro ve todos los asesores de su
--   cuenta. Son SECURITY DEFINER con el organization_id filtrado en cada
--   consulta, así la RLS de otras tablas (p. ej. perfiles archivados) no oculta
--   datos de un asesor. Los permisos por rol se aplicarán desde la
--   configuración del CRM.
-- - Rango de días [p_start_date, p_end_date] (ambos inclusive) y la base de
--   fecha que se elija. Las fechas con hora se pasan a días en p_time_zone (la
--   zona de quien consulta).
-- - Las facturas (public.invoices) son la base de las comisiones: asesor
--   (owner_id), fechas de emisión y pago, estados y totales calculados.
drop function if exists public.get_sales_reports(uuid, timestamptz, timestamptz, uuid, integer, integer);

-- Con sesión, solo la cuenta del usuario; sin sesión solo llega service_role
-- (anon no tiene permiso de ejecución).
create function oblicua_private.require_report_access(p_organization_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_organization_id is null then raise exception 'Se requiere la cuenta'; end if;
  if (select auth.uid()) is not null and p_organization_id is distinct from oblicua_private.current_organization_id() then
    raise exception 'No tienes acceso a esa cuenta' using errcode = '42501';
  end if;
end;
$$;
revoke all on function oblicua_private.require_report_access(uuid) from public, anon, authenticated;

-- Rango de días como instantes [desde, hasta) en la zona indicada.
create function oblicua_private.report_range(p_start_date date, p_end_date date, p_time_zone text)
returns tstzrange language plpgsql stable set search_path = '' as $$
begin
  if p_start_date is null or p_end_date is null then raise exception 'Se requiere el rango de fechas'; end if;
  if p_end_date < p_start_date then raise exception 'La fecha final debe ser igual o posterior a la inicial'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Zona horaria inválida: %', p_time_zone;
  end if;
  return tstzrange(p_start_date::timestamp at time zone p_time_zone, (p_end_date + 1)::timestamp at time zone p_time_zone, '[)');
end;
$$;
revoke all on function oblicua_private.report_range(date, date, text) from public, anon, authenticated;

-- Campos personalizados de un negocio como {field_key: valor}: número → number,
-- casilla → boolean, el resto (incluidos «Solo dígitos» y fechas) → string. Sin
-- vacíos ni valores o campos archivados.
create function oblicua_private.deal_custom_properties(p_deal_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(f.field_key, case
      when f.field_type = 'number' and v.value ~ '^-?[0-9]+(\.[0-9]+)?$' then to_jsonb(v.value::numeric)
      when f.field_type = 'checkbox' and v.value in ('true', 'false') then to_jsonb(v.value::boolean)
      else to_jsonb(v.value)
    end), '{}'::jsonb)
  from public.deal_custom_values v
  join public.custom_fields f on f.id = v.field_id and f.deleted_at is null
  where v.deal_id = p_deal_id and v.deleted_at is null and v.value <> ''
$$;
revoke all on function oblicua_private.deal_custom_properties(uuid) from public, anon, authenticated;

-- ─── Negocios ─────────────────────────────────────────────────────────────────
-- p_date_field: 'created' (creación del negocio) o 'closed' (cierre: emisión de
-- su primera factura emitida o pagada; sin factura no tiene cierre). Cada
-- negocio trae lo facturado y lo pagado de sus facturas.
create function public.get_sales_reports(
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
begin
  perform oblicua_private.require_report_access(p_organization_id);
  v_range := oblicua_private.report_range(p_start_date, p_end_date, p_time_zone);
  if p_date_field not in ('created', 'closed') then raise exception 'Base de fecha inválida: %', p_date_field; end if;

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
    and case when p_date_field = 'created' then d.created_at <@ v_range
      else inv.closed_on between p_start_date and p_end_date end
  order by d.created_at, d.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end;
$$;

-- ─── Facturas (base de comisiones) ────────────────────────────────────────────
-- p_date_field: 'issue' (emisión), 'paid' (pago; solo las pagadas tienen fecha)
-- o 'created' (registro en el CRM). p_statuses: por defecto emitidas y pagadas
-- (los borradores y las anuladas no son ventas). paid_total es el total si la
-- factura está pagada (el esquema no registra pagos parciales). Cada factura
-- trae el negocio de origen y sus campos personalizados.
create function public.get_invoice_reports(
  p_organization_id uuid,
  p_start_date date,
  p_end_date date,
  p_owner_id uuid default null,
  p_date_field text default 'paid',
  p_statuses text[] default array['issued', 'paid'],
  p_time_zone text default 'UTC',
  p_offset integer default 0,
  p_limit integer default 1000
)
returns table (
  id uuid,
  number text,
  status text,
  issue_date date,
  due_date date,
  paid_on date,
  created_at timestamptz,
  owner_id uuid,
  owner_name text,
  contact_id uuid,
  contact_name text,
  company_id uuid,
  company_name text,
  deal_id uuid,
  deal_name text,
  pipeline_id uuid,
  pipeline_name text,
  subtotal numeric,
  discount_total numeric,
  tax_total numeric,
  total numeric,
  paid_total numeric,
  deal_custom_properties jsonb,
  total_rows bigint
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
  select i.id, i.number, i.status, i.issue_date, i.due_date, i.paid_on, i.created_at,
    i.owner_id, nullif(btrim(p.first_name || ' ' || p.last_name), ''),
    i.contact_id, case when c.id is not null then btrim(c.first_name || ' ' || c.last_name) end,
    i.company_id, co.name, i.deal_id, d.name, d.pipeline_id, pl.name,
    i.subtotal::numeric, i.discount_total::numeric, i.tax_total::numeric, i.total::numeric,
    case when i.status = 'paid' then i.total else 0 end::numeric,
    case when d.id is not null then oblicua_private.deal_custom_properties(d.id) else '{}'::jsonb end,
    count(*) over ()
  from public.invoices i
  join public.profiles p on p.id = i.owner_id
  left join public.contacts c on c.id = i.contact_id
  left join public.companies co on co.id = i.company_id
  left join public.deals d on d.id = i.deal_id
  left join public.pipelines pl on pl.id = d.pipeline_id
  where i.organization_id = p_organization_id
    and i.deleted_at is null
    and i.status = any(p_statuses)
    and (p_owner_id is null or i.owner_id = p_owner_id)
    and case p_date_field
      when 'issue' then i.issue_date between p_start_date and p_end_date
      when 'paid' then i.paid_on between p_start_date and p_end_date
      else i.created_at <@ v_range end
  order by i.issue_date, i.number, i.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end;
$$;

revoke all on function public.get_sales_reports(uuid, date, date, uuid, text, text, integer, integer) from public, anon;
revoke all on function public.get_invoice_reports(uuid, date, date, uuid, text, text[], text, integer, integer) from public, anon;
grant execute on function public.get_sales_reports(uuid, date, date, uuid, text, text, integer, integer) to authenticated, service_role;
grant execute on function public.get_invoice_reports(uuid, date, date, uuid, text, text[], text, integer, integer) to authenticated, service_role;

commit;
