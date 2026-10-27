begin;

-- pg_net: peticiones HTTP asíncronas (salen después del commit). pg_cron: reintentos y limpieza.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- ─── Catálogo de eventos (global; réplica en src/lib/integrationRepository.ts) ─
create function oblicua_private.webhook_event_types()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'contact.created', 'contact.updated',
    'company.created', 'company.updated',
    'deal.created', 'deal.updated', 'deal.stage_changed', 'deal.won', 'deal.lost',
    'invoice.issued', 'invoice.paid', 'invoice.cancelled',
    'task.created', 'task.completed'
  ]
$$;

-- ─── Destinos de webhooks (configuración de cada cuenta) ──────────────────────
create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  -- Solo HTTPS; la función de envío además rechaza destinos de red privada.
  url text not null check (url ~ '^https://[^\s/?#]+[^\s]*$' and char_length(url) <= 2000),
  events text[] not null check (cardinality(events) > 0 and events <@ oblicua_private.webhook_event_types()),
  is_active boolean not null default true,
  -- Firma HMAC-SHA256 de cada envío. El navegador no lee esta columna: se revela con webhook_endpoint_secret().
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index webhook_endpoints_active_name_idx on public.webhook_endpoints(organization_id, lower(btrim(name))) where deleted_at is null;
create index webhook_endpoints_active_idx on public.webhook_endpoints(organization_id) where deleted_at is null and is_active;
create trigger webhook_endpoints_updated_at before update on public.webhook_endpoints
  for each row execute function oblicua_private.touch_updated_at();

-- ─── Registro de entregas (un envío por evento y destino) ─────────────────────
create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  endpoint_id uuid not null,
  -- Igual para todos los destinos de una misma ocurrencia (deduplicación del lado del receptor).
  event_id uuid not null,
  event text not null,
  -- Registro que originó el evento; el payload se arma en el primer intento con su estado vigente.
  object_type text not null check (object_type in ('contact', 'company', 'deal', 'invoice', 'task', 'test')),
  object_id uuid,
  previous jsonb,
  -- Se congela en el primer intento: los reintentos envían exactamente el mismo cuerpo.
  payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_attempt_at timestamptz,
  response_status integer,
  response_body text check (response_body is null or char_length(response_body) <= 2000),
  error text check (error is null or char_length(error) <= 1000),
  duration_ms integer,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, endpoint_id) references public.webhook_endpoints(organization_id, id)
);
create index webhook_deliveries_due_idx on public.webhook_deliveries(next_attempt_at) where status = 'pending';
create index webhook_deliveries_organization_idx on public.webhook_deliveries(organization_id, created_at desc);
create index webhook_deliveries_endpoint_idx on public.webhook_deliveries(endpoint_id, created_at desc);

-- ─── Llaves de la API (entrada de datos desde servicios externos) ─────────────
create function oblicua_private.api_scopes()
returns text[] language sql immutable set search_path = '' as $$
  select array['contacts:read', 'contacts:write', 'deals:read', 'deals:write', 'invoices:read']
$$;

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  -- Parte visible de la llave (ocrm_xxxxxxxx) para reconocerla en la interfaz y los registros.
  prefix text not null unique,
  -- SHA-256 de la llave completa; la llave solo se muestra al crearla.
  key_hash text not null unique,
  scopes text[] not null check (cardinality(scopes) > 0 and scopes <@ oblicua_private.api_scopes()),
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  -- Las escrituras por API quedan a nombre de quien creó la llave.
  created_by uuid not null references auth.users(id),
  -- Revocada.
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index api_keys_organization_idx on public.api_keys(organization_id, created_at desc);

create table public.api_request_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  api_key_id uuid not null,
  method text not null,
  path text not null check (char_length(path) <= 500),
  status integer not null,
  error text check (error is null or char_length(error) <= 1000),
  duration_ms integer,
  created_at timestamptz not null default now(),
  foreign key (organization_id, api_key_id) references public.api_keys(organization_id, id)
);
create index api_request_log_organization_idx on public.api_request_log(organization_id, created_at desc);

-- ─── Permisos y RLS: solo los administradores de la cuenta ────────────────────
alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.api_keys enable row level security;
alter table public.api_request_log enable row level security;
revoke all on public.webhook_endpoints, public.webhook_deliveries, public.api_keys, public.api_request_log from public, anon, authenticated;

