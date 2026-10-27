begin;

-- ¿El usuario actual tiene uno de estos roles (y está activo)?
create function oblicua_private.has_role(variadic roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = any(roles) and p.deleted_at is null)
$$;
revoke all on function oblicua_private.has_role(text[]) from public, anon, authenticated;
grant execute on function oblicua_private.has_role(text[]) to authenticated;

-- ─── Facturas ─────────────────────────────────────────────────────────────────
-- El CRM registra las facturas para el seguimiento comercial y las comisiones;
-- no las genera ni las valida ante la DIAN (el número viene del sistema de
-- facturación). Estados fijos para todas las cuentas:
--   draft («Borrador») → issued («Emitida») → paid («Pagada»); draft o issued → cancelled («Anulada»).
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  number text not null check (length(btrim(number)) between 1 and 40),
  status text not null default 'draft' check (status in ('draft', 'issued', 'paid', 'cancelled')),
  issue_date date not null default current_date,
  due_date date,
  paid_on date,
  -- Asesor comercial: base de los informes de ventas y comisiones.
  owner_id uuid not null default auth.uid(),
  -- Cliente (contacto y/o empresa) y negocio de origen.
  contact_id uuid,
  company_id uuid,
  deal_id uuid,
  notes text check (notes is null or char_length(notes) <= 4000),
  -- Los calcula la base a partir de las líneas (sync_invoice_totals); el cliente no los escribe.
  subtotal numeric(15,2) not null default 0,
  discount_total numeric(15,2) not null default 0,
  tax_total numeric(15,2) not null default 0,
  total numeric(15,2) not null default 0,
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
  check ((deleted_at is null) = (deleted_by is null)),
  check (contact_id is not null or company_id is not null),
  check (due_date is null or due_date >= issue_date),
  check ((status = 'paid') = (paid_on is not null)),
  -- Solo los borradores se eliminan; las emitidas se anulan.
  check (deleted_at is null or status = 'draft')
);
create unique index invoices_active_number_idx on public.invoices(organization_id, lower(btrim(number))) where deleted_at is null;
create index invoices_active_organization_idx on public.invoices(organization_id, issue_date desc) where deleted_at is null;
create index invoices_owner_idx on public.invoices(organization_id, owner_id, issue_date) where deleted_at is null;
create index invoices_contact_idx on public.invoices(organization_id, contact_id) where deleted_at is null and contact_id is not null;
create index invoices_company_idx on public.invoices(organization_id, company_id) where deleted_at is null and company_id is not null;
create index invoices_deal_idx on public.invoices(organization_id, deal_id) where deleted_at is null and deal_id is not null;
create trigger invoices_updated_at before update on public.invoices
  for each row execute function oblicua_private.touch_updated_at();
-- Asesor: usuario activo de la cuenta (puede ser otro usuario).
create trigger invoices_validate_owner before insert or update of owner_id on public.invoices
  for each row execute function oblicua_private.validate_contact_owner();

-- Registros relacionados activos, transiciones de estado y datos bloqueados tras emitir.
create function oblicua_private.validate_invoice()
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
    -- Las líneas se agregan al borrador; luego se emite.
    if new.status <> 'draft' then raise exception 'La factura se registra como borrador'; end if;
    return new;
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'draft' and new.status in ('issued', 'cancelled'))
    or (old.status = 'issued' and new.status in ('paid', 'cancelled'))
    -- Corrección de un pago registrado por error.
    or (old.status = 'paid' and new.status = 'issued')
  ) then
    raise exception 'Cambio de estado no permitido';
  end if;
  if old.status = 'cancelled' then raise exception 'La factura está anulada'; end if;
  if new.status = 'issued' and old.status = 'draft'
      and not exists (select 1 from public.invoice_items where invoice_id = new.id and deleted_at is null) then
    raise exception 'La factura necesita al menos una línea';
  end if;
  if old.status <> 'draft' and (new.number is distinct from old.number or new.issue_date is distinct from old.issue_date
      or new.contact_id is distinct from old.contact_id or new.company_id is distinct from old.company_id) then
    raise exception 'Una factura emitida no cambia de número, fecha ni cliente';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_invoice() from public, anon, authenticated;
create trigger invoices_validate before insert or update on public.invoices
  for each row execute function oblicua_private.validate_invoice();

