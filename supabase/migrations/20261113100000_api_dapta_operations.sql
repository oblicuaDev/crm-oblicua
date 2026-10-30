begin;

-- Operaciones de la API para reemplazar a HubSpot en los flujos de Dapta:
-- actualizar un contacto por id, notas, tareas, búsqueda de negocios con
-- filterGroups, adjuntos de un negocio, catálogo de productos y facturas.
-- Como las demás integration_*: solo service_role (desde crm-api), una
-- transacción cada una, a nombre de quien creó la llave, con los triggers de
-- validación de siempre. Errores: P0001 (datos inválidos) y P0002 (no encontrado).

create or replace function oblicua_private.api_scopes()
returns text[] language sql immutable set search_path = '' as $$
  select array['contacts:read', 'contacts:write', 'deals:read', 'deals:write', 'notes:write', 'tasks:write', 'invoices:read', 'invoices:write']
$$;

-- ─── Campos personalizados como los envía HubSpot ─────────────────────────────
-- Valor interno de una opción de HubSpot a partir de su etiqueta: minúsculas,
-- sin tildes y «_» en lugar de espacios y signos («Canadá» → «canada»,
-- «Estados Unidos» → «estados_unidos»). Coincide con todas las opciones
-- importadas de Visa Fácil.
create function oblicua_private.option_key(p_value text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(p_value), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9]+', '_', 'g'), '_')
$$;

-- Valor que se guarda: fecha en milisegundos → día en Bogotá; en una lista, el
-- valor interno de HubSpot → la etiqueta de la opción. Lo demás, tal cual (los
-- triggers de validación de cada tabla rechazan lo que no cumpla el tipo).
create function oblicua_private.integration_field_value(p_field_type text, p_options text[], p_value text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_field_type = 'date' and btrim(p_value) ~ '^\d{12,13}$'
      then ((to_timestamp(btrim(p_value)::bigint / 1000.0) at time zone 'America/Bogota')::date)::text
    when p_field_type = 'select' and not (p_value = any(p_options))
      then coalesce((select o from unnest(p_options) o where oblicua_private.option_key(o) = oblicua_private.option_key(p_value) limit 1), p_value)
    else p_value
  end
$$;

-- null o "" vacían el campo (se archiva el valor).
create or replace function oblicua_private.integration_custom_values(p_organization_id uuid, p_user_id uuid, p_object_type text, p_object_id uuid, p_values jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  unknown text;
  field record;
begin
  if p_values is null or p_values = '{}'::jsonb then return; end if;
  select k into unknown from jsonb_object_keys(p_values) k
  where not exists (select 1 from public.custom_fields f where f.organization_id = p_organization_id
    and f.object_type = p_object_type and f.field_key = k and f.deleted_at is null)
  limit 1;
  if unknown is not null then raise exception 'Campo personalizado desconocido: %', unknown; end if;
  for field in
    select f.id, oblicua_private.integration_field_value(f.field_type, f.options, kv.value) as value from jsonb_each_text(p_values) kv
    join public.custom_fields f on f.organization_id = p_organization_id and f.object_type = p_object_type and f.field_key = kv.key and f.deleted_at is null
  loop
    if field.value is null or btrim(field.value) = '' then
      execute format('update public.%I set deleted_at = now(), deleted_by = $1 where %I = $2 and field_id = $3 and deleted_at is null',
        p_object_type || '_custom_values', p_object_type || '_id')
      using p_user_id, p_object_id, field.id;
    else
      execute format(
        'insert into public.%I(organization_id, %I, field_id, value, created_by) values ($1, $2, $3, $4, $5)
         on conflict (%I, field_id) do update set value = excluded.value, deleted_at = null, deleted_by = null',
        p_object_type || '_custom_values', p_object_type || '_id', p_object_type || '_id')
      using p_organization_id, p_object_id, field.id, field.value, p_user_id;
    end if;
  end loop;
end;
$$;

-- Registros indicados en contact_ids, company_ids y deal_ids: todos activos y de la cuenta.
create function oblicua_private.integration_require_records(p_organization_id uuid, p_input jsonb)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements_text(coalesce(p_input->'contact_ids', '[]'::jsonb)) x
      where not exists (select 1 from public.contacts c where c.id = x::uuid and c.organization_id = p_organization_id and c.deleted_at is null)) then
    raise exception 'Algún contacto de contact_ids no existe en la cuenta';
  end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p_input->'company_ids', '[]'::jsonb)) x
      where not exists (select 1 from public.companies c where c.id = x::uuid and c.organization_id = p_organization_id and c.deleted_at is null)) then
    raise exception 'Alguna empresa de company_ids no existe en la cuenta';
  end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p_input->'deal_ids', '[]'::jsonb)) x
      where not exists (select 1 from public.deals d where d.id = x::uuid and d.organization_id = p_organization_id and d.deleted_at is null)) then
    raise exception 'Algún negocio de deal_ids no existe en la cuenta';
  end if;
