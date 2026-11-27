begin;

-- Rendimiento de consultas que se degradaban al crecer la base (medido en
-- producción el 2026-11-13 con ~42 mil contactos y ~42 mil negocios):
--   1. Búsqueda por texto en listas, buscador global y selectores: 500–820 ms.
--      Calculaba oblicua_private.fold(...) fila por fila sobre toda la cuenta.
--   2. Orden de negocios por pipeline o etapa, y de registros por propietario:
--      ~820 ms. Una subconsulta por fila, cada una con su política RLS.
--   3. Auditoría: leía las ~400 mil filas en cada página porque la política era
--      un EXISTS correlacionado y no usaba audit_logs_org_time_idx.
--   4. Listas de facturas y tareas, y adjuntos de la cronología: traen también
--      las filas archivadas, así que los índices parciales (deleted_at is null)
--      no servían y cada consulta recorría la tabla completa.

-- ─── 1. Búsqueda por texto ───────────────────────────────────────────────────
-- El texto buscable ya normalizado (minúsculas, sin tildes) queda guardado en
-- la fila. Es el mismo texto que antes se calculaba en cada búsqueda. Ningún
-- trigger ni webhook serializa la fila completa, así que la columna no les
-- llega. Agregarla reescribe la tabla sin disparar triggers de fila.
alter table public.contacts add column search_text text
  generated always as (oblicua_private.fold(first_name || ' ' || last_name || ' ' || email || ' ' || phone)) stored;
alter table public.companies add column search_text text
  generated always as (oblicua_private.fold(name || ' ' || domain)) stored;
alter table public.deals add column search_text text
  generated always as (oblicua_private.fold(name || ' ' || amount::text)) stored;

create index contacts_search_idx on public.contacts
  using gin (search_text extensions.gin_trgm_ops) where deleted_at is null;
create index companies_search_idx on public.companies
  using gin (search_text extensions.gin_trgm_ops) where deleted_at is null;
create index deals_search_idx on public.deals
  using gin (search_text extensions.gin_trgm_ops) where deleted_at is null;

-- Ids de la cuenta del usuario cuyo texto base o algún campo abierto contiene el
-- texto. Es definer por la misma razón que custom_value_matches: las políticas
-- de las tablas no son «leakproof» e impiden usar el índice. No entrega datos, y
-- list_records solo cruza estos ids con los registros que el usuario puede ver.
create function oblicua_private.record_text_matches(p_object text, p_search text)
returns table (record_id uuid) language plpgsql stable security definer set search_path = '' rows 200 as $$
declare
  v_text text := oblicua_private.fold(btrim(p_search));
  v_table text := case p_object when 'contact' then 'contacts' when 'company' then 'companies' when 'deal' then 'deals' end;
begin
  if v_table is null then raise exception 'Tipo de registro no válido'; end if;
  if v_text = '' then return; end if;
  return query execute format($q$
    select r.id from public.%I r
    where r.deleted_at is null
      and r.organization_id = oblicua_private.current_organization_id()
      and r.search_text like $1
  $q$, v_table) using '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query select m.record_id from oblicua_private.custom_value_matches(p_object, p_search) m;
end;
$$;
revoke all on function oblicua_private.record_text_matches(text, text) from public, anon;
grant execute on function oblicua_private.record_text_matches(text, text) to authenticated;

-- ─── 2. Origen común de listas y resumen por etapa ───────────────────────────
-- Igual que en 20261117090000_search_custom_fields.sql salvo:
--   · la búsqueda usa record_text_matches (índice) en lugar de fold fila por fila;
--   · p_join agrega uniones para ordenar (pipeline, etapa, propietario).
drop function oblicua_private.record_list_source(text);
create function oblicua_private.record_list_source(p_object text, p_join text default '')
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
      and ($1 = '' or r.id in (select m.record_id from oblicua_private.record_text_matches(%5$L, $1) m))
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
revoke all on function oblicua_private.record_list_source(text, text) from public, anon;
grant execute on function oblicua_private.record_list_source(text, text) to authenticated;

-- Mismo cuerpo que en 20261126090000_search_relevance.sql salvo el orden por
-- pipeline, etapa y propietario, que ahora une las tablas en vez de consultarlas
-- por fila. Las uniones respetan las mismas políticas que las subconsultas.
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
    when p_sort = 'pipeline' and p_object = 'deal' then 'lower(sort_pl.name)'
    when p_sort = 'stage' and p_object = 'deal' then 'sort_st.position'
    when p_sort = 'owner' then $s$lower(sort_ow.first_name || ' ' || sort_ow.last_name)$s$
    when p_sort = 'lastActivityAt' then 'r.last_activity_at'
    else 'r.created_at'
  end;
  v_join := case
    when p_sort = 'pipeline' and p_object = 'deal' then 'left join public.pipelines sort_pl on sort_pl.id = r.pipeline_id'
    when p_sort = 'stage' and p_object = 'deal' then 'left join public.pipeline_stages sort_st on sort_st.id = r.stage_id'
    when p_sort = 'owner' then 'left join public.profiles sort_ow on sort_ow.id = r.owner_id'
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
    greatest(p_offset, 0), least(greatest(p_limit, 1), 200);
end;
$$;

-- Igual que en 20261031090000_server_side_lists.sql; se redefine porque cambió
-- la firma de record_list_source.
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
  return query execute format(
    'select r.stage_id, count(*), coalesce(sum(r.amount), 0)::numeric %s group by r.stage_id',
    oblicua_private.record_list_source('deal')
  ) using coalesce(p_search, ''), p_owner, p_from, p_to, p_pipeline, null::uuid,
    coalesce(p_all, '{}'::jsonb), coalesce(p_any, '{}'::jsonb);
end;
$$;

-- ─── 3. Auditoría ────────────────────────────────────────────────────────────
-- Mismo alcance que antes (administradores activos, solo su cuenta), escrito de
-- forma que la base filtre por org_id con el índice y evalúe el rol una vez.
drop policy audit_logs_read on public.audit_logs;
create policy audit_logs_read on public.audit_logs for select to authenticated
  using (org_id = (select oblicua_private.current_organization_id()) and (select oblicua_private.is_account_admin()));

-- ─── 4. Hijos que se leen incluyendo los archivados ──────────────────────────
-- Las facturas traen todas sus líneas y las tareas todos sus vínculos (y los
-- filtran en la app); la cronología pide adjuntos por nota sin filtrar
-- archivados. Los índices parciales existentes no aplican a esas consultas.
create index invoice_items_invoice_any_idx on public.invoice_items(invoice_id);
create index task_assignees_task_idx on public.task_assignees(task_id);
create index task_contacts_task_idx on public.task_contacts(task_id);
create index task_companies_task_idx on public.task_companies(task_id);
create index task_deals_task_idx on public.task_deals(task_id);
create index attachments_activity_any_idx on public.attachments(activity_id) where activity_id is not null;

commit;