-- Sin la columna secret / key_hash: el navegador nunca las lee.
grant select (id, organization_id, name, url, events, is_active, created_at, updated_at, created_by, deleted_at, deleted_by)
  on public.webhook_endpoints to authenticated;
grant insert (organization_id, name, url, events, is_active, created_by) on public.webhook_endpoints to authenticated;
grant update (name, url, events, is_active, deleted_at, deleted_by) on public.webhook_endpoints to authenticated;
grant select on public.webhook_deliveries, public.api_request_log to authenticated;
grant select (id, organization_id, name, prefix, scopes, last_used_at, created_at, created_by, deleted_at, deleted_by)
  on public.api_keys to authenticated;
grant update (deleted_at, deleted_by) on public.api_keys to authenticated;

create policy webhook_endpoints_read on public.webhook_endpoints for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin());
create policy webhook_endpoints_insert on public.webhook_endpoints for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_account_admin());
create policy webhook_endpoints_update on public.webhook_endpoints for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy webhook_deliveries_read on public.webhook_deliveries for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin());
create policy api_keys_read on public.api_keys for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin());
create policy api_keys_revoke on public.api_keys for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and deleted_by = (select auth.uid()));
create policy api_request_log_read on public.api_request_log for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin());

-- Al desactivar o eliminar un destino, sus envíos pendientes se cierran como fallidos.
create function oblicua_private.close_endpoint_deliveries()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (not new.is_active or new.deleted_at is not null) and (old.is_active and old.deleted_at is null) then
    update public.webhook_deliveries set status = 'failed', locked_until = null,
      error = case when new.deleted_at is not null then 'Destino eliminado' else 'Destino desactivado' end
    where endpoint_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.close_endpoint_deliveries() from public, anon, authenticated;
create trigger webhook_endpoints_close_deliveries after update of is_active, deleted_at on public.webhook_endpoints
  for each row execute function oblicua_private.close_endpoint_deliveries();

-- ─── Disparo de la función webhook-dispatch ───────────────────────────────────
-- La URL y el secreto compartido viven en Supabase Vault (no en el código):
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/webhook-dispatch', 'webhook_dispatch_url');
--   select vault.create_secret('<mismo valor que WEBHOOK_DISPATCH_SECRET>', 'webhook_dispatch_secret');
-- Sin esos secretos los envíos quedan pendientes en el registro: nada se pierde.
create function oblicua_private.request_webhook_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare
  dispatch_url text;
  dispatch_secret text;
begin
  select decrypted_secret into dispatch_url from vault.decrypted_secrets where name = 'webhook_dispatch_url';
  select decrypted_secret into dispatch_secret from vault.decrypted_secrets where name = 'webhook_dispatch_secret';
  if dispatch_url is null or dispatch_secret is null then return; end if;
  perform net.http_post(
    url := dispatch_url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', dispatch_secret),
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'webhook-dispatch: no se encoló la petición (%)', sqlerrm;
end;
$$;
revoke all on function oblicua_private.request_webhook_dispatch() from public, anon, authenticated;

create function oblicua_private.notify_webhook_dispatch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform oblicua_private.request_webhook_dispatch();
  return null;
end;
$$;
revoke all on function oblicua_private.notify_webhook_dispatch() from public, anon, authenticated;
-- Una petición por sentencia, aunque el evento vaya a varios destinos.
create trigger webhook_deliveries_dispatch after insert on public.webhook_deliveries
  for each statement execute function oblicua_private.notify_webhook_dispatch();

-- Respaldo de cada minuto: reintentos vencidos y envíos que no alcanzaron a salir.
create function oblicua_private.dispatch_due_webhooks()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.webhook_deliveries where status = 'pending' and next_attempt_at <= now()
      and (locked_until is null or locked_until < now())) then
    perform oblicua_private.request_webhook_dispatch();
  end if;
end;
$$;
revoke all on function oblicua_private.dispatch_due_webhooks() from public, anon, authenticated;

