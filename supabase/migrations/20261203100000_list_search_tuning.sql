begin;

-- Ajuste de 20261203090000_query_performance.sql tras medirla en producción:
--   · La búsqueda por record_text_matches (índice de trigramas) bajó de ~820 a
--     ~180 ms, pero con textos cortos que coinciden con casi todo («ma» está en
--     gmail y hotmail: 93 % de los contactos) tardaba ~900 ms: buscaba cada id por
--     separado y luego recalculaba fold(nombre) por fila para la relevancia.
--     Filtrar directo por search_text, que ya está normalizado, recorre la cuenta
--     en ~20 ms con cualquier texto. Las políticas no son «leakproof» y no dejan
--     usar el índice desde list_records, así que el índice no aportaba: se quita.
--   · La relevancia sale de search_text (el nombre normalizado es su comienzo),
--     sin llamar a fold por fila.
--   · Orden por etapa: el planificador consultaba pipeline_stages (con su
--     política) una vez por negocio, ~800 ms. Las tablas de orden se leen una vez
--     (offset 0 impide que la subconsulta se aplane) y luego se unen.

drop function oblicua_private.record_text_matches(text, text);
drop index public.contacts_search_idx;
drop index public.companies_search_idx;
drop index public.deals_search_idx;

-- $11 es el patrón LIKE del texto buscado (normalizado y escapado), lo calcula
-- quien llama para no repetirlo por fila. $1 sigue siendo el texto tal cual.
create or replace function oblicua_private.record_list_source(p_object text, p_join text default '')
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_table text;
  v_values text;
  v_fk text;
  v_deal text := 'true';
begin
  if p_object = 'contact' then
    v_table := 'contacts'; v_values := 'contact_custom_values'; v_fk := 'contact_id';
  elsif p_object = 'company' then
    v_table := 'companies'; v_values := 'company_custom_values'; v_fk := 'company_id';
  elsif p_object = 'deal' then
    v_table := 'deals'; v_values := 'deal_custom_values'; v_fk := 'deal_id';
    v_deal := '($5 is null or r.pipeline_id = $5) and ($6 is null or r.stage_id = $6)';
  else
    raise exception 'Tipo de registro no válido';
  end if;
  return format($q$
    from public.%1$I r %6$s
    where r.deleted_at is null
      and ($1 = '' or r.search_text like $11
        or r.id in (select m.record_id from oblicua_private.custom_value_matches(%5$L, $1) m))
      and ($2 is null or r.owner_id = $2)
      and ($3 is null or r.created_at >= $3)
      and ($4 is null or r.created_at <= $4)
      and %2$s
      and not exists (
        select 1 from jsonb_each_text($7) f
        where not exists (
          select 1 from public.%3$I v
          where v.%4$I = r.id and v.field_id = f.key::uuid and v.value = f.value and v.deleted_at is null))
      and ($8 = '{}'::jsonb or exists (
        select 1 from jsonb_each_text($8) f
        where exists (
          select 1 from public.%3$I v
          where v.%4$I = r.id and v.field_id = f.key::uuid and v.value = f.value and v.deleted_at is null)))
  $q$, v_table, v_deal, v_values, v_fk, p_object, coalesce(p_join, ''));
end;
$$;

