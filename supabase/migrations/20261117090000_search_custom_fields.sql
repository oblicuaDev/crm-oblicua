begin;

-- Los buscadores de las vistas también encuentran por campos abiertos: texto,
-- texto multilínea, número y solo dígitos, incluidos los personalizados (p. ej.
-- la cédula). Listas, casillas y fechas siguen en los filtros.
create extension if not exists pg_trgm with schema extensions;

-- Sin estos índices cada búsqueda recorrería todos los valores de la cuenta.
create index contact_custom_values_search_idx on public.contact_custom_values
  using gin (oblicua_private.fold(value) extensions.gin_trgm_ops) where deleted_at is null;
create index company_custom_values_search_idx on public.company_custom_values
  using gin (oblicua_private.fold(value) extensions.gin_trgm_ops) where deleted_at is null;
create index deal_custom_values_search_idx on public.deal_custom_values
  using gin (oblicua_private.fold(value) extensions.gin_trgm_ops) where deleted_at is null;

-- Ids con un valor abierto que contiene el texto, dentro de la cuenta del
-- usuario. Es definer porque las políticas de las tablas de valores no son
-- «leakproof» e impiden usar el índice (5 s frente a milisegundos). No entrega
-- valores, y list_records solo cruza estos ids con los registros que el usuario
-- puede ver. Menos de 3 caracteres no usa trigramas: busca solo en campos base.
create function oblicua_private.custom_value_matches(p_object text, p_search text)
returns table (record_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  v_text text := oblicua_private.fold(btrim(p_search));
  v_table text := case p_object when 'contact' then 'contact_custom_values' when 'company' then 'company_custom_values' when 'deal' then 'deal_custom_values' end;
  v_fk text := p_object || '_id';
begin
  if v_table is null then raise exception 'Tipo de registro no válido'; end if;
  if char_length(v_text) < 3 then return; end if;
  return query execute format($q$
    select v.%2$I from public.%1$I v
    join public.custom_fields cf on cf.id = v.field_id
    where v.deleted_at is null and cf.deleted_at is null
      and v.organization_id = oblicua_private.current_organization_id()
      and cf.field_type in ('text', 'textarea', 'number', 'digits')
      and oblicua_private.fold(v.value) like %3$L
  $q$, v_table, v_fk, '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%');
end;
$$;
revoke all on function oblicua_private.custom_value_matches(text, text) from public, anon;
grant execute on function oblicua_private.custom_value_matches(text, text) to authenticated;

create or replace function oblicua_private.record_list_source(p_object text)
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
    v_search := $s$r.name || ' ' || r.amount::text$s$;
    v_deal := '($5 is null or r.pipeline_id = $5) and ($6 is null or r.stage_id = $6)';
  else
    raise exception 'Tipo de registro no válido';
  end if;
  return format($q$
    from public.%1$I r
    where r.deleted_at is null
      and ($1 = '' or strpos(oblicua_private.fold(%2$s), oblicua_private.fold($1)) > 0
        or r.id in (select m.record_id from oblicua_private.custom_value_matches(%6$L, $1) m))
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
  $q$, v_table, v_search, v_deal, v_values, v_fk, p_object);
end;
$$;

commit;
