begin;

-- Eventos de webhooks con los mismos tipos de suscripción que HubSpot:
--   <objeto>.creation | .deletion | .restore | .propertyChange | .associationChange
-- para contactos, empresas, negocios y productos (sin associationChange). Los
-- cambios de propiedad se suscriben por propiedad (estándar o personalizada) y
-- llegan uno por propiedad, como en HubSpot. Se conservan los eventos propios
-- de etapas, facturas y tareas.

-- ─── Catálogo (réplica en src/lib/integrationRepository.ts) ──────────────────
create or replace function oblicua_private.webhook_event_types()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'contact.creation', 'contact.deletion', 'contact.restore', 'contact.propertyChange', 'contact.associationChange',
    'company.creation', 'company.deletion', 'company.restore', 'company.propertyChange', 'company.associationChange',
    'deal.creation', 'deal.deletion', 'deal.restore', 'deal.propertyChange', 'deal.associationChange',
    'deal.stage_changed', 'deal.won', 'deal.lost',
    'product.creation', 'product.deletion', 'product.restore', 'product.propertyChange',
    'invoice.issued', 'invoice.paid', 'invoice.cancelled',
    'task.created', 'task.completed'
  ]
$$;

-- Las propiedades estándar de cada objeto son los argumentos de sus triggers
-- (más abajo); los campos personalizados se suscriben por su clave.

-- Eventos del catálogo; cada propiedad es '<objeto>.<propiedad>' de un objeto
-- suscrito a propertyChange, y cada propertyChange tiene al menos una propiedad.
create function oblicua_private.webhook_subscription_valid(p_events text[], p_properties text[])
returns boolean language sql immutable set search_path = '' as $$
  select p_events <@ oblicua_private.webhook_event_types()
    and not exists (select 1 from unnest(p_properties) p
      where p !~ '^(contact|company|deal|product)\.[a-z][a-z0-9_]{0,63}$'
        or not (split_part(p, '.', 1) || '.propertyChange' = any(p_events)))
    and not exists (select 1 from unnest(p_events) e
      where e like '%.propertyChange'
        and not exists (select 1 from unnest(p_properties) p where split_part(p, '.', 1) = split_part(e, '.', 1)))
$$;

-- ─── Destinos: propiedades suscritas y migración de los nombres anteriores ────
alter table public.webhook_endpoints drop constraint webhook_endpoints_events_check;
alter table public.webhook_endpoints add column properties text[] not null default '{}';

-- created → creation; updated → propertyChange de todas las propiedades que antes lo disparaban.
update public.webhook_endpoints e set
  events = (select array_agg(distinct case
      when ev in ('contact.created', 'company.created', 'deal.created') then replace(ev, '.created', '.creation')
      when ev in ('contact.updated', 'company.updated', 'deal.updated') then replace(ev, '.updated', '.propertyChange')
      else ev end) from unnest(e.events) ev),
  properties = coalesce((select array_agg(split_part(ev, '.', 1) || '.' || p)
    from unnest(e.events) ev, unnest(case split_part(ev, '.', 1)
      when 'contact' then array['first_name', 'last_name', 'email', 'phone', 'owner_id']
      when 'company' then array['name', 'domain', 'owner_id']
      when 'deal' then array['name', 'amount', 'owner_id'] end) p
    where ev in ('contact.updated', 'company.updated', 'deal.updated')), '{}')
where e.events && array['contact.created', 'company.created', 'deal.created', 'contact.updated', 'company.updated', 'deal.updated'];

alter table public.webhook_endpoints add constraint webhook_endpoints_subscription_check
  check (cardinality(events) > 0 and oblicua_private.webhook_subscription_valid(events, properties));
grant select (properties), insert (properties), update (properties) on public.webhook_endpoints to authenticated;

-- ─── Envíos: detalle del evento (propiedad o asociación) y productos ──────────
alter table public.webhook_deliveries add column details jsonb;
alter table public.webhook_deliveries drop constraint webhook_deliveries_object_type_check;
alter table public.webhook_deliveries add constraint webhook_deliveries_object_type_check
  check (object_type in ('contact', 'company', 'deal', 'product', 'invoice', 'task', 'test'));

