begin;

-- ─── Informes de ventas: negocios con sus campos personalizados ───────────────
-- Base de los informes de seguimiento comercial y comisiones. Devuelve los
-- negocios de un rango con sus propiedades estándar y un objeto
-- custom_properties {field_key: valor} armado con jsonb_object_agg, para que el
-- cliente filtre, sume y agrupe por los campos que defina cada cuenta (p. ej.
-- un campo «numero_factura» o un pipeline «Cotizaciones»): nada de esto se
-- nombra aquí.
--
-- - Rango por fecha de creación del negocio, [p_start_date, p_end_date) (el
--   negocio aún no guarda cuándo se ganó o perdió).
-- - Valores tipados según el campo: número → number, casilla → boolean, el
--   resto (incluidos «Solo dígitos» y fechas AAAA-MM-DD) → string. Los vacíos,
--   los valores archivados y los campos archivados no se incluyen.
-- - Paginado (máx. 1000 por página, el max_rows de la API) con el total en
--   cada fila; orden estable por creación e id.
-- - Seguridad del invocador: la RLS limita a la cuenta del usuario. Con sesión,
--   pedir otra cuenta es un error explícito en vez de un informe vacío.
create function public.get_sales_reports(
  p_organization_id uuid,
  p_start_date timestamptz,
  p_end_date timestamptz,
  p_owner_id uuid default null,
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
  custom_properties jsonb,
  total bigint
)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if p_organization_id is null or p_start_date is null or p_end_date is null then
    raise exception 'Se requieren la cuenta y el rango de fechas';
  end if;
  if p_end_date <= p_start_date then
    raise exception 'La fecha final debe ser posterior a la inicial';
  end if;
  if (select auth.uid()) is not null and p_organization_id is distinct from oblicua_private.current_organization_id() then
    raise exception 'No tienes acceso a esa cuenta' using errcode = '42501';
  end if;

  return query
  select d.id, d.name, d.amount, d.pipeline_id, pl.name, d.stage_id, s.name, s.outcome,
    d.owner_id, nullif(btrim(p.first_name || ' ' || p.last_name), ''), d.created_at, d.last_activity_at,
    coalesce(cp.properties, '{}'::jsonb), count(*) over ()
  from public.deals d
  join public.pipelines pl on pl.id = d.pipeline_id
  join public.pipeline_stages s on s.id = d.stage_id
  -- Un perfil archivado no es visible con la RLS: el nombre queda null.
  left join public.profiles p on p.id = d.owner_id
  -- Un objeto por negocio (sin multiplicar filas): la subconsulta usa el índice único (deal_id, field_id).
  left join lateral (
    select jsonb_object_agg(f.field_key, case
        when f.field_type = 'number' and v.value ~ '^-?[0-9]+(\.[0-9]+)?$' then to_jsonb(v.value::numeric)
        when f.field_type = 'checkbox' and v.value in ('true', 'false') then to_jsonb(v.value::boolean)
        else to_jsonb(v.value)
      end) as properties
    from public.deal_custom_values v
    join public.custom_fields f on f.id = v.field_id and f.deleted_at is null
    where v.deal_id = d.id and v.deleted_at is null and v.value <> ''
  ) cp on true
  where d.organization_id = p_organization_id
    and d.deleted_at is null
    and d.created_at >= p_start_date and d.created_at < p_end_date
    and (p_owner_id is null or d.owner_id = p_owner_id)
  order by d.created_at, d.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end;
$$;
revoke all on function public.get_sales_reports(uuid, timestamptz, timestamptz, uuid, integer, integer) from public, anon;
grant execute on function public.get_sales_reports(uuid, timestamptz, timestamptz, uuid, integer, integer) to authenticated, service_role;

commit;