end;
$$;

-- Productos en las respuestas de la API (misma forma que el `data` de los webhooks).
create or replace function public.integration_objects(p_organization_id uuid, p_object_type text, p_ids uuid[])
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  table_name text := case p_object_type when 'contact' then 'contacts' when 'company' then 'companies'
    when 'deal' then 'deals' when 'product' then 'products' when 'invoice' then 'invoices' when 'task' then 'tasks' end;
begin
  if table_name is null then raise exception 'Tipo de registro inválido'; end if;
  return query execute format(
    'select oblicua_private.webhook_object($1, x.id) from unnest($2) with ordinality as x(id, n)
     where exists (select 1 from public.%I r where r.id = x.id and r.organization_id = $3 and r.deleted_at is null)
     order by x.n', table_name)
  using p_object_type, p_ids, p_organization_id;
end;
$$;

-- ─── Contacto por id ──────────────────────────────────────────────────────────
-- Solo cambia lo que llega (también el correo, que en HubSpot se captura después).
create function public.integration_update_contact(p_organization_id uuid, p_user_id uuid, p_contact_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_contact public.contacts;
  v_owner uuid;
begin
  select * into current_contact from public.contacts c
  where c.id = p_contact_id and c.organization_id = p_organization_id and c.deleted_at is null for update;
  if current_contact.id is null then raise exception 'Contacto no encontrado' using errcode = 'P0002'; end if;
  if p_input->>'owner_email' is not null then
    v_owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if v_owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  update public.contacts c set
    first_name = coalesce(nullif(btrim(p_input->>'first_name'), ''), c.first_name),
    last_name = coalesce(nullif(btrim(p_input->>'last_name'), ''), c.last_name),
    email = coalesce(lower(nullif(btrim(p_input->>'email'), '')), c.email),
    phone = coalesce(nullif(btrim(p_input->>'phone'), ''), c.phone),
    owner_id = coalesce(v_owner, c.owner_id)
  where c.id = p_contact_id;
  perform oblicua_private.integration_custom_values(p_organization_id, p_user_id, 'contact', p_contact_id, p_input->'custom_fields');
  return oblicua_private.webhook_object('contact', p_contact_id);
end;
$$;

-- ─── Notas ────────────────────────────────────────────────────────────────────
-- Una nota por registro (las actividades tienen un solo registro «Para»), con el
-- mismo texto: así aparece en la cronología de cada uno, como en HubSpot.
-- p_input: body_html (ya escapado por crm-api), created_at, contact_ids, company_ids, deal_ids.
create function public.integration_create_notes(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform oblicua_private.integration_require_records(p_organization_id, p_input);
  with targets as (
    select 'contact' as kind, x::uuid as id from jsonb_array_elements_text(coalesce(p_input->'contact_ids', '[]'::jsonb)) x
    union all select 'company', x::uuid from jsonb_array_elements_text(coalesce(p_input->'company_ids', '[]'::jsonb)) x
    union all select 'deal', x::uuid from jsonb_array_elements_text(coalesce(p_input->'deal_ids', '[]'::jsonb)) x
  ), inserted as (
    insert into public.activities(organization_id, activity_type, contact_id, company_id, deal_id, body_html, created_by, created_at)
    select p_organization_id, 'note', case when t.kind = 'contact' then t.id end, case when t.kind = 'company' then t.id end,
      case when t.kind = 'deal' then t.id end, p_input->>'body_html', p_user_id, coalesce((p_input->>'created_at')::timestamptz, now())
    from targets t
    returning id, contact_id, company_id, deal_id, created_at
  )
  select jsonb_agg(jsonb_build_object('id', i.id,
      'object_type', case when i.contact_id is not null then 'contact' when i.company_id is not null then 'company' else 'deal' end,
      'object_id', coalesce(i.contact_id, i.company_id, i.deal_id), 'created_at', i.created_at))
  into result from inserted i;
  return coalesce(result, '[]'::jsonb);
end;
$$;

-- ─── Tareas ───────────────────────────────────────────────────────────────────
-- p_input: title, description, type (id, clave de sistema o nombre), due_at,
-- assignee_emails (sin responsables: quien creó la llave), contact_ids, company_ids, deal_ids.
create function public.integration_create_task(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_type uuid;
  v_task uuid;
  v_email text;
  v_user uuid;
  assignees uuid[] := '{}';
begin
  select t.id into v_type from public.task_types t
  where t.organization_id = p_organization_id and t.deleted_at is null
    and (p_input->>'type' is null or t.id::text = lower(btrim(p_input->>'type')) or t.system_key = lower(btrim(p_input->>'type'))
      or lower(t.name) = lower(btrim(p_input->>'type')))
  order by t.position, t.created_at limit 1;
  if v_type is null then raise exception 'Tipo de tarea no encontrado: %', coalesce(p_input->>'type', '(ninguno activo)'); end if;
  for v_email in select jsonb_array_elements_text(coalesce(p_input->'assignee_emails', '[]'::jsonb)) loop
    v_user := oblicua_private.integration_user(p_organization_id, v_email);
    if v_user is null then raise exception 'El responsable % no es un usuario activo de la cuenta', v_email; end if;
    assignees := assignees || v_user;
  end loop;
  if cardinality(assignees) = 0 then assignees := array[p_user_id]; end if;
  perform oblicua_private.integration_require_records(p_organization_id, p_input);

  insert into public.tasks(organization_id, title, description, task_type_id, due_at, created_by)
  values (p_organization_id, btrim(p_input->>'title'), nullif(btrim(p_input->>'description'), ''), v_type,
    (p_input->>'due_at')::timestamptz, p_user_id)
  returning id into v_task;
  insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
  select p_organization_id, v_task, x::uuid, p_user_id from jsonb_array_elements_text(coalesce(p_input->'contact_ids', '[]'::jsonb)) x;
  insert into public.task_companies(organization_id, task_id, company_id, created_by)
  select p_organization_id, v_task, x::uuid, p_user_id from jsonb_array_elements_text(coalesce(p_input->'company_ids', '[]'::jsonb)) x;
  insert into public.task_deals(organization_id, task_id, deal_id, created_by)
  select p_organization_id, v_task, x::uuid, p_user_id from jsonb_array_elements_text(coalesce(p_input->'deal_ids', '[]'::jsonb)) x;
  -- Responsables al final y en una sola sentencia, como en la interfaz y en
  -- apply_deal_automation: un solo envío al calendario y el aviso de asignación.
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  select p_organization_id, v_task, u, p_user_id from unnest(assignees) u;
  return oblicua_private.webhook_object('task', v_task);
end;
$$;

-- ─── Búsqueda de negocios ─────────────────────────────────────────────────────
-- Valor de un filtro como literal SQL del tipo de la propiedad. Las fechas
-- aceptan YYYY-MM-DD o milisegundos Unix (día en Bogotá, como los flujos de
-- HubSpot); etapa y pipeline, id o nombre (todas las coincidencias).
create function oblicua_private.deal_search_literal(p_kind text, p_value text, p_organization_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  ids uuid[];
  value text := btrim(p_value);
begin
  if p_kind = 'number' then return format('%L::numeric', value::numeric); end if;
  if p_kind = 'date' then
    return format('%L::date', case when value ~ '^\d{12,13}$'
      then (to_timestamp(value::bigint / 1000.0) at time zone 'America/Bogota')::date else value::date end);
  end if;
  if p_kind = 'timestamp' then
    return format('%L::timestamptz', case when value ~ '^\d{12,13}$' then to_timestamp(value::bigint / 1000.0) else value::timestamptz end);
  end if;
  if p_kind = 'uuid' then return format('%L::uuid', value::uuid); end if;
  if p_kind in ('stage', 'pipeline') then
    if value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      ids := array[value::uuid];
    elsif p_kind = 'stage' then
      ids := array(select s.id from public.pipeline_stages s where s.organization_id = p_organization_id and s.deleted_at is null and lower(s.name) = lower(value));
    else
      ids := array(select p.id from public.pipelines p where p.organization_id = p_organization_id and p.deleted_at is null and lower(p.name) = lower(value));
    end if;
    if cardinality(ids) = 0 then raise exception '% no encontrado: %', case p_kind when 'stage' then 'Etapa' else 'Pipeline' end, value; end if;
    return format('%L::uuid[]', ids);
  end if;
  return format('%L', value);
end;
$$;

-- Negocios activos de la cuenta que cumplen los filtros (grupos con O, filtros
-- con Y), del más reciente al más antiguo. p_search: el DealSearch de crm-api
-- (filter_groups, limit, offset); los operadores ya vienen validados.
create function public.integration_search_deals(p_organization_id uuid, p_search jsonb)
returns table(deal_id uuid, total bigint) language plpgsql stable security definer set search_path = '' as $$
declare
  standard jsonb := '{"id":"uuid","name":"text","amount":"number","pipeline_id":"pipeline","stage_id":"stage","owner_id":"uuid","created_at":"timestamp","updated_at":"timestamp"}';
  group_item jsonb;
  filter jsonb;
  groups text[] := '{}';
  conditions text[];
  field record;
  kind text;
  expr text;
  op text;
  lit text;
  lits text[];
  cond text;
  is_set boolean;
begin
  for group_item in select * from jsonb_array_elements(coalesce(p_search->'filter_groups', '[]'::jsonb)) loop
    conditions := '{}';
    for filter in select * from jsonb_array_elements(group_item->'filters') loop
      op := filter->>'operator';
      if standard ? (filter->>'property') then
        kind := standard->>(filter->>'property');
        expr := 'd.' || quote_ident(filter->>'property');
      else
        select f.id, f.field_type into field from public.custom_fields f
        where f.organization_id = p_organization_id and f.object_type = 'deal' and f.field_key = filter->>'property' and f.deleted_at is null;
        if field.id is null then raise exception 'Propiedad desconocida: %', filter->>'property'; end if;
        kind := case field.field_type when 'number' then 'number' when 'date' then 'date' else 'text' end;
        expr := format('(select v.value from public.deal_custom_values v where v.deal_id = d.id and v.field_id = %L and v.deleted_at is null)', field.id);
        if kind = 'number' then expr := expr || '::numeric'; elsif kind = 'date' then expr := expr || '::date'; end if;
      end if;
      is_set := kind in ('stage', 'pipeline');

      if op = 'HAS_PROPERTY' then cond := expr || ' is not null';
      elsif op = 'NOT_HAS_PROPERTY' then cond := expr || ' is null';
      elsif op in ('IN', 'NOT_IN', 'EQ', 'NEQ') then
        lits := array(select oblicua_private.deal_search_literal(kind, v, p_organization_id)
          from jsonb_array_elements_text(case when op in ('IN', 'NOT_IN') then filter->'values' else jsonb_build_array(filter->>'value') end) v);
        if is_set then
          cond := format('%s = any(%s)', expr, (select string_agg(l, ' || ') from unnest(lits) l));
        elsif kind = 'text' then
          cond := format('lower(%s) in (%s)', expr, (select string_agg('lower(' || l || ')', ', ') from unnest(lits) l));
        else
          cond := format('%s in (%s)', expr, array_to_string(lits, ', '));
        end if;
        -- Como en HubSpot, «distinto de» incluye los negocios sin valor.
        if op in ('NOT_IN', 'NEQ') then cond := format('(%s is null or not (%s))', expr, cond); end if;
      elsif is_set or kind = 'uuid' then
        raise exception 'El operador % no aplica a %', op, filter->>'property';
      elsif op = 'CONTAINS_TOKEN' then
        if kind <> 'text' then raise exception 'CONTAINS_TOKEN solo aplica a propiedades de texto'; end if;
        cond := format('%s ilike %L', expr, '%' || replace(replace(replace(filter->>'value', '\', '\\'), '%', '\%'), '_', '\_') || '%');
      elsif op = 'BETWEEN' then
        cond := format('%s between %s and %s', expr, oblicua_private.deal_search_literal(kind, filter->>'value', p_organization_id),
          oblicua_private.deal_search_literal(kind, filter->>'high_value', p_organization_id));
      else
        lit := oblicua_private.deal_search_literal(kind, filter->>'value', p_organization_id);
        cond := format('%s %s %s', expr, case op when 'LT' then '<' when 'LTE' then '<=' when 'GT' then '>' when 'GTE' then '>=' end, lit);
      end if;
      conditions := conditions || cond;
    end loop;
    groups := groups || ('(' || array_to_string(conditions, ' and ') || ')');
  end loop;
  return query execute format(
    'select d.id, count(*) over () from public.deals d
     where d.organization_id = $1 and d.deleted_at is null %s
     order by d.created_at desc, d.id limit $2 offset $3',
    case when cardinality(groups) > 0 then 'and (' || array_to_string(groups, ' or ') || ')' else '' end)
  using p_organization_id, coalesce((p_search->>'limit')::integer, 50), coalesce((p_search->>'offset')::integer, 0);
end;
$$;

-- ─── Adjuntos de un negocio ───────────────────────────────────────────────────
-- crm-api firma la URL de cada uno. hubspot_property: la propiedad de HubSpot de
-- la que vino el archivo al importar (archivo_asesoria_premium…), si se sabe: la
-- importación los guardó como <cuenta>/hubspot/<file_id>.<ext> y el archivo
-- histórico conserva el file_id en las propiedades del negocio.
create function public.integration_deal_attachments(p_organization_id uuid, p_deal_id uuid)
returns table(id uuid, file_name text, mime_type text, size_bytes bigint, storage_path text, created_at timestamptz, hubspot_property text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.deals d where d.id = p_deal_id and d.organization_id = p_organization_id and d.deleted_at is null) then
    raise exception 'Negocio no encontrado' using errcode = 'P0002';
  end if;
  return query
  select a.id, a.file_name, a.mime_type, a.size_bytes, a.storage_path, a.created_at,
    (select p.key from hubspot_archive.records r, jsonb_each_text(r.properties) p
     where r.organization_id = a.organization_id and r.object_type = 'deals' and r.crm_table = 'deals' and r.crm_id = a.deal_id
       and p.key in ('archivo_asesoria_premium', 'comprobante_de_pago', 'formularios_del_pais', 'otros_documentos', 'soporte_pago_aranceles')
       and exists (select 1 from regexp_split_to_table(p.value, ';') file_id
         where btrim(file_id) <> '' and a.storage_path like a.organization_id::text || '/hubspot/' || btrim(file_id) || '.%')
     limit 1)
  from public.attachments a
  where a.organization_id = p_organization_id and a.deal_id = p_deal_id and a.deleted_at is null
  order by a.created_at desc;
end;
$$;

-- ─── Facturas ─────────────────────────────────────────────────────────────────
-- Siguiente número de la cuenta: misma regla que public.next_invoice_number
-- (prefijo de la última y mayor número con ese prefijo), sin sesión de usuario.
create function oblicua_private.next_invoice_number_for(p_organization_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  with last as (
    select left(number, length(number) - length(substring(number from '[0-9]+$'))) as prefix,
      length(substring(number from '[0-9]+$')) as width
    from public.invoices
    where organization_id = p_organization_id and deleted_at is null and number ~ '[0-9]+$'
    order by created_at desc, number desc
    limit 1
  ), next as (
    select l.prefix, l.width, max(substring(i.number from length(l.prefix) + 1)::numeric) + 1 as value
    from last l join public.invoices i on i.organization_id = p_organization_id and i.deleted_at is null
      and left(i.number, length(l.prefix)) = l.prefix and substring(i.number from length(l.prefix) + 1) ~ '^[0-9]+$'
    group by l.prefix, l.width
  )
  select prefix || lpad(value::text, greatest(width, length(value::text)), '0') from next
$$;

-- Borrador con sus líneas y, con status = issued, emitida en la misma transacción
-- (dispara invoice.issued). Las líneas con producto copian nombre, unidad,
-- precio e IVA del catálogo salvo que vengan en la línea, como en la interfaz.
create function public.integration_create_invoice(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := p_user_id;
  v_number text;
  v_invoice uuid;
  missing text;
begin
  -- Una factura a la vez por cuenta: el número siguiente no se repite entre llamadas simultáneas.
  perform pg_advisory_xact_lock(hashtextextended('invoice_number:' || p_organization_id::text, 0));
  if p_input->>'owner_email' is not null then
    v_owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if v_owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  perform oblicua_private.integration_require_records(p_organization_id, jsonb_build_object(
    'contact_ids', jsonb_path_query_array(p_input, '$.contact_id ? (@ != null)'),
    'company_ids', jsonb_path_query_array(p_input, '$.company_id ? (@ != null)'),
    'deal_ids', jsonb_path_query_array(p_input, '$.deal_id ? (@ != null)')));
  v_number := coalesce(nullif(btrim(p_input->>'number'), ''), oblicua_private.next_invoice_number_for(p_organization_id));
  if v_number is null then raise exception 'Indica number: la cuenta aún no tiene facturas de las que seguir la numeración'; end if;

  select coalesce(i->>'product_id', i->>'product_code') into missing
  from jsonb_array_elements(p_input->'items') i
  where (i->>'product_id' is not null or i->>'product_code' is not null)
    and not exists (select 1 from public.products p where p.organization_id = p_organization_id and p.deleted_at is null
      and (p.id::text = i->>'product_id' or (i->>'product_id' is null and lower(p.code) = lower(btrim(i->>'product_code')))))
  limit 1;
  if missing is not null then raise exception 'Producto no encontrado: %', missing; end if;

  insert into public.invoices(organization_id, created_by, number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes,
    client_document, client_contact_info, seller_name, point_of_sale)
  values (p_organization_id, p_user_id, v_number, coalesce((p_input->>'issue_date')::date, (now() at time zone 'America/Bogota')::date),
    (p_input->>'due_date')::date, v_owner, (p_input->>'contact_id')::uuid, (p_input->>'company_id')::uuid, (p_input->>'deal_id')::uuid,
    nullif(btrim(p_input->>'notes'), ''), nullif(btrim(p_input->>'client_document'), ''), nullif(btrim(p_input->>'client_contact_info'), ''),
    nullif(btrim(p_input->>'seller_name'), ''), nullif(btrim(p_input->>'point_of_sale'), ''))
  returning id into v_invoice;

  insert into public.invoice_items(organization_id, created_by, invoice_id, product_id, position, name, description, unit,
    quantity, unit_price, discount_pct, tax_rate)
  select p_organization_id, p_user_id, v_invoice, p.id, (t.n - 1)::integer, btrim(coalesce(t.item->>'name', p.name)),
    nullif(btrim(t.item->>'description'), ''), nullif(btrim(coalesce(t.item->>'unit', p.unit)), ''), (t.item->>'quantity')::numeric,
    coalesce((t.item->>'unit_price')::numeric, p.unit_price), coalesce((t.item->>'discount_pct')::numeric, 0),
    coalesce((t.item->>'tax_rate')::numeric, p.tax_rate, 0)
  from jsonb_array_elements(p_input->'items') with ordinality as t(item, n)
  left join lateral (
    select pr.* from public.products pr
    where pr.organization_id = p_organization_id and pr.deleted_at is null
      and (pr.id::text = t.item->>'product_id' or (t.item->>'product_id' is null and lower(pr.code) = lower(btrim(t.item->>'product_code'))))
    order by pr.is_active desc, pr.created_at limit 1
  ) p on true;

  if p_input->>'status' = 'issued' then
    update public.invoices set status = 'issued' where id = v_invoice;
  end if;
  return oblicua_private.webhook_object('invoice', v_invoice);
end;
$$;

revoke all on function oblicua_private.option_key(text), oblicua_private.integration_field_value(text, text[], text),
  oblicua_private.integration_require_records(uuid, jsonb), oblicua_private.deal_search_literal(text, text, uuid),
  oblicua_private.next_invoice_number_for(uuid) from public, anon, authenticated;
revoke all on function public.integration_update_contact(uuid, uuid, uuid, jsonb), public.integration_create_notes(uuid, uuid, jsonb),
  public.integration_create_task(uuid, uuid, jsonb), public.integration_search_deals(uuid, jsonb),
  public.integration_deal_attachments(uuid, uuid), public.integration_create_invoice(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.integration_update_contact(uuid, uuid, uuid, jsonb), public.integration_create_notes(uuid, uuid, jsonb),
  public.integration_create_task(uuid, uuid, jsonb), public.integration_search_deals(uuid, jsonb),
  public.integration_deal_attachments(uuid, uuid), public.integration_create_invoice(uuid, uuid, jsonb)
  to service_role;

commit;