-- p_property: solo para propertyChange; el evento va a los destinos suscritos a esa propiedad.
drop function oblicua_private.emit_webhook_event(uuid, text, text, uuid, jsonb);
create function oblicua_private.emit_webhook_event(p_organization_id uuid, p_event text, p_object_type text, p_object_id uuid,
  p_previous jsonb default null, p_details jsonb default null, p_property text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.webhook_deliveries(organization_id, endpoint_id, event_id, event, object_type, object_id, previous, details, next_attempt_at)
  select p_organization_id, e.id, ev.id, p_event, p_object_type, p_object_id, p_previous, p_details, now() + interval '5 seconds'
  from public.webhook_endpoints e, (select gen_random_uuid() as id) ev
  where e.organization_id = p_organization_id and e.is_active and e.deleted_at is null and p_event = any(e.events)
    and (p_property is null or p_object_type || '.' || p_property = any(e.properties));
exception when others then
  -- Un webhook nunca impide guardar el registro.
  raise warning 'webhooks: no se registró el evento % (%)', p_event, sqlerrm;
end;
$$;
revoke all on function oblicua_private.emit_webhook_event(uuid, text, text, uuid, jsonb, jsonb, text) from public, anon, authenticated;

create function oblicua_private.emit_property_change(p_organization_id uuid, p_object_type text, p_object_id uuid,
  p_property text, p_value text, p_previous_value text)
returns void language sql security definer set search_path = '' as $$
  select oblicua_private.emit_webhook_event(p_organization_id, p_object_type || '.propertyChange', p_object_type, p_object_id, null,
    jsonb_build_object('propertyName', p_property, 'propertyValue', p_value, 'previousValue', p_previous_value), p_property)
$$;
revoke all on function oblicua_private.emit_property_change(uuid, text, uuid, text, text, text) from public, anon, authenticated;

-- ─── Registros: creación, archivo, restauración y propiedades estándar ────────
-- Argumentos del trigger: tipo de objeto y sus propiedades estándar.
create function oblicua_private.webhook_record_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  object_type text := tg_argv[0];
  properties text[] := tg_argv[1:tg_nargs - 1];
  new_row jsonb := to_jsonb(new);
  old_row jsonb;
  property text;
  old_outcome text;
  new_outcome text;
begin
  if tg_op = 'INSERT' then
    perform oblicua_private.emit_webhook_event(new.organization_id, object_type || '.creation', object_type, new.id);
    -- Como en HubSpot, las propiedades con valor al crear también llegan como propertyChange.
    foreach property in array properties loop
      if new_row ->> property is not null then
        perform oblicua_private.emit_property_change(new.organization_id, object_type, new.id, property, new_row ->> property, null);
      end if;
    end loop;
    return null;
  end if;

  old_row := to_jsonb(old);
  if old.deleted_at is null and new.deleted_at is not null then
    perform oblicua_private.emit_webhook_event(new.organization_id, object_type || '.deletion', object_type, new.id);
    return null;
  end if;
  if new.deleted_at is not null then return null; end if;
  if old.deleted_at is not null then
    perform oblicua_private.emit_webhook_event(new.organization_id, object_type || '.restore', object_type, new.id);
  end if;

  foreach property in array properties loop
    if new_row -> property is distinct from old_row -> property then
      perform oblicua_private.emit_property_change(new.organization_id, object_type, new.id, property, new_row ->> property, old_row ->> property);
    end if;
  end loop;

  -- Atajos propios de negocios: cambio de etapa y cierre ganado o perdido.
  if object_type = 'deal' and new_row ->> 'stage_id' is distinct from old_row ->> 'stage_id' then
    select outcome into old_outcome from public.pipeline_stages where id = (old_row ->> 'stage_id')::uuid;
    select outcome into new_outcome from public.pipeline_stages where id = (new_row ->> 'stage_id')::uuid;
    perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.stage_changed', 'deal', new.id,
      jsonb_build_object('pipeline_id', old_row ->> 'pipeline_id', 'stage_id', old_row ->> 'stage_id', 'stage_outcome', old_outcome));
    if new_outcome in ('won', 'lost') and new_outcome is distinct from old_outcome then
      perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.' || new_outcome, 'deal', new.id,
        jsonb_build_object('stage_id', old_row ->> 'stage_id', 'stage_outcome', old_outcome));
    end if;
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.webhook_record_events() from public, anon, authenticated;

