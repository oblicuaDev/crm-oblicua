begin;
-- Cotizaciones y comentarios de actividades, que hasta ahora vivían solo en la
-- memoria del navegador (se perdían al recargar).
--
-- Cotizaciones: mismo modelo que las facturas (20261106100000_invoice_module):
-- líneas con producto del catálogo o libres, descuento e IVA por línea y totales
-- que calcula la base. Además: número automático por cuenta (COT-0001), envío
-- por correo (quote_sends, función quote-document), conversión en factura,
-- eventos de webhook (quote.sent, quote.accepted, quote.rejected) y API.
--
-- Estados fijos: draft («Borrador») → sent («Enviada») → accepted («Aceptada»),
-- rejected («Rechazada») o expired («Vencida»). Una enviada, rechazada o vencida
-- vuelve a borrador para corregirla; solo en borrador cambian sus líneas, el
-- número, la fecha y el cliente.

-- ─── Cotizaciones ─────────────────────────────────────────────────────────────
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  -- Lo asigna la base al crearla (next_quote_number_for).
  number text not null check (length(btrim(number)) between 1 and 40),
  title text not null check (length(btrim(title)) between 1 and 200),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  issue_date date not null default current_date,
  expires_on date,
  -- Asesor comercial responsable.
  owner_id uuid not null default auth.uid(),
  contact_id uuid,
  company_id uuid,
  deal_id uuid,
  -- Términos para el cliente (van en el documento) y notas internas (no van).
  terms text check (terms is null or char_length(terms) <= 4000),
  notes text check (notes is null or char_length(notes) <= 4000),
  -- Los calcula la base a partir de las líneas (sync_quote_totals).
  subtotal numeric(15,2) not null default 0,
  discount_total numeric(15,2) not null default 0,
  tax_total numeric(15,2) not null default 0,
  total numeric(15,2) not null default 0,
  sent_at timestamptz,
  decided_at timestamptz,
  -- Factura creada desde la cotización aceptada (convert_quote_to_invoice).
  invoice_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  foreign key (organization_id, invoice_id) references public.invoices(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  check (contact_id is not null or company_id is not null),
  check (expires_on is null or expires_on >= issue_date),
  -- Una aceptada es historia de la venta: no se elimina.
  check (deleted_at is null or status <> 'accepted')
);
create unique index quotes_active_number_idx on public.quotes(organization_id, lower(btrim(number))) where deleted_at is null;
create index quotes_active_organization_idx on public.quotes(organization_id, issue_date desc) where deleted_at is null;
create index quotes_owner_idx on public.quotes(organization_id, owner_id) where deleted_at is null;
create index quotes_contact_idx on public.quotes(organization_id, contact_id) where deleted_at is null and contact_id is not null;
create index quotes_company_idx on public.quotes(organization_id, company_id) where deleted_at is null and company_id is not null;
create index quotes_deal_idx on public.quotes(organization_id, deal_id) where deleted_at is null and deal_id is not null;
create trigger quotes_updated_at before update on public.quotes
  for each row execute function oblicua_private.touch_updated_at();
create trigger quotes_validate_owner before insert or update of owner_id on public.quotes
  for each row execute function oblicua_private.validate_contact_owner();