-- Patrón LIKE de «contiene el texto», sin tildes ni mayúsculas.
create function oblicua_private.search_pattern(p_search text)
returns text language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(oblicua_private.fold(btrim(coalesce(p_search, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;
revoke all on function oblicua_private.search_pattern(text) from public, anon;
grant execute on function oblicua_private.search_pattern(text) to authenticated;

create or replace function public.list_records(
  p_object text,
  p_search text default '',
  p_owner uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_pipeline uuid default null,
  p_stage uuid default null,
  p_all jsonb default '{}',
  p_any jsonb default '{}',
  p_sort text default 'createdAt',
  p_desc boolean default true,
  p_offset integer default 0,
  p_limit integer default 50
)
returns table (id uuid, total bigint)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_order text;
  v_join text := '';
  v_name text := case when p_object = 'contact' then $s$r.first_name || ' ' || r.last_name$s$ else 'r.name' end;
  -- search_text empieza por el nombre normalizado (fold conserva la longitud).
  v_folded text := format('left(r.search_text, char_length(%s))', v_name);
begin
  -- Solo columnas conocidas; cualquier otra ordena por fecha de creación.
  v_order := case
    when p_sort = 'name' then format('lower(%s)', v_name)
    -- $1 es el texto buscado. Sin texto, equivale a ordenar por nombre.
    when p_sort = 'relevance' then format($o$(case
        when $1 = '' then 0
        when left(%1$s, char_length(oblicua_private.fold(btrim($1)))) = oblicua_private.fold(btrim($1)) then 0
        when strpos(' ' || %1$s, ' ' || oblicua_private.fold(btrim($1))) > 0 then 1
        when strpos(%1$s, oblicua_private.fold(btrim($1))) > 0 then 2
        else 3 end), lower(%2$s)$o$, v_folded, v_name)
    when p_sort = 'email' and p_object = 'contact' then 'lower(r.email)'
    when p_sort = 'phone' and p_object = 'contact' then 'r.phone'
    when p_sort = 'domain' and p_object = 'company' then 'lower(r.domain)'
    when p_sort = 'amount' and p_object = 'deal' then 'r.amount'
    when p_sort = 'pipeline' and p_object = 'deal' then 'lower(sort_pl.name)'
    when p_sort = 'stage' and p_object = 'deal' then 'sort_st.position'
    when p_sort = 'owner' then $s$lower(sort_ow.first_name || ' ' || sort_ow.last_name)$s$
    when p_sort = 'lastActivityAt' then 'r.last_activity_at'
    else 'r.created_at'
  end;
  -- Las tablas de orden se leen una vez (offset 0) y se unen: así sus políticas
  -- se evalúan por fila de esas tablas pequeñas, no por cada registro.
  v_join := case
    when p_sort = 'pipeline' and p_object = 'deal' then
      'left join (select pl.id, pl.name from public.pipelines pl offset 0) sort_pl on sort_pl.id = r.pipeline_id'
    when p_sort = 'stage' and p_object = 'deal' then
      'left join (select st.id, st.position from public.pipeline_stages st offset 0) sort_st on sort_st.id = r.stage_id'
    when p_sort = 'owner' then
      'left join (select ow.id, ow.first_name, ow.last_name from public.profiles ow offset 0) sort_ow on sort_ow.id = r.owner_id'
    else ''
  end;
  return query execute format(
    'select r.id, count(*) over () %s order by %s %s, r.id %s offset $9 limit $10',
    oblicua_private.record_list_source(p_object, v_join),
    v_order,
    -- Vacíos primero al subir, al final al bajar.
    case when p_desc then 'desc nulls last' else 'asc nulls first' end,
    case when p_desc then 'desc' else 'asc' end
  ) using coalesce(p_search, ''), p_owner, p_from, p_to, p_pipeline, p_stage,
    coalesce(p_all, '{}'::jsonb), coalesce(p_any, '{}'::jsonb),
    greatest(p_offset, 0), least(greatest(p_limit, 1), 200),
    oblicua_private.search_pattern(p_search);
end;
$$;

create or replace function public.deal_stage_summary(
  p_pipeline uuid default null,
  p_search text default '',
  p_owner uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_all jsonb default '{}',
  p_any jsonb default '{}'
)
returns table (stage_id uuid, deals bigint, amount numeric)
language plpgsql stable security invoker set search_path = '' as $$
begin
  -- $9 y $10 (página) no se usan aquí; $11 es el patrón de búsqueda.
  return query execute format(
    'select r.stage_id, count(*), coalesce(sum(r.amount), 0)::numeric %s group by r.stage_id',
    oblicua_private.record_list_source('deal')
  ) using coalesce(p_search, ''), p_owner, p_from, p_to, p_pipeline, null::uuid,
    coalesce(p_all, '{}'::jsonb), coalesce(p_any, '{}'::jsonb), null::integer, null::integer,
    oblicua_private.search_pattern(p_search);
end;
$$;

commit;