drop trigger contacts_webhooks on public.contacts;
drop trigger companies_webhooks on public.companies;
drop trigger deals_webhooks on public.deals;
drop function oblicua_private.webhook_contact_events(), oblicua_private.webhook_company_events(), oblicua_private.webhook_deal_events();

-- Mismos nombres de trigger: la carga de HubSpot (scripts/hubspot/import/load.sql) los pausa por nombre.
create trigger contacts_webhooks after insert or update of first_name, last_name, email, phone, owner_id, deleted_at on public.contacts
  for each row execute function oblicua_private.webhook_record_events('contact', 'first_name', 'last_name', 'email', 'phone', 'owner_id');
create trigger companies_webhooks after insert or update of name, domain, owner_id, deleted_at on public.companies
  for each row execute function oblicua_private.webhook_record_events('company', 'name', 'domain', 'owner_id');
create trigger deals_webhooks after insert or update of name, amount, pipeline_id, stage_id, owner_id, deleted_at on public.deals
  for each row execute function oblicua_private.webhook_record_events('deal', 'name', 'amount', 'pipeline_id', 'stage_id', 'owner_id');
create trigger products_webhooks after insert or update of name, code, description, unit, unit_price, tax_rate, is_active, deleted_at on public.products
  for each row execute function oblicua_private.webhook_record_events('product', 'name', 'code', 'description', 'unit', 'unit_price', 'tax_rate', 'is_active');

-- ─── Campos personalizados: propertyChange con la clave del campo ─────────────
create function oblicua_private.webhook_custom_value_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  object_type text := tg_argv[0];
  record_id uuid := (to_jsonb(new) ->> (tg_argv[0] || '_id'))::uuid;
  new_value text := case when new.deleted_at is null then new.value end;
  old_value text;
  property text;
  archived boolean;
begin
  if tg_op = 'UPDATE' and old.deleted_at is null then old_value := old.value; end if;
  if new_value is not distinct from old_value then return null; end if;
  -- Los valores de un registro archivado no avisan (su archivo ya envió deletion).
  execute format('select deleted_at is not null from public.%I where id = $1',
    case object_type when 'contact' then 'contacts' when 'company' then 'companies' else 'deals' end)
    into archived using record_id;
  if archived then return null; end if;
  select f.field_key into property from public.custom_fields f where f.id = new.field_id;
  perform oblicua_private.emit_property_change(new.organization_id, object_type, record_id, property, new_value, old_value);
  return null;
end;
$$;
revoke all on function oblicua_private.webhook_custom_value_events() from public, anon, authenticated;

create trigger contact_custom_values_webhooks after insert or update of value, deleted_at on public.contact_custom_values
  for each row execute function oblicua_private.webhook_custom_value_events('contact');
create trigger company_custom_values_webhooks after insert or update of value, deleted_at on public.company_custom_values
  for each row execute function oblicua_private.webhook_custom_value_events('company');
create trigger deal_custom_values_webhooks after insert or update of value, deleted_at on public.deal_custom_values
  for each row execute function oblicua_private.webhook_custom_value_events('deal');

-- ─── Asociaciones: un evento por cada lado, como en HubSpot ───────────────────
create function oblicua_private.emit_association_change(p_organization_id uuid, p_from_type text, p_from_id uuid,
  p_to_type text, p_to_id uuid, p_removed boolean)
returns void language sql security definer set search_path = '' as $$
  select oblicua_private.emit_webhook_event(p_organization_id, p_from_type || '.associationChange', p_from_type, p_from_id, null,
    jsonb_build_object('associationType', upper(p_from_type) || '_TO_' || upper(p_to_type), 'fromObjectId', p_from_id,
      'toObjectId', p_to_id, 'associationRemoved', p_removed, 'isPrimaryAssociation', false))
$$;
revoke all on function oblicua_private.emit_association_change(uuid, text, uuid, text, uuid, boolean) from public, anon, authenticated;

