begin;

-- Orden «relevance» para los buscadores (global, selectores de registros): primero los
-- nombres que empiezan por el texto, luego los que tienen una palabra que empieza por él,
-- luego los que lo contienen y al final los que solo coinciden por otros campos (correo,
-- teléfono, dirección u otros campos abiertos). Dentro de cada grupo, por nombre.
-- Antes se ordenaba solo por nombre: al buscar «Simón», contactos con «Simón Bolívar» en la
-- dirección (Alba…, Alexander…) quedaban delante de los que se llaman Simón.
-- Mismo cuerpo que en 20261031090000_server_side_lists.sql salvo el caso 'relevance'.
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
  v_name text := case when p_object = 'contact' then $s$r.first_name || ' ' || r.last_name$s$ else 'r.name' end;
  v_folded text := format('oblicua_private.fold(%s)', v_name);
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

commit;