-- Registros relacionados activos, transiciones de estado, fechas de envío y
-- respuesta, y datos bloqueados fuera de borrador.
create function oblicua_private.validate_quote()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.contact_id is not null and (tg_op = 'INSERT' or new.contact_id is distinct from old.contact_id)
      and not exists (select 1 from public.contacts where id = new.contact_id and deleted_at is null) then
    raise exception 'El contacto no existe o está archivado';
  end if;
  if new.company_id is not null and (tg_op = 'INSERT' or new.company_id is distinct from old.company_id)
      and not exists (select 1 from public.companies where id = new.company_id and deleted_at is null) then
    raise exception 'La empresa no existe o está archivada';
  end if;
  if new.deal_id is not null and (tg_op = 'INSERT' or new.deal_id is distinct from old.deal_id)
      and not exists (select 1 from public.deals where id = new.deal_id and deleted_at is null) then
    raise exception 'El negocio no existe o está archivado';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'La cotización se registra como borrador'; end if;
    if new.invoice_id is not null then raise exception 'La factura se crea desde una cotización aceptada'; end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status = 'sent')
      or (old.status = 'sent' and new.status in ('accepted', 'rejected', 'expired', 'draft'))
      or (old.status in ('rejected', 'expired') and new.status = 'draft')
    ) then
      raise exception 'Cambio de estado no permitido';
    end if;
    if new.status = 'sent' and not exists (select 1 from public.quote_items where quote_id = new.id and deleted_at is null) then
      raise exception 'La cotización necesita al menos una línea';
    end if;
    if new.status = 'sent' then new.sent_at := now(); end if;
    new.decided_at := case when new.status in ('accepted', 'rejected') then now() end;
  end if;
  if old.status <> 'draft' and new.status <> 'draft' and (new.number is distinct from old.number or new.issue_date is distinct from old.issue_date
      or new.contact_id is distinct from old.contact_id or new.company_id is distinct from old.company_id or new.title is distinct from old.title) then
    raise exception 'Para cambiar el número, la fecha, el título o el cliente, vuelve la cotización a borrador';
  end if;
  if new.number is distinct from old.number then raise exception 'El número de la cotización no cambia'; end if;
  -- La factura se enlaza desde una aceptada, una sola vez (otra vez solo si se eliminó el borrador anterior).
  if new.invoice_id is distinct from old.invoice_id then
    if new.status <> 'accepted' or new.invoice_id is null then
      raise exception 'La factura se crea desde una cotización aceptada';
    end if;
    if old.invoice_id is not null and exists (select 1 from public.invoices where id = old.invoice_id and deleted_at is null) then
      raise exception 'La cotización ya tiene factura';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_quote() from public, anon, authenticated;
create trigger quotes_validate before insert or update on public.quotes
  for each row execute function oblicua_private.validate_quote();

-- Número siguiente de la cuenta: COT-0001, COT-0002… Cuenta también las
-- eliminadas para no repetir números. Quien crea toma el candado de la cuenta.
create function oblicua_private.next_quote_number_for(p_organization_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select 'COT-' || lpad((coalesce(max(substring(number from '^COT-([0-9]+)$')::integer), 0) + 1)::text, 4, '0')
  from public.quotes where organization_id = p_organization_id
$$;
revoke all on function oblicua_private.next_quote_number_for(uuid) from public, anon, authenticated;
grant execute on function oblicua_private.next_quote_number_for(uuid) to authenticated;

-- ─── Líneas ───────────────────────────────────────────────────────────────────
create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  quote_id uuid not null,
  product_id uuid,
  position integer not null default 0,
  name text not null check (length(btrim(name)) between 1 and 200),
  description text check (description is null or char_length(description) <= 1000),
  unit text check (unit is null or length(btrim(unit)) between 1 and 40),
  quantity numeric(12,3) not null check (quantity > 0 and quantity <= 999999999),
  unit_price numeric(15,2) not null check (unit_price between 0 and 9999999999999),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  -- Mismos cálculos que invoice_items (réplica en lib/invoiceRepository.ts).
  gross_amount numeric(15,2) generated always as (round(quantity * unit_price, 2)) stored,
  net_amount numeric(15,2) generated always as (round(quantity * unit_price * (1 - discount_pct / 100), 2)) stored,
  tax_amount numeric(15,2) generated always as (round(round(quantity * unit_price * (1 - discount_pct / 100), 2) * tax_rate / 100, 2)) stored,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id),
  foreign key (organization_id, product_id) references public.products(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index quote_items_quote_idx on public.quote_items(quote_id, position) where deleted_at is null;
create index quote_items_product_idx on public.quote_items(organization_id, product_id) where deleted_at is null and product_id is not null;

create function oblicua_private.validate_quote_item()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.quotes where id = new.quote_id and status = 'draft' and deleted_at is null) then
    raise exception 'Solo se cambian las líneas de una cotización en borrador';
  end if;
  if tg_op = 'INSERT' and new.product_id is not null and not exists (
    select 1 from public.products where id = new.product_id and is_active and deleted_at is null
  ) then
    raise exception 'El producto no está activo en el catálogo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_quote_item() from public, anon, authenticated;
create trigger quote_items_validate before insert or update on public.quote_items
  for each row execute function oblicua_private.validate_quote_item();