-- ─── Registro de eventos ──────────────────────────────────────────────────────
-- Unos segundos de espera antes del primer intento: el CRM guarda campos
-- personalizados, responsables y asociaciones justo después de crear el
-- registro, y el payload se arma con el estado vigente al enviar.
create function oblicua_private.emit_webhook_event(p_organization_id uuid, p_event text, p_object_type text, p_object_id uuid, p_previous jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.webhook_deliveries(organization_id, endpoint_id, event_id, event, object_type, object_id, previous, next_attempt_at)
  select p_organization_id, e.id, ev.id, p_event, p_object_type, p_object_id, p_previous, now() + interval '5 seconds'
  from public.webhook_endpoints e, (select gen_random_uuid() as id) ev
  where e.organization_id = p_organization_id and e.is_active and e.deleted_at is null and p_event = any(e.events);
exception when others then
  -- Un webhook nunca impide guardar el registro.
  raise warning 'webhooks: no se registró el evento % (%)', p_event, sqlerrm;
end;
$$;
revoke all on function oblicua_private.emit_webhook_event(uuid, text, text, uuid, jsonb) from public, anon, authenticated;

-- Valores anteriores de las llaves que cambiaron.
create function oblicua_private.changed_values(old_row jsonb, new_row jsonb, keys text[])
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, old_row -> k), '{}'::jsonb)
  from unnest(keys) as k where (old_row -> k) is distinct from (new_row -> k)
$$;

create function oblicua_private.webhook_contact_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  keys text[] := array['first_name', 'last_name', 'email', 'phone', 'owner_id'];
  changes jsonb;
begin
  if tg_op = 'INSERT' then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'contact.created', 'contact', new.id);
  elsif new.deleted_at is null then
    changes := oblicua_private.changed_values(to_jsonb(old), to_jsonb(new), keys);
    if changes <> '{}'::jsonb then
      perform oblicua_private.emit_webhook_event(new.organization_id, 'contact.updated', 'contact', new.id, changes);
    end if;
  end if;
  return null;
end;
$$;
create function oblicua_private.webhook_company_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changes jsonb;
begin
  if tg_op = 'INSERT' then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'company.created', 'company', new.id);
  elsif new.deleted_at is null then
    changes := oblicua_private.changed_values(to_jsonb(old), to_jsonb(new), array['name', 'domain', 'owner_id']);
    if changes <> '{}'::jsonb then
      perform oblicua_private.emit_webhook_event(new.organization_id, 'company.updated', 'company', new.id, changes);
    end if;
  end if;
  return null;
end;
$$;
create function oblicua_private.webhook_deal_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changes jsonb;
  old_outcome text;
  new_outcome text;
begin
  if tg_op = 'INSERT' then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.created', 'deal', new.id);
    return null;
  end if;
  if new.deleted_at is not null then return null; end if;
  changes := oblicua_private.changed_values(to_jsonb(old), to_jsonb(new), array['name', 'amount', 'owner_id']);
  if changes <> '{}'::jsonb then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.updated', 'deal', new.id, changes);
  end if;
  if new.stage_id is distinct from old.stage_id then
    select outcome into old_outcome from public.pipeline_stages where id = old.stage_id;
    select outcome into new_outcome from public.pipeline_stages where id = new.stage_id;
    perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.stage_changed', 'deal', new.id,
      jsonb_build_object('pipeline_id', old.pipeline_id, 'stage_id', old.stage_id, 'stage_outcome', old_outcome));
    if new_outcome in ('won', 'lost') and new_outcome is distinct from old_outcome then
      perform oblicua_private.emit_webhook_event(new.organization_id, 'deal.' || new_outcome, 'deal', new.id,
        jsonb_build_object('stage_id', old.stage_id, 'stage_outcome', old_outcome));
    end if;
  end if;
  return null;
end;
$$;
create function oblicua_private.webhook_invoice_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('issued', 'paid', 'cancelled') then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'invoice.' || new.status, 'invoice', new.id,
      jsonb_build_object('status', old.status));
  end if;
  return null;
end;
$$;
create function oblicua_private.webhook_task_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'task.created', 'task', new.id);
  elsif new.status = 'done' and old.status <> 'done' and new.deleted_at is null then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'task.completed', 'task', new.id, jsonb_build_object('status', old.status));
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.webhook_contact_events(), oblicua_private.webhook_company_events(),
  oblicua_private.webhook_deal_events(), oblicua_private.webhook_invoice_events(), oblicua_private.webhook_task_events()
  from public, anon, authenticated;