-- ─── Líneas de factura ────────────────────────────────────────────────────────
-- Copian nombre, unidad, precio e IVA del producto al elegirlo; el producto
-- queda enlazado para los informes por producto.
create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  product_id uuid,
  position integer not null default 0,
  name text not null check (length(btrim(name)) between 1 and 200),
  description text check (description is null or char_length(description) <= 1000),
  unit text check (unit is null or length(btrim(unit)) between 1 and 40),
  quantity numeric(12,3) not null check (quantity > 0 and quantity <= 999999999),
  unit_price numeric(15,2) not null check (unit_price between 0 and 9999999999999),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  -- Valores de la línea, calculados por la base (réplica en lib/invoiceRepository.ts).
  gross_amount numeric(15,2) generated always as (round(quantity * unit_price, 2)) stored,
  net_amount numeric(15,2) generated always as (round(quantity * unit_price * (1 - discount_pct / 100), 2)) stored,
  tax_amount numeric(15,2) generated always as (round(round(quantity * unit_price * (1 - discount_pct / 100), 2) * tax_rate / 100, 2)) stored,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, invoice_id) references public.invoices(organization_id, id),
  foreign key (organization_id, product_id) references public.products(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index invoice_items_invoice_idx on public.invoice_items(invoice_id, position) where deleted_at is null;
create index invoice_items_product_idx on public.invoice_items(organization_id, product_id) where deleted_at is null and product_id is not null;

-- Solo los borradores cambian sus líneas; un producto nuevo en la línea debe estar activo.
create function oblicua_private.validate_invoice_item()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.invoices where id = new.invoice_id and status = 'draft' and deleted_at is null) then
    raise exception 'Solo se cambian las líneas de una factura en borrador';
  end if;
  if tg_op = 'INSERT' and new.product_id is not null and not exists (
    select 1 from public.products where id = new.product_id and is_active and deleted_at is null
  ) then
    raise exception 'El producto no está activo en el catálogo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_invoice_item() from public, anon, authenticated;
create trigger invoice_items_validate before insert or update on public.invoice_items
  for each row execute function oblicua_private.validate_invoice_item();

-- Totales de la factura = suma de sus líneas activas.
create function oblicua_private.sync_invoice_totals()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
begin
  update public.invoices i set
    subtotal = t.net, discount_total = t.gross - t.net, tax_total = t.tax, total = t.net + t.tax
  from (
    select coalesce(sum(gross_amount), 0) as gross, coalesce(sum(net_amount), 0) as net, coalesce(sum(tax_amount), 0) as tax
    from public.invoice_items where invoice_id = target and deleted_at is null
  ) t
  where i.id = target;
  return null;
end;
$$;
revoke all on function oblicua_private.sync_invoice_totals() from public, anon, authenticated;
create trigger invoice_items_sync_totals after insert or update of deleted_at or delete on public.invoice_items
  for each row execute function oblicua_private.sync_invoice_totals();

-- ¿Quien está en sesión puede editar la factura? Su asesor, quien la creó, o un administrador o gerente.
create function oblicua_private.can_edit_invoice(p_invoice_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i
    where i.id = p_invoice_id and i.deleted_at is null
      and i.organization_id = oblicua_private.current_organization_id()
      and (i.owner_id = (select auth.uid()) or i.created_by = (select auth.uid())
        or oblicua_private.has_role('superadmin', 'admin', 'manager'))
  )
$$;
revoke all on function oblicua_private.can_edit_invoice(uuid) from public, anon, authenticated;
grant execute on function oblicua_private.can_edit_invoice(uuid) to authenticated;

-- ─── Permisos y RLS ───────────────────────────────────────────────────────────
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
revoke all on public.invoices, public.invoice_items from anon, authenticated;
grant select, insert on public.invoices, public.invoice_items to authenticated;
grant update (number, status, issue_date, due_date, paid_on, owner_id, contact_id, company_id, deal_id, notes, deleted_at, deleted_by)
  on public.invoices to authenticated;
grant update (deleted_at, deleted_by) on public.invoice_items to authenticated;