create function oblicua_private.sync_quote_totals()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.quote_id else new.quote_id end;
begin
  update public.quotes q set
    subtotal = t.net, discount_total = t.gross - t.net, tax_total = t.tax, total = t.net + t.tax
  from (
    select coalesce(sum(gross_amount), 0) as gross, coalesce(sum(net_amount), 0) as net, coalesce(sum(tax_amount), 0) as tax
    from public.quote_items where quote_id = target and deleted_at is null
  ) t
  where q.id = target;
  return null;
end;
$$;
revoke all on function oblicua_private.sync_quote_totals() from public, anon, authenticated;
create trigger quote_items_sync_totals after insert or update of deleted_at or delete on public.quote_items
  for each row execute function oblicua_private.sync_quote_totals();

-- Editan su asesor, quien la creó y los administradores o gerentes (como las facturas).
create function oblicua_private.can_edit_quote(p_quote_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_quote_id and q.deleted_at is null
      and q.organization_id = oblicua_private.current_organization_id()
      and (q.owner_id = (select auth.uid()) or q.created_by = (select auth.uid())
        or oblicua_private.has_role('superadmin', 'admin', 'manager'))
  )
$$;
revoke all on function oblicua_private.can_edit_quote(uuid) from public, anon, authenticated;
grant execute on function oblicua_private.can_edit_quote(uuid) to authenticated;

alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
revoke all on public.quotes, public.quote_items from anon, authenticated;
grant select, insert on public.quotes, public.quote_items to authenticated;
grant update (title, status, issue_date, expires_on, owner_id, contact_id, company_id, deal_id, terms, notes, invoice_id, deleted_at, deleted_by)
  on public.quotes to authenticated;
grant update (deleted_at, deleted_by) on public.quote_items to authenticated;

create policy quotes_read on public.quotes for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy quotes_insert on public.quotes for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy quotes_update on public.quotes for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (owner_id = (select auth.uid()) or created_by = (select auth.uid())
      or oblicua_private.has_role('superadmin', 'admin', 'manager')))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