-- Argumentos: tipo y columna de cada lado. Quitar es archivar la fila; volver a asociar la crea o la restaura.
create function oblicua_private.webhook_association_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(new);
  a_id uuid := (row_data ->> tg_argv[1])::uuid;
  b_id uuid := (row_data ->> tg_argv[3])::uuid;
  removed boolean;
begin
  if tg_op = 'INSERT' then
    if new.deleted_at is not null then return null; end if;
    removed := false;
  elsif (old.deleted_at is null) = (new.deleted_at is null) then
    return null;
  else
    removed := new.deleted_at is not null;
  end if;
  perform oblicua_private.emit_association_change(new.organization_id, tg_argv[0], a_id, tg_argv[2], b_id, removed);
  perform oblicua_private.emit_association_change(new.organization_id, tg_argv[2], b_id, tg_argv[0], a_id, removed);
  return null;
end;
$$;
revoke all on function oblicua_private.webhook_association_events() from public, anon, authenticated;

create trigger contact_companies_webhooks after insert or update of deleted_at on public.contact_companies
  for each row execute function oblicua_private.webhook_association_events('contact', 'contact_id', 'company', 'company_id');
create trigger contact_contacts_webhooks after insert or update of deleted_at on public.contact_contacts
  for each row execute function oblicua_private.webhook_association_events('contact', 'contact_a_id', 'contact', 'contact_b_id');
create trigger deal_contacts_webhooks after insert or update of deleted_at on public.deal_contacts
  for each row execute function oblicua_private.webhook_association_events('deal', 'deal_id', 'contact', 'contact_id');
create trigger deal_companies_webhooks after insert or update of deleted_at on public.deal_companies
  for each row execute function oblicua_private.webhook_association_events('deal', 'deal_id', 'company', 'company_id');