-- Todos los miembros consultan las facturas de la cuenta y registran nuevas.
create policy invoices_read on public.invoices for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy invoices_insert on public.invoices for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
-- Editan el asesor, quien la creó y los administradores o gerentes.
create policy invoices_update on public.invoices for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (owner_id = (select auth.uid()) or created_by = (select auth.uid())
      or oblicua_private.has_role('superadmin', 'admin', 'manager')))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

create policy invoice_items_read on public.invoice_items for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy invoice_items_insert on public.invoice_items for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.can_edit_invoice(invoice_id));
create policy invoice_items_update on public.invoice_items for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.can_edit_invoice(invoice_id))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- ─── Guardar un borrador con sus líneas en una sola transacción ───────────────
-- Seguridad del invocador: aplican los permisos y la RLS de quien guarda.
-- p_invoice: number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes.
-- p_items: [{ product_id, name, description, unit, quantity, unit_price, discount_pct, tax_rate }].
create function public.save_invoice(p_id uuid, p_invoice jsonb, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  saved uuid;
  uid uuid := (select auth.uid());
  org uuid := oblicua_private.current_organization_id();
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La factura necesita al menos una línea';
  end if;
  if p_id is null then
    insert into public.invoices(organization_id, created_by, number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes)
    values (org, uid, btrim(p_invoice->>'number'), coalesce((p_invoice->>'issue_date')::date, current_date),
      (p_invoice->>'due_date')::date, coalesce((p_invoice->>'owner_id')::uuid, uid), (p_invoice->>'contact_id')::uuid,
      (p_invoice->>'company_id')::uuid, (p_invoice->>'deal_id')::uuid, nullif(btrim(p_invoice->>'notes'), ''))
    returning id into saved;
  else
    update public.invoices set
      number = btrim(p_invoice->>'number'),
      issue_date = coalesce((p_invoice->>'issue_date')::date, issue_date),
      due_date = (p_invoice->>'due_date')::date,
      owner_id = coalesce((p_invoice->>'owner_id')::uuid, owner_id),
      contact_id = (p_invoice->>'contact_id')::uuid,
      company_id = (p_invoice->>'company_id')::uuid,
      deal_id = (p_invoice->>'deal_id')::uuid,
      notes = nullif(btrim(p_invoice->>'notes'), '')
    where id = p_id and deleted_at is null
    returning id into saved;
    if saved is null then raise exception 'La factura no existe o no tienes permiso para editarla'; end if;
    update public.invoice_items set deleted_at = now(), deleted_by = uid where invoice_id = saved and deleted_at is null;
  end if;
  insert into public.invoice_items(organization_id, created_by, invoice_id, product_id, position, name, description, unit,
    quantity, unit_price, discount_pct, tax_rate)
  select org, uid, saved, (item->>'product_id')::uuid, (ordinality - 1)::integer, btrim(item->>'name'),
    nullif(btrim(item->>'description'), ''), nullif(btrim(item->>'unit'), ''), (item->>'quantity')::numeric,
    (item->>'unit_price')::numeric, coalesce((item->>'discount_pct')::numeric, 0), coalesce((item->>'tax_rate')::numeric, 0)
  from jsonb_array_elements(p_items) with ordinality as t(item, ordinality);
  return saved;
end;
$$;
revoke all on function public.save_invoice(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_invoice(uuid, jsonb, jsonb) to authenticated;

-- ─── Informe: ventas por asesor ───────────────────────────────────────────────
-- Facturas emitidas y pagadas (las anuladas y borradores no cuentan) por fecha de emisión.
create function public.invoice_sales_by_owner(p_from date default null, p_to date default null)
returns table(owner_id uuid, invoice_count bigint, subtotal numeric, tax_total numeric, total numeric, paid_total numeric)
language sql stable security invoker set search_path = '' as $$
  select i.owner_id, count(*), sum(i.subtotal), sum(i.tax_total), sum(i.total),
    coalesce(sum(i.total) filter (where i.status = 'paid'), 0)
  from public.invoices i
  where i.deleted_at is null and i.status in ('issued', 'paid')
    and (p_from is null or i.issue_date >= p_from) and (p_to is null or i.issue_date <= p_to)
  group by i.owner_id
  order by sum(i.total) desc
$$;
revoke all on function public.invoice_sales_by_owner(date, date) from public, anon;
grant execute on function public.invoice_sales_by_owner(date, date) to authenticated;

commit;