create policy quote_items_read on public.quote_items for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy quote_items_insert on public.quote_items for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.can_edit_quote(quote_id));
create policy quote_items_update on public.quote_items for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.can_edit_quote(quote_id))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- ─── Guardar un borrador con sus líneas en una sola transacción ───────────────
-- Seguridad del invocador: aplican los permisos y la RLS de quien guarda.
-- p_quote: title, issue_date, expires_on, owner_id, contact_id, company_id, deal_id, terms, notes.
-- p_items: [{ product_id, name, description, unit, quantity, unit_price, discount_pct, tax_rate }].
create function public.save_quote(p_id uuid, p_quote jsonb, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  saved uuid;
  uid uuid := (select auth.uid());
  org uuid := oblicua_private.current_organization_id();
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La cotización necesita al menos una línea';
  end if;
  if p_id is null then
    -- Una cotización a la vez por cuenta: el número siguiente no se repite.
    perform pg_advisory_xact_lock(hashtextextended('quote_number:' || org::text, 0));
    insert into public.quotes(organization_id, created_by, number, title, issue_date, expires_on, owner_id, contact_id, company_id, deal_id, terms, notes)
    values (org, uid, oblicua_private.next_quote_number_for(org), btrim(p_quote->>'title'),
      coalesce((p_quote->>'issue_date')::date, current_date), (p_quote->>'expires_on')::date,
      coalesce((p_quote->>'owner_id')::uuid, uid), (p_quote->>'contact_id')::uuid, (p_quote->>'company_id')::uuid,
      (p_quote->>'deal_id')::uuid, nullif(btrim(p_quote->>'terms'), ''), nullif(btrim(p_quote->>'notes'), ''))
    returning id into saved;
  else
    update public.quotes set
      title = btrim(p_quote->>'title'),
      issue_date = coalesce((p_quote->>'issue_date')::date, issue_date),
      expires_on = (p_quote->>'expires_on')::date,
      owner_id = coalesce((p_quote->>'owner_id')::uuid, owner_id),
      contact_id = (p_quote->>'contact_id')::uuid,
      company_id = (p_quote->>'company_id')::uuid,
      deal_id = (p_quote->>'deal_id')::uuid,
      terms = nullif(btrim(p_quote->>'terms'), ''),
      notes = nullif(btrim(p_quote->>'notes'), '')
    where id = p_id and deleted_at is null
    returning id into saved;
    if saved is null then raise exception 'La cotización no existe o no tienes permiso para editarla'; end if;
    update public.quote_items set deleted_at = now(), deleted_by = uid where quote_id = saved and deleted_at is null;
  end if;
  insert into public.quote_items(organization_id, created_by, quote_id, product_id, position, name, description, unit,
    quantity, unit_price, discount_pct, tax_rate)
  select org, uid, saved, (item->>'product_id')::uuid, (ordinality - 1)::integer, btrim(item->>'name'),
    nullif(btrim(item->>'description'), ''), nullif(btrim(item->>'unit'), ''), (item->>'quantity')::numeric,
    (item->>'unit_price')::numeric, coalesce((item->>'discount_pct')::numeric, 0), coalesce((item->>'tax_rate')::numeric, 0)
  from jsonb_array_elements(p_items) with ordinality as t(item, ordinality);
  return saved;
end;
$$;
revoke all on function public.save_quote(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_quote(uuid, jsonb, jsonb) to authenticated;

-- ─── Convertir en factura ─────────────────────────────────────────────────────
-- Factura en borrador con el mismo cliente, negocio, asesor y líneas, guardada con
-- save_invoice (los permisos y valores por defecto de siempre). Sin número, se usa
-- el siguiente de la cuenta. La cotización queda enlazada a la factura.
create function public.convert_quote_to_invoice(p_quote_id uuid, p_number text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  q public.quotes;
  v_number text;
  v_invoice uuid;
begin
  select * into q from public.quotes where id = p_quote_id and deleted_at is null;
  if q.id is null then raise exception 'La cotización no existe o no tienes acceso'; end if;
  if q.status <> 'accepted' then raise exception 'Solo se factura una cotización aceptada'; end if;
  if q.invoice_id is not null and exists (select 1 from public.invoices where id = q.invoice_id and deleted_at is null) then
    raise exception 'La cotización ya tiene factura';
  end if;
  v_number := coalesce(nullif(btrim(p_number), ''), public.next_invoice_number());
  if v_number is null then raise exception 'Indica el número de la factura'; end if;

  v_invoice := public.save_invoice(null,
    jsonb_build_object('number', v_number, 'issue_date', current_date, 'owner_id', q.owner_id,
      'contact_id', q.contact_id, 'company_id', q.company_id, 'deal_id', q.deal_id),
    (select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', i.name, 'description', i.description, 'unit', i.unit,
        'quantity', i.quantity, 'unit_price', i.unit_price, 'discount_pct', i.discount_pct, 'tax_rate', i.tax_rate) order by i.position)
     from public.quote_items i where i.quote_id = q.id and i.deleted_at is null));
  -- Si había una factura y se eliminó (era un borrador), la nueva toma su lugar.
  update public.quotes set invoice_id = v_invoice where id = q.id;
  return v_invoice;
end;
$$;
revoke all on function public.convert_quote_to_invoice(uuid, text) from public, anon;
grant execute on function public.convert_quote_to_invoice(uuid, text) to authenticated;

-- ─── Envíos por correo ────────────────────────────────────────────────────────
-- Los registra la función quote-document con la sesión de quien envía (como invoice_sends).
create table public.quote_sends (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  quote_id uuid not null,
  recipient text not null check (length(recipient) between 3 and 320),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  error text check (error is null or length(error) <= 1000),
  email_message_id uuid references public.email_messages(id),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id)
);
create index quote_sends_quote_idx on public.quote_sends(quote_id, created_at desc);

alter table public.quote_sends enable row level security;
revoke all on public.quote_sends from anon, authenticated;
grant select, insert on public.quote_sends to authenticated;
grant update (status, error) on public.quote_sends to authenticated;
create policy quote_sends_read on public.quote_sends for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());
-- Envía quien puede editarla; una rechazada o vencida se vuelve a borrador antes.
create policy quote_sends_insert on public.quote_sends for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.can_edit_quote(quote_id)
    and exists (select 1 from public.quotes q where q.id = quote_sends.quote_id and q.status in ('draft', 'sent', 'accepted')));
create policy quote_sends_update on public.quote_sends for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