-- Solo las columnas que forman parte del payload: last_activity_at, totales o progreso no disparan eventos.
create trigger contacts_webhooks after insert or update of first_name, last_name, email, phone, owner_id on public.contacts
  for each row execute function oblicua_private.webhook_contact_events();
create trigger companies_webhooks after insert or update of name, domain, owner_id on public.companies
  for each row execute function oblicua_private.webhook_company_events();
create trigger deals_webhooks after insert or update of name, amount, owner_id, stage_id on public.deals
  for each row execute function oblicua_private.webhook_deal_events();
create trigger invoices_webhooks after update of status on public.invoices
  for each row execute function oblicua_private.webhook_invoice_events();
create trigger tasks_webhooks after insert or update of status on public.tasks
  for each row execute function oblicua_private.webhook_task_events();

-- ─── Payloads (estado vigente del registro) ───────────────────────────────────
create function oblicua_private.webhook_user(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', btrim(p.first_name || ' ' || p.last_name), 'email', u.email)
  from public.profiles p left join auth.users u on u.id = p.id where p.id = p_user_id
$$;

create function oblicua_private.webhook_custom_fields(p_object_type text, p_object_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  execute format(
    'select coalesce(jsonb_object_agg(f.field_key, v.value), ''{}''::jsonb)
     from public.%I v join public.custom_fields f on f.id = v.field_id
     where v.%I = $1 and v.deleted_at is null and f.deleted_at is null',
    p_object_type || '_custom_values', p_object_type || '_id') into result using p_object_id;
  return result;
end;
$$;

create function oblicua_private.webhook_object(p_object_type text, p_object_id uuid)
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

-- Sobre común: { id, event, created_at, organization_id, data, previous? }.
create function oblicua_private.webhook_payload(p_delivery public.webhook_deliveries)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_delivery.event_id, 'event', p_delivery.event, 'created_at', p_delivery.created_at,
    'organization_id', p_delivery.organization_id, 'data', oblicua_private.webhook_object(p_delivery.object_type, p_delivery.object_id))
    || case when p_delivery.previous is null then '{}'::jsonb else jsonb_build_object('previous', p_delivery.previous) end
$$;
revoke all on function oblicua_private.webhook_user(uuid), oblicua_private.webhook_custom_fields(text, uuid),
  oblicua_private.webhook_object(text, uuid), oblicua_private.webhook_payload(public.webhook_deliveries)
  from public, anon, authenticated;

-- ─── Cola para la función webhook-dispatch (solo service_role) ─────────────────
-- Toma los envíos vencidos sin bloquear a otra ejecución simultánea, arma el
-- payload la primera vez y cuenta el intento.
create function public.claim_webhook_deliveries(p_limit integer default 20)
returns table(id uuid, url text, secret text, event text, payload jsonb, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select d.id from public.webhook_deliveries d
    join public.webhook_endpoints e on e.id = d.endpoint_id and e.is_active and e.deleted_at is null
    where d.status = 'pending' and d.next_attempt_at <= now() and (d.locked_until is null or d.locked_until < now())
    order by d.next_attempt_at
    limit greatest(1, least(p_limit, 100))
    for update of d skip locked
  ), claimed as (
    update public.webhook_deliveries d set
      locked_until = now() + interval '2 minutes', attempts = d.attempts + 1, last_attempt_at = now(),
      payload = coalesce(d.payload, oblicua_private.webhook_payload(d))
    from due where d.id = due.id
    returning d.id, d.endpoint_id, d.event, d.payload, d.attempts
  )
  select c.id, e.url, e.secret, c.event, c.payload, c.attempts
  from claimed c join public.webhook_endpoints e on e.id = c.endpoint_id;
end;
$$;

-- Resultado de un intento. Reintentos con espera creciente: 1 min, 5 min, 30 min,
-- 2 h y 6 h; tras el sexto intento fallido queda «failed».
create function public.complete_webhook_delivery(p_id uuid, p_response_status integer, p_response_body text, p_error text, p_duration_ms integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ok boolean := p_error is null and p_response_status between 200 and 299;
  result text;
begin
  update public.webhook_deliveries d set
    status = case when ok then 'success' when d.attempts >= 6 then 'failed' else 'pending' end,
    next_attempt_at = case when ok then d.next_attempt_at
      else now() + (array[interval '1 minute', interval '5 minutes', interval '30 minutes', interval '2 hours', interval '6 hours'])[greatest(1, least(d.attempts, 5))] end,
    locked_until = null,
    response_status = p_response_status,
    response_body = left(p_response_body, 2000),
    error = case when ok then null else left(coalesce(p_error, 'Respuesta HTTP ' || p_response_status), 1000) end,
    duration_ms = p_duration_ms,
    delivered_at = case when ok then now() end
  where d.id = p_id
  returning d.status into result;
  return result;
end;
$$;

-- Segundos hasta el próximo envío pendiente (null si no hay), para que la función espere el primero de un evento recién creado.
create function public.next_webhook_due_in()
returns numeric language sql stable security definer set search_path = '' as $$
  -- greatest() ignora los nulos: sin pendientes debe devolver null, no 0.
  select case when min(d.next_attempt_at) is not null then greatest(0, extract(epoch from min(d.next_attempt_at) - now())) end
  from public.webhook_deliveries d join public.webhook_endpoints e on e.id = d.endpoint_id and e.is_active and e.deleted_at is null
  where d.status = 'pending' and (d.locked_until is null or d.locked_until < now())
$$;
revoke all on function public.claim_webhook_deliveries(integer), public.complete_webhook_delivery(uuid, integer, text, text, integer),
  public.next_webhook_due_in() from public, anon, authenticated;
grant execute on function public.claim_webhook_deliveries(integer), public.complete_webhook_delivery(uuid, integer, text, text, integer),
  public.next_webhook_due_in() to service_role;

-- ─── Acciones de administración (desde Configuración) ─────────────────────────
create function oblicua_private.require_account_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not oblicua_private.is_account_admin() then
    raise exception 'Solo los administradores de la cuenta administran las integraciones' using errcode = '42501';
  end if;
end;
$$;
revoke all on function oblicua_private.require_account_admin() from public, anon, authenticated;
grant execute on function oblicua_private.require_account_admin() to authenticated;

create function public.webhook_endpoint_secret(p_endpoint_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  result text;
begin
  perform oblicua_private.require_account_admin();
  select secret into result from public.webhook_endpoints
  where id = p_endpoint_id and organization_id = oblicua_private.current_organization_id() and deleted_at is null;
  if result is null then raise exception 'El destino no existe'; end if;
  return result;
end;
$$;

create function public.rotate_webhook_secret(p_endpoint_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  result text;
begin
  perform oblicua_private.require_account_admin();
  update public.webhook_endpoints set secret = encode(extensions.gen_random_bytes(32), 'hex')
  where id = p_endpoint_id and organization_id = oblicua_private.current_organization_id() and deleted_at is null
  returning secret into result;
  if result is null then raise exception 'El destino no existe'; end if;
  return result;
end;
$$;

-- Evento de prueba (webhook.test) a un destino, aunque no esté suscrito a ningún evento en particular.
create function public.send_webhook_test(p_endpoint_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  endpoint public.webhook_endpoints;
  delivery uuid;
  event uuid := gen_random_uuid();
begin
  perform oblicua_private.require_account_admin();
  select * into endpoint from public.webhook_endpoints
  where id = p_endpoint_id and organization_id = oblicua_private.current_organization_id() and deleted_at is null and is_active;
  if endpoint.id is null then raise exception 'El destino no existe o está desactivado'; end if;
  insert into public.webhook_deliveries(organization_id, endpoint_id, event_id, event, object_type, payload)
  values (endpoint.organization_id, endpoint.id, event, 'webhook.test', 'test', jsonb_build_object(
    'id', event, 'event', 'webhook.test', 'created_at', now(), 'organization_id', endpoint.organization_id,
    'data', jsonb_build_object('message', 'Evento de prueba de Oblicua CRM', 'endpoint', endpoint.name,
      'sent_by', oblicua_private.webhook_user((select auth.uid())))))
  returning id into delivery;
  return delivery;
end;
$$;

-- Reintento manual: vuelve a pendiente con un ciclo completo de intentos y el mismo cuerpo.
create function public.retry_webhook_delivery(p_delivery_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform oblicua_private.require_account_admin();
  update public.webhook_deliveries d set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null
  from public.webhook_endpoints e
  where d.id = p_delivery_id and d.organization_id = oblicua_private.current_organization_id() and d.status = 'failed'
    and e.id = d.endpoint_id and e.is_active and e.deleted_at is null;
  if not found then raise exception 'Solo se reintentan envíos fallidos de destinos activos'; end if;
  perform oblicua_private.request_webhook_dispatch();
end;
$$;

-- Crea una llave de la API y la devuelve una sola vez (en la base solo queda su hash).
create function public.create_api_key(p_name text, p_scopes text[])
returns table(id uuid, prefix text, api_key text) language plpgsql security definer set search_path = '' as $$
declare
  key_prefix text := 'ocrm_' || encode(extensions.gen_random_bytes(4), 'hex');
  full_key text := key_prefix || '_' || encode(extensions.gen_random_bytes(24), 'hex');
  created uuid;
begin
  perform oblicua_private.require_account_admin();
  insert into public.api_keys(organization_id, name, prefix, key_hash, scopes, created_by)
  values (oblicua_private.current_organization_id(), btrim(p_name), key_prefix,
    encode(extensions.digest(full_key, 'sha256'), 'hex'), p_scopes, (select auth.uid()))
  returning api_keys.id into created;
  return query select created, key_prefix, full_key;
end;
$$;
revoke all on function public.webhook_endpoint_secret(uuid), public.rotate_webhook_secret(uuid), public.send_webhook_test(uuid),
  public.retry_webhook_delivery(uuid), public.create_api_key(text, text[]) from public, anon;
grant execute on function public.webhook_endpoint_secret(uuid), public.rotate_webhook_secret(uuid), public.send_webhook_test(uuid),
  public.retry_webhook_delivery(uuid), public.create_api_key(text, text[]) to authenticated;

-- Valida una llave para la función crm-api (solo service_role): vigente, de una
-- cuenta activa y creada por un usuario activo, que es a nombre de quien se escribe.
create function public.authenticate_api_key(p_key text)
returns table(api_key_id uuid, organization_id uuid, user_id uuid, scopes text[])
language plpgsql security definer set search_path = '' as $$
declare
  found_key public.api_keys;
begin
  select k.* into found_key from public.api_keys k
  join public.profiles p on p.id = k.created_by and p.organization_id = k.organization_id and p.deleted_at is null
  join public.organizations o on o.id = k.organization_id and o.deleted_at is null
  where k.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and k.deleted_at is null;
  if found_key.id is null then return; end if;
  if found_key.last_used_at is null or found_key.last_used_at < now() - interval '1 minute' then
    update public.api_keys set last_used_at = now() where id = found_key.id;
  end if;
  return query select found_key.id, found_key.organization_id, found_key.created_by, found_key.scopes;
end;
$$;
revoke all on function public.authenticate_api_key(text) from public, anon, authenticated;
grant execute on function public.authenticate_api_key(text) to service_role;

-- ─── Operaciones de la API (solo service_role, llamadas por crm-api) ──────────
-- Cada una es una transacción: valida, escribe y devuelve el registro con la
-- misma forma que el `data` de los webhooks. Los triggers de validación de cada
-- tabla aplican igual que desde la interfaz. Errores: P0001 (datos inválidos) y
-- P0002 (no encontrado).

-- Usuario activo de la cuenta con ese correo.
create function oblicua_private.integration_user(p_organization_id uuid, p_email text)
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p join auth.users u on u.id = p.id
  where p.organization_id = p_organization_id and p.deleted_at is null and lower(u.email) = lower(btrim(p_email))
$$;

-- Guarda los campos personalizados { field_key: valor } de un registro; rechaza claves desconocidas.
create function oblicua_private.integration_custom_values(p_organization_id uuid, p_user_id uuid, p_object_type text, p_object_id uuid, p_values jsonb)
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
    select f.id, kv.value from jsonb_each_text(p_values) kv
    join public.custom_fields f on f.organization_id = p_organization_id and f.object_type = p_object_type and f.field_key = kv.key and f.deleted_at is null
  loop
    execute format(
      'insert into public.%I(organization_id, %I, field_id, value, created_by) values ($1, $2, $3, $4, $5)
       on conflict (%I, field_id) do update set value = excluded.value, deleted_at = null, deleted_by = null',
      p_object_type || '_custom_values', p_object_type || '_id', p_object_type || '_id')
    using p_organization_id, p_object_id, field.id, field.value, p_user_id;
  end loop;
end;
$$;

-- Registros de la cuenta por id, en el mismo orden (los archivados o de otra cuenta se omiten).
create function public.integration_objects(p_organization_id uuid, p_object_type text, p_ids uuid[])
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  table_name text := case p_object_type when 'contact' then 'contacts' when 'company' then 'companies'
    when 'deal' then 'deals' when 'invoice' then 'invoices' when 'task' then 'tasks' end;
begin
  if table_name is null then raise exception 'Tipo de registro inválido'; end if;
  return query execute format(
    'select oblicua_private.webhook_object($1, x.id) from unnest($2) with ordinality as x(id, n)
     where exists (select 1 from public.%I r where r.id = x.id and r.organization_id = $3 and r.deleted_at is null)
     order by x.n', table_name)
  using p_object_type, p_ids, p_organization_id;
end;
$$;

-- Crea o actualiza un contacto por correo (sin distinguir mayúsculas).
create function public.integration_upsert_contact(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns table(contact jsonb, created boolean) language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_input->>'email'));
  v_owner uuid;
  v_contact_id uuid;
begin
  if p_input->>'owner_email' is not null then
    v_owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if v_owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  select c.id into v_contact_id from public.contacts c
  where c.organization_id = p_organization_id and lower(c.email) = v_email and c.deleted_at is null
  order by c.created_at limit 1 for update;
  if v_contact_id is null then
    if coalesce(btrim(p_input->>'first_name'), '') = '' or coalesce(btrim(p_input->>'last_name'), '') = '' or coalesce(btrim(p_input->>'phone'), '') = '' then
      raise exception 'Para crear el contacto se requieren first_name, last_name y phone';
    end if;
    insert into public.contacts(organization_id, created_by, owner_id, email, first_name, last_name, phone)
    values (p_organization_id, p_user_id, coalesce(v_owner, p_user_id), v_email, btrim(p_input->>'first_name'),
      btrim(p_input->>'last_name'), btrim(p_input->>'phone'))
    returning id into v_contact_id;
    created := true;
  else
    update public.contacts c set
      first_name = coalesce(nullif(btrim(p_input->>'first_name'), ''), c.first_name),
      last_name = coalesce(nullif(btrim(p_input->>'last_name'), ''), c.last_name),
      phone = coalesce(nullif(btrim(p_input->>'phone'), ''), c.phone),
      owner_id = coalesce(v_owner, c.owner_id)
    where c.id = v_contact_id;
    created := false;
  end if;
  perform oblicua_private.integration_custom_values(p_organization_id, p_user_id, 'contact', v_contact_id, p_input->'custom_fields');
  contact := oblicua_private.webhook_object('contact', v_contact_id);
  return next;
end;
$$;

-- Pipeline y etapa por id o por nombre; sin etapa, la primera del pipeline.
create function oblicua_private.integration_stage(p_organization_id uuid, p_pipeline text, p_stage text, p_current_pipeline uuid default null)
returns table(pipeline_id uuid, stage_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  pipeline uuid := p_current_pipeline;
begin
  if p_pipeline is not null then
    select p.id into pipeline from public.pipelines p
    where p.organization_id = p_organization_id and p.deleted_at is null
      and (p.id::text = lower(btrim(p_pipeline)) or lower(p.name) = lower(btrim(p_pipeline)))
    order by p.position limit 1;
    if pipeline is null then raise exception 'Pipeline no encontrado: %', p_pipeline; end if;
  end if;
  select s.pipeline_id, s.id into pipeline_id, stage_id from public.pipeline_stages s
  where s.pipeline_id = pipeline and s.deleted_at is null
    and (p_stage is null or s.id::text = lower(btrim(p_stage)) or lower(s.name) = lower(btrim(p_stage)))
  order by s.position limit 1;
  if stage_id is null then raise exception 'Etapa no encontrada en el pipeline: %', coalesce(p_stage, '(primera)'); end if;
  return next;
end;
$$;

create function public.integration_create_deal(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := p_user_id;
  target record;
  v_deal_id uuid;
begin
  if p_input->>'owner_email' is not null then
    owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  select * into target from oblicua_private.integration_stage(p_organization_id, p_input->>'pipeline', p_input->>'stage');
  insert into public.deals(organization_id, created_by, owner_id, name, amount, pipeline_id, stage_id)
  values (p_organization_id, p_user_id, owner, btrim(p_input->>'name'), coalesce((p_input->>'amount')::bigint, 0), target.pipeline_id, target.stage_id)
  returning id into v_deal_id;
  insert into public.deal_contacts(organization_id, deal_id, contact_id, created_by)
  select p_organization_id, v_deal_id, c.id, p_user_id from public.contacts c
  where c.id in (select jsonb_array_elements_text(coalesce(p_input->'contact_ids', '[]'::jsonb))::uuid)
    and c.organization_id = p_organization_id and c.deleted_at is null;
  if (select count(*) from public.deal_contacts l where l.deal_id = v_deal_id) <> jsonb_array_length(coalesce(p_input->'contact_ids', '[]'::jsonb)) then
    raise exception 'Algún contacto de contact_ids no existe en la cuenta';
  end if;
  insert into public.deal_companies(organization_id, deal_id, company_id, created_by)
  select p_organization_id, v_deal_id, c.id, p_user_id from public.companies c
  where c.id in (select jsonb_array_elements_text(coalesce(p_input->'company_ids', '[]'::jsonb))::uuid)
    and c.organization_id = p_organization_id and c.deleted_at is null;
  if (select count(*) from public.deal_companies l where l.deal_id = v_deal_id) <> jsonb_array_length(coalesce(p_input->'company_ids', '[]'::jsonb)) then
    raise exception 'Alguna empresa de company_ids no existe en la cuenta';
  end if;
  perform oblicua_private.integration_custom_values(p_organization_id, p_user_id, 'deal', v_deal_id, p_input->'custom_fields');
  return oblicua_private.webhook_object('deal', v_deal_id);
end;
$$;

create function public.integration_update_deal(p_organization_id uuid, p_user_id uuid, p_deal_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_deal public.deals;
  owner uuid;
  new_pipeline uuid;
  new_stage uuid;
begin
  select * into current_deal from public.deals d
  where d.id = p_deal_id and d.organization_id = p_organization_id and d.deleted_at is null for update;
  if current_deal.id is null then raise exception 'Negocio no encontrado' using errcode = 'P0002'; end if;
  if p_input->>'owner_email' is not null then
    owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  if p_input->>'stage' is not null or p_input->>'pipeline' is not null then
    select t.pipeline_id, t.stage_id into new_pipeline, new_stage
      from oblicua_private.integration_stage(p_organization_id, p_input->>'pipeline', p_input->>'stage', current_deal.pipeline_id) t;
  end if;
  update public.deals d set
    name = coalesce(nullif(btrim(p_input->>'name'), ''), d.name),
    amount = coalesce((p_input->>'amount')::bigint, d.amount),
    owner_id = coalesce(owner, d.owner_id),
    pipeline_id = coalesce(new_pipeline, d.pipeline_id),
    stage_id = coalesce(new_stage, d.stage_id)
  where d.id = p_deal_id;
  perform oblicua_private.integration_custom_values(p_organization_id, p_user_id, 'deal', p_deal_id, p_input->'custom_fields');
  return oblicua_private.webhook_object('deal', p_deal_id);
end;
$$;
revoke all on function oblicua_private.integration_user(uuid, text),
  oblicua_private.integration_custom_values(uuid, uuid, text, uuid, jsonb),
  oblicua_private.integration_stage(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.integration_objects(uuid, text, uuid[]), public.integration_upsert_contact(uuid, uuid, jsonb),
  public.integration_create_deal(uuid, uuid, jsonb), public.integration_update_deal(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.integration_objects(uuid, text, uuid[]), public.integration_upsert_contact(uuid, uuid, jsonb),
  public.integration_create_deal(uuid, uuid, jsonb), public.integration_update_deal(uuid, uuid, uuid, jsonb) to service_role;

-- ─── Tareas programadas ───────────────────────────────────────────────────────
select cron.schedule('webhook-dispatch', '* * * * *', 'select oblicua_private.dispatch_due_webhooks()');
-- Registros de más de 90 días (los envíos exitosos y las peticiones de la API).
select cron.schedule('integration-logs-cleanup', '17 3 * * *', $$
  delete from public.webhook_deliveries where status = 'success' and created_at < now() - interval '90 days';
  delete from public.api_request_log where created_at < now() - interval '90 days';
$$);

commit;
