begin;

-- Las vistas de lista y el tablero consultan solo la página visible: la
-- búsqueda, los filtros, el orden y los totales se resuelven aquí, no en el
-- navegador. Son de seguridad del invocador: la RLS limita a la propia empresa.

-- Texto sin mayúsculas ni tildes, para que «clinica» encuentre «Clínica».
create function oblicua_private.fold(value text)
returns text language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(value, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc')
$$;
revoke all on function oblicua_private.fold(text) from public, anon;
grant execute on function oblicua_private.fold(text) to authenticated;

-- «from … where …» común a la lista y al resumen por etapa. Parámetros:
-- $1 búsqueda, $2 propietario, $3 creado desde, $4 creado hasta, $5 pipeline,
-- $6 etapa, $7 campos que deben coincidir todos, $8 campos de los que basta uno
-- (ambos {id de campo: valor}).
create function oblicua_private.record_list_source(p_object text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_table text;
  v_values text;
  v_fk text;
  v_search text;
  v_deal text := 'true';
begin
  if p_object = 'contact' then
    v_table := 'contacts'; v_values := 'contact_custom_values'; v_fk := 'contact_id';
    v_search := $s$r.first_name || ' ' || r.last_name || ' ' || r.email || ' ' || r.phone$s$;
  elsif p_object = 'company' then
    v_table := 'companies'; v_values := 'company_custom_values'; v_fk := 'company_id';
    v_search := $s$r.name || ' ' || r.domain$s$;
  elsif p_object = 'deal' then
    v_table := 'deals'; v_values := 'deal_custom_values'; v_fk := 'deal_id';
    v_search := 'r.name';
    v_deal := '($5 is null or r.pipeline_id = $5) and ($6 is null or r.stage_id = $6)';
  else
    raise exception 'Tipo de registro no válido';
  end if;
  return format($q$
    from public.%1$I r
    where r.deleted_at is null
      and ($1 = '' or strpos(oblicua_private.fold(%2$s), oblicua_private.fold($1)) > 0)
      and ($2 is null or r.owner_id = $2)
      and ($3 is null or r.created_at >= $3)
      and ($4 is null or r.created_at <= $4)
      and %3$s
      and not exists (
        select 1 from jsonb_each_text($7) f
        where not exists (
          select 1 from public.%4$I v
          where v.%5$I = r.id and v.field_id = f.key::uuid and v.value = f.value and v.deleted_at is null))
      and ($8 = '{}'::jsonb or exists (
        select 1 from jsonb_each_text($8) f
        where exists (
          select 1 from public.%4$I v
          where v.%5$I = r.id and v.field_id = f.key::uuid and v.value = f.value and v.deleted_at is null)))
  $q$, v_table, v_search, v_deal, v_values, v_fk);
end;
$$;
revoke all on function oblicua_private.record_list_source(text) from public, anon;
grant execute on function oblicua_private.record_list_source(text) to authenticated;

-- Una página de ids ordenada y el total de registros que cumplen los filtros.
create function public.list_records(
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
  v_name text := case when p_object = 'contact' then $s$r.first_name || ' ' || r.last_name$s$ else 'r.name' end;
begin
  -- Solo columnas conocidas; cualquier otra ordena por fecha de creación.
  v_order := case
    when p_sort = 'name' then format('lower(%s)', v_name)
    when p_sort = 'email' and p_object = 'contact' then 'lower(r.email)'
    when p_sort = 'phone' and p_object = 'contact' then 'r.phone'
    when p_sort = 'domain' and p_object = 'company' then 'lower(r.domain)'
    when p_sort = 'amount' and p_object = 'deal' then 'r.amount'
    when p_sort = 'pipeline' and p_object = 'deal' then '(select lower(pl.name) from public.pipelines pl where pl.id = r.pipeline_id)'
    when p_sort = 'stage' and p_object = 'deal' then '(select s.position from public.pipeline_stages s where s.id = r.stage_id)'
    when p_sort = 'owner' then $s$(select lower(p.first_name || ' ' || p.last_name) from public.profiles p where p.id = r.owner_id)$s$
    when p_sort = 'lastActivityAt' then 'r.last_activity_at'
    else 'r.created_at'
  end;
  return query execute format(
    'select r.id, count(*) over () %s order by %s %s, r.id %s offset $9 limit $10',
    oblicua_private.record_list_source(p_object),
    v_order,
    -- Vacíos primero al subir, al final al bajar.
    case when p_desc then 'desc nulls last' else 'asc nulls first' end,
    case when p_desc then 'desc' else 'asc' end
  ) using coalesce(p_search, ''), p_owner, p_from, p_to, p_pipeline, p_stage,
    coalesce(p_all, '{}'::jsonb), coalesce(p_any, '{}'::jsonb),
    greatest(p_offset, 0), least(greatest(p_limit, 1), 200);
end;
$$;
revoke all on function public.list_records(text, text, uuid, timestamptz, timestamptz, uuid, uuid, jsonb, jsonb, text, boolean, integer, integer) from public, anon;
grant execute on function public.list_records(text, text, uuid, timestamptz, timestamptz, uuid, uuid, jsonb, jsonb, text, boolean, integer, integer) to authenticated;

-- Cantidad y valor de los negocios por etapa con los mismos filtros de la lista
-- (columnas del tablero, panel de inicio y configuración de pipelines).
create function public.deal_stage_summary(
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
  return query execute format(
    'select r.stage_id, count(*), coalesce(sum(r.amount), 0)::numeric %s group by r.stage_id',
    oblicua_private.record_list_source('deal')
  ) using coalesce(p_search, ''), p_owner, p_from, p_to, p_pipeline, null::uuid,
    coalesce(p_all, '{}'::jsonb), coalesce(p_any, '{}'::jsonb);
end;
$$;
revoke all on function public.deal_stage_summary(uuid, text, uuid, timestamptz, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.deal_stage_summary(uuid, text, uuid, timestamptz, timestamptz, jsonb, jsonb) to authenticated;

commit;