-- ─── Webhooks ─────────────────────────────────────────────────────────────────
create or replace function oblicua_private.webhook_event_types()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'contact.creation', 'contact.deletion', 'contact.restore', 'contact.propertyChange', 'contact.associationChange',
    'company.creation', 'company.deletion', 'company.restore', 'company.propertyChange', 'company.associationChange',
    'deal.creation', 'deal.deletion', 'deal.restore', 'deal.propertyChange', 'deal.associationChange',
    'deal.stage_changed', 'deal.won', 'deal.lost',
    'product.creation', 'product.deletion', 'product.restore', 'product.propertyChange',
    'invoice.issued', 'invoice.paid', 'invoice.cancelled',
    'quote.sent', 'quote.accepted', 'quote.rejected',
    'task.created', 'task.completed'
  ]
$$;

alter table public.webhook_deliveries drop constraint webhook_deliveries_object_type_check;
alter table public.webhook_deliveries add constraint webhook_deliveries_object_type_check
  check (object_type in ('contact', 'company', 'deal', 'product', 'invoice', 'quote', 'task', 'test'));

create function oblicua_private.webhook_quote_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('sent', 'accepted', 'rejected') then
    perform oblicua_private.emit_webhook_event(new.organization_id, 'quote.' || new.status, 'quote', new.id,
      jsonb_build_object('status', old.status));
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.webhook_quote_events() from public, anon, authenticated;
create trigger quotes_webhooks after update of status on public.quotes
  for each row execute function oblicua_private.webhook_quote_events();

-- La función de objetos de webhooks y API conserva todo lo anterior y suma las cotizaciones.
alter function oblicua_private.webhook_object(text, uuid) rename to webhook_object_base;
create function oblicua_private.webhook_object(p_object_type text, p_object_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if p_object_type <> 'quote' then return oblicua_private.webhook_object_base(p_object_type, p_object_id); end if;
  select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'status', q.status,
      'issue_date', q.issue_date, 'expires_on', q.expires_on, 'currency', 'COP',
      'subtotal', q.subtotal, 'discount_total', q.discount_total, 'tax_total', q.tax_total, 'total', q.total,
      'owner', oblicua_private.webhook_user(q.owner_id), 'contact_id', q.contact_id, 'company_id', q.company_id,
      'deal_id', q.deal_id, 'invoice_id', q.invoice_id, 'terms', q.terms, 'sent_at', q.sent_at, 'decided_at', q.decided_at,
      'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', it.product_id, 'product_code', pr.code, 'name', it.name,
          'description', it.description, 'unit', it.unit, 'quantity', it.quantity, 'unit_price', it.unit_price,
          'discount_pct', it.discount_pct, 'tax_rate', it.tax_rate, 'net_amount', it.net_amount, 'tax_amount', it.tax_amount) order by it.position)
        from public.quote_items it left join public.products pr on pr.id = it.product_id
        where it.quote_id = q.id and it.deleted_at is null), '[]'::jsonb),
      'archived', q.deleted_at is not null, 'created_at', q.created_at, 'updated_at', q.updated_at)
    into result from public.quotes q where q.id = p_object_id;
  return coalesce(result, jsonb_build_object('id', p_object_id, 'archived', true));
end;
$$;
revoke all on function oblicua_private.webhook_object(text, uuid), oblicua_private.webhook_object_base(text, uuid)
  from public, anon, authenticated;

-- ─── API ──────────────────────────────────────────────────────────────────────
create or replace function oblicua_private.api_scopes()
returns text[] language sql immutable set search_path = '' as $$
  select array['contacts:read', 'contacts:write', 'deals:read', 'deals:write', 'notes:write', 'tasks:write',
    'invoices:read', 'invoices:write', 'quotes:read', 'quotes:write']
$$;

create or replace function public.integration_objects(p_organization_id uuid, p_object_type text, p_ids uuid[])
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  table_name text := case p_object_type when 'contact' then 'contacts' when 'company' then 'companies'
    when 'deal' then 'deals' when 'product' then 'products' when 'invoice' then 'invoices' when 'quote' then 'quotes'
    when 'task' then 'tasks' end;