-- ─── Payload ──────────────────────────────────────────────────────────────────
-- Productos en el `data` de los webhooks.
create or replace function oblicua_private.webhook_object(p_object_type text, p_object_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if p_object_type = 'contact' then
    select jsonb_build_object('id', c.id, 'first_name', c.first_name, 'last_name', c.last_name, 'email', c.email, 'phone', c.phone,
      'owner', oblicua_private.webhook_user(c.owner_id), 'custom_fields', oblicua_private.webhook_custom_fields('contact', c.id),
      'company_ids', coalesce((select jsonb_agg(l.company_id) from public.contact_companies l where l.contact_id = c.id and l.deleted_at is null), '[]'::jsonb),
      'archived', c.deleted_at is not null, 'created_at', c.created_at, 'updated_at', c.updated_at)
    into result from public.contacts c where c.id = p_object_id;
  elsif p_object_type = 'company' then
    select jsonb_build_object('id', c.id, 'name', c.name, 'domain', c.domain,
      'owner', oblicua_private.webhook_user(c.owner_id), 'custom_fields', oblicua_private.webhook_custom_fields('company', c.id),
      'archived', c.deleted_at is not null, 'created_at', c.created_at, 'updated_at', c.updated_at)
    into result from public.companies c where c.id = p_object_id;
  elsif p_object_type = 'deal' then
    select jsonb_build_object('id', d.id, 'name', d.name, 'amount', d.amount, 'currency', 'COP',
      'pipeline', jsonb_build_object('id', p.id, 'name', p.name),
      'stage', jsonb_build_object('id', s.id, 'name', s.name, 'outcome', s.outcome),
      'owner', oblicua_private.webhook_user(d.owner_id), 'custom_fields', oblicua_private.webhook_custom_fields('deal', d.id),
      'contact_ids', coalesce((select jsonb_agg(l.contact_id) from public.deal_contacts l where l.deal_id = d.id and l.deleted_at is null), '[]'::jsonb),
      'company_ids', coalesce((select jsonb_agg(l.company_id) from public.deal_companies l where l.deal_id = d.id and l.deleted_at is null), '[]'::jsonb),
      'archived', d.deleted_at is not null, 'created_at', d.created_at, 'updated_at', d.updated_at)
    into result from public.deals d join public.pipelines p on p.id = d.pipeline_id join public.pipeline_stages s on s.id = d.stage_id
    where d.id = p_object_id;
  elsif p_object_type = 'product' then
    select jsonb_build_object('id', pr.id, 'name', pr.name, 'code', pr.code, 'description', pr.description, 'unit', pr.unit,
      'unit_price', pr.unit_price, 'tax_rate', pr.tax_rate, 'currency', 'COP', 'is_active', pr.is_active,
      'archived', pr.deleted_at is not null, 'created_at', pr.created_at, 'updated_at', pr.updated_at)
    into result from public.products pr where pr.id = p_object_id;
  elsif p_object_type = 'invoice' then
    select jsonb_build_object('id', i.id, 'number', i.number, 'status', i.status, 'issue_date', i.issue_date, 'due_date', i.due_date,
      'paid_on', i.paid_on, 'currency', 'COP', 'subtotal', i.subtotal, 'discount_total', i.discount_total, 'tax_total', i.tax_total,
      'total', i.total, 'owner', oblicua_private.webhook_user(i.owner_id),
      'contact_id', i.contact_id, 'company_id', i.company_id, 'deal_id', i.deal_id,
      'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', it.product_id, 'product_code', pr.code, 'name', it.name,
          'description', it.description, 'unit', it.unit, 'quantity', it.quantity, 'unit_price', it.unit_price,
          'discount_pct', it.discount_pct, 'tax_rate', it.tax_rate, 'net_amount', it.net_amount, 'tax_amount', it.tax_amount) order by it.position)
        from public.invoice_items it left join public.products pr on pr.id = it.product_id
        where it.invoice_id = i.id and it.deleted_at is null), '[]'::jsonb),
      'created_at', i.created_at, 'updated_at', i.updated_at)
    into result from public.invoices i where i.id = p_object_id;
  elsif p_object_type = 'task' then
    select jsonb_build_object('id', t.id, 'title', t.title, 'description', t.description,
      'type', jsonb_build_object('id', ty.id, 'name', ty.name, 'system_key', ty.system_key),
      'status', t.status, 'progress', t.progress, 'due_at', t.due_at, 'completed_at', t.completed_at,
      'assignees', coalesce((select jsonb_agg(oblicua_private.webhook_user(a.user_id) || jsonb_build_object('completed', a.is_completed))
        from public.task_assignees a where a.task_id = t.id and a.deleted_at is null), '[]'::jsonb),
      'contact_ids', coalesce((select jsonb_agg(l.contact_id) from public.task_contacts l where l.task_id = t.id and l.deleted_at is null), '[]'::jsonb),
      'company_ids', coalesce((select jsonb_agg(l.company_id) from public.task_companies l where l.task_id = t.id and l.deleted_at is null), '[]'::jsonb),
      'deal_ids', coalesce((select jsonb_agg(l.deal_id) from public.task_deals l where l.task_id = t.id and l.deleted_at is null), '[]'::jsonb),
      'archived', t.deleted_at is not null, 'created_at', t.created_at, 'updated_at', t.updated_at)
    into result from public.tasks t join public.task_types ty on ty.id = t.task_type_id where t.id = p_object_id;
  end if;
  return coalesce(result, jsonb_build_object('id', p_object_id, 'archived', true));
end;
$$;

-- Sobre común más los campos de HubSpot: objectId, occurredAt (ms) y el detalle
-- del evento (propertyName/propertyValue o associationType/fromObjectId/…).
create or replace function oblicua_private.webhook_payload(p_delivery public.webhook_deliveries)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_delivery.event_id, 'event', p_delivery.event, 'created_at', p_delivery.created_at,
    'occurredAt', floor(extract(epoch from p_delivery.created_at) * 1000)::bigint,
    'organization_id', p_delivery.organization_id, 'objectId', p_delivery.object_id,
    'data', oblicua_private.webhook_object(p_delivery.object_type, p_delivery.object_id))
    || coalesce(p_delivery.details, '{}'::jsonb)
    || case when p_delivery.previous is null then '{}'::jsonb else jsonb_build_object('previous', p_delivery.previous) end
$$;
revoke all on function oblicua_private.webhook_object(text, uuid), oblicua_private.webhook_payload(public.webhook_deliveries)
  from public, anon, authenticated;

commit;