begin
  if table_name is null then raise exception 'Tipo de registro inválido'; end if;
  return query execute format(
    'select oblicua_private.webhook_object($1, x.id) from unnest($2) with ordinality as x(id, n)
     where exists (select 1 from public.%I r where r.id = x.id and r.organization_id = $3 and r.deleted_at is null)
     order by x.n', table_name)
  using p_object_type, p_ids, p_organization_id;
end;
$$;

-- Borrador con sus líneas y, con status = sent, marcada como enviada (dispara quote.sent;
-- el correo lo envía el CRM, no la API). Líneas como en integration_create_invoice.
create function public.integration_create_quote(p_organization_id uuid, p_user_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := p_user_id;
  v_quote uuid;
  missing text;
begin
  perform pg_advisory_xact_lock(hashtextextended('quote_number:' || p_organization_id::text, 0));
  if p_input->>'owner_email' is not null then
    v_owner := oblicua_private.integration_user(p_organization_id, p_input->>'owner_email');
    if v_owner is null then raise exception 'owner_email no es un usuario activo de la cuenta'; end if;
  end if;
  perform oblicua_private.integration_require_records(p_organization_id, jsonb_build_object(
    'contact_ids', jsonb_path_query_array(p_input, '$.contact_id ? (@ != null)'),
    'company_ids', jsonb_path_query_array(p_input, '$.company_id ? (@ != null)'),
    'deal_ids', jsonb_path_query_array(p_input, '$.deal_id ? (@ != null)')));

  select coalesce(i->>'product_id', i->>'product_code') into missing
  from jsonb_array_elements(p_input->'items') i
  where (i->>'product_id' is not null or i->>'product_code' is not null)
    and not exists (select 1 from public.products p where p.organization_id = p_organization_id and p.deleted_at is null
      and (p.id::text = i->>'product_id' or (i->>'product_id' is null and lower(p.code) = lower(btrim(i->>'product_code')))))
  limit 1;
  if missing is not null then raise exception 'Producto no encontrado: %', missing; end if;

  insert into public.quotes(organization_id, created_by, number, title, issue_date, expires_on, owner_id, contact_id, company_id, deal_id, terms, notes)
  values (p_organization_id, p_user_id, oblicua_private.next_quote_number_for(p_organization_id), btrim(p_input->>'title'),
    coalesce((p_input->>'issue_date')::date, (now() at time zone 'America/Bogota')::date), (p_input->>'expires_on')::date,
    v_owner, (p_input->>'contact_id')::uuid, (p_input->>'company_id')::uuid, (p_input->>'deal_id')::uuid,
    nullif(btrim(p_input->>'terms'), ''), nullif(btrim(p_input->>'notes'), ''))
  returning id into v_quote;

  insert into public.quote_items(organization_id, created_by, quote_id, product_id, position, name, description, unit,
    quantity, unit_price, discount_pct, tax_rate)
  select p_organization_id, p_user_id, v_quote, p.id, (t.n - 1)::integer, btrim(coalesce(t.item->>'name', p.name)),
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

  if p_input->>'status' = 'sent' then
    update public.quotes set status = 'sent' where id = v_quote;
  end if;
  return oblicua_private.webhook_object('quote', v_quote);
end;
$$;
revoke all on function public.integration_create_quote(uuid, uuid, jsonb) from public, anon, authenticated;

-- ─── Comentarios de actividades ───────────────────────────────────────────────
-- Se ven si se ve la actividad (su RLS decide); edita y elimina solo el autor.
create table public.activity_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  activity_id uuid not null references public.activities(id),
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index activity_comments_activity_idx on public.activity_comments(activity_id, created_at) where deleted_at is null;
create trigger activity_comments_updated_at before update on public.activity_comments
  for each row execute function oblicua_private.touch_updated_at();

alter table public.activity_comments enable row level security;
revoke all on public.activity_comments from anon, authenticated;
grant select, insert on public.activity_comments to authenticated;
grant update (body, deleted_at, deleted_by) on public.activity_comments to authenticated;
create policy activity_comments_read on public.activity_comments for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.activities a where a.id = activity_comments.activity_id));
create policy activity_comments_insert on public.activity_comments for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.activities a where a.id = activity_comments.activity_id
      and a.organization_id = activity_comments.organization_id and a.deleted_at is null));
create policy activity_comments_update on public.activity_comments for update to authenticated
  using (deleted_at is null and created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id())
  with check (created_by = (select auth.uid()) and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
