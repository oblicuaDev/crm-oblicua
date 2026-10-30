begin;

-- Fecha y autor del último cambio (tablas de configuración de la cuenta).
create function oblicua_private.stamp_updated_by()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
revoke all on function oblicua_private.stamp_updated_by() from public, anon, authenticated;

-- ─── Sedes (Configuración › Sedes) ────────────────────────────────────────────
-- Son los puntos de venta de la cuenta. Cada una lleva los datos de empresa que
-- salen en el documento de sus facturas (como «La información de tu empresa» de
-- un ajuste preestablecido) y puede fijar el ajuste con que facturan.
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  -- Mismo largo que invoices.point_of_sale: es el nombre que se guarda en la factura.
  name text not null check (length(btrim(name)) between 1 and 120),
  company_name text check (company_name is null or length(btrim(company_name)) between 1 and 200),
  address_line1 text check (address_line1 is null or length(btrim(address_line1)) between 1 and 200),
  address_line2 text check (address_line2 is null or length(btrim(address_line2)) between 1 and 200),
  city text check (city is null or length(btrim(city)) between 1 and 100),
  state text check (state is null or length(btrim(state)) between 1 and 100),
  postal_code text check (postal_code is null or length(btrim(postal_code)) between 1 and 20),
  country text check (country is null or length(btrim(country)) between 1 and 100),
  preset_id uuid,
  -- Inactiva: no se ofrece en facturas nuevas; las que ya la usan la conservan.
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  foreign key (organization_id, preset_id) references public.invoice_presets(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index locations_name_idx on public.locations(organization_id, lower(btrim(name))) where deleted_at is null;
create trigger locations_stamp before insert or update on public.locations
  for each row execute function oblicua_private.stamp_updated_by();

-- El ajuste de la sede debe estar activo y ser de la cuenta.
create function oblicua_private.validate_location()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.preset_id is not null and (tg_op = 'INSERT' or new.preset_id is distinct from old.preset_id)
      and not exists (select 1 from public.invoice_presets p
        where p.id = new.preset_id and p.organization_id = new.organization_id and p.deleted_at is null) then
    raise exception 'El ajuste preestablecido no existe o fue eliminado';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_location() from public, anon, authenticated;
create trigger locations_validate before insert or update of preset_id on public.locations
  for each row execute function oblicua_private.validate_location();

-- Sede de cada usuario: con ella se abren sus facturas nuevas. Una por usuario.
create table public.member_locations (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null,
  location_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  primary key (organization_id, user_id),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id),
  foreign key (organization_id, location_id) references public.locations(organization_id, id)
);
create index member_locations_location_idx on public.member_locations(location_id);

alter table public.locations enable row level security;
alter table public.member_locations enable row level security;
revoke all on public.locations, public.member_locations from anon, authenticated;
grant select, insert on public.locations, public.member_locations to authenticated;
grant update (name, company_name, address_line1, address_line2, city, state, postal_code, country, preset_id, is_active, deleted_at, deleted_by)
  on public.locations to authenticated;
grant update (location_id) on public.member_locations to authenticated;
grant delete on public.member_locations to authenticated;
-- Todos las consultan (al facturar); las administran el superadministrador y los administradores.
create policy locations_read on public.locations for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy locations_insert on public.locations for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.is_account_admin());
create policy locations_update on public.locations for update to authenticated
  using (organization_id = oblicua_private.current_organization_id() and deleted_at is null and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy member_locations_read on public.member_locations for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());
create policy member_locations_insert on public.member_locations for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.is_account_admin());
create policy member_locations_update on public.member_locations for update to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id());
create policy member_locations_delete on public.member_locations for delete to authenticated
  using (organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin());

-- Las sedes de partida son los puntos de venta ya usados en las facturas (los de HubSpot).
insert into public.locations(organization_id, name, created_by)
select distinct on (i.organization_id, lower(btrim(i.point_of_sale))) i.organization_id, btrim(i.point_of_sale),
  (select p.id from public.profiles p where p.organization_id = i.organization_id and p.role = 'superadmin' order by p.created_at limit 1)
from public.invoices i
where i.deleted_at is null and i.point_of_sale is not null
  and exists (select 1 from public.profiles p where p.organization_id = i.organization_id and p.role = 'superadmin')
order by i.organization_id, lower(btrim(i.point_of_sale)), i.created_at;

-- ─── Métodos de pago (Configuración › Información general) ────────────────────
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  -- Inactivo: no se ofrece en facturas ni pagos nuevos.
  is_active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index payment_methods_name_idx on public.payment_methods(organization_id, lower(btrim(name))) where deleted_at is null;
create trigger payment_methods_stamp before insert or update on public.payment_methods
  for each row execute function oblicua_private.stamp_updated_by();

alter table public.payment_methods enable row level security;
revoke all on public.payment_methods from anon, authenticated;
grant select, insert on public.payment_methods to authenticated;
grant update (name, is_active, position, deleted_at, deleted_by) on public.payment_methods to authenticated;
create policy payment_methods_read on public.payment_methods for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy payment_methods_insert on public.payment_methods for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.is_account_admin());
create policy payment_methods_update on public.payment_methods for update to authenticated
  using (organization_id = oblicua_private.current_organization_id() and deleted_at is null and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Métodos de partida para las cuentas que ya existen; cada cuenta los ajusta.
insert into public.payment_methods(organization_id, name, position, created_by)
select o.id, m.name, m.position,
  (select p.id from public.profiles p where p.organization_id = o.id and p.role = 'superadmin' order by p.created_at limit 1)
from public.organizations o
cross join (values ('Efectivo', 0), ('Transferencia bancaria', 1), ('Tarjeta débito', 2), ('Tarjeta de crédito', 3)) as m(name, position)
where o.deleted_at is null and exists (select 1 from public.profiles p where p.organization_id = o.id and p.role = 'superadmin');

-- ─── Sede y métodos de pago de cada factura ───────────────────────────────────
-- location_id: sede (punto de venta). point_of_sale sigue guardando su nombre tal
--   como se facturó, para los informes, la API y lo importado de HubSpot.
-- payment_method_id: método con que se acordó pagar (al crear la factura).
-- paid_method_id: método con que se pagó (al registrar el pago).
alter table public.invoices
  add column location_id uuid,
  add column payment_method_id uuid,
  add column paid_method_id uuid,
  add foreign key (organization_id, location_id) references public.locations(organization_id, id),
  add foreign key (organization_id, payment_method_id) references public.payment_methods(organization_id, id),
  add foreign key (organization_id, paid_method_id) references public.payment_methods(organization_id, id),
  add check (paid_method_id is null or status = 'paid');
create index invoices_location_idx on public.invoices(organization_id, location_id) where deleted_at is null and location_id is not null;
grant update (location_id, payment_method_id, paid_method_id) on public.invoices to authenticated;

-- Las facturas existentes quedan en la sede de su punto de venta (sin tocar
-- updated_at ni las validaciones de estado: las anuladas también).
alter table public.invoices disable trigger invoices_validate, disable trigger invoices_updated_at;
update public.invoices i set location_id = l.id
from public.locations l
where l.organization_id = i.organization_id and l.deleted_at is null
  and lower(btrim(l.name)) = lower(btrim(i.point_of_sale)) and i.location_id is null;
alter table public.invoices enable trigger invoices_validate, enable trigger invoices_updated_at;

-- Sede y punto de venta siempre coinciden:
--  · al elegir una sede, point_of_sale toma su nombre (y una factura nueva sin
--    ajuste toma el de la sede);
--  · al escribir un punto de venta (API, importaciones), se busca la sede con ese nombre.
-- Sede y métodos nuevos deben estar activos y ser de la cuenta.
create function oblicua_private.sync_invoice_location()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  place public.locations%rowtype;
begin
  if new.location_id is not null and (tg_op = 'INSERT' or new.location_id is distinct from old.location_id) then
    select * into place from public.locations l
    where l.id = new.location_id and l.organization_id = new.organization_id and l.deleted_at is null and l.is_active;
    if not found then raise exception 'La sede no existe o no está activa'; end if;
    new.point_of_sale := place.name;
    if tg_op = 'INSERT' and new.preset_id is null then new.preset_id := place.preset_id; end if;
  elsif new.point_of_sale is distinct from (case when tg_op = 'INSERT' then null else old.point_of_sale end) then
    new.location_id := (select l.id from public.locations l
      where l.organization_id = new.organization_id and l.deleted_at is null
        and lower(btrim(l.name)) = lower(btrim(new.point_of_sale)));
    if tg_op = 'INSERT' and new.preset_id is null and new.location_id is not null then
      new.preset_id := (select l.preset_id from public.locations l where l.id = new.location_id);
    end if;
  end if;
  if new.payment_method_id is not null and (tg_op = 'INSERT' or new.payment_method_id is distinct from old.payment_method_id)
      and not exists (select 1 from public.payment_methods m
        where m.id = new.payment_method_id and m.organization_id = new.organization_id and m.deleted_at is null and m.is_active) then
    raise exception 'El método de pago no existe o no está activo';
  end if;
  if new.paid_method_id is not null and (tg_op = 'INSERT' or new.paid_method_id is distinct from old.paid_method_id)
      and not exists (select 1 from public.payment_methods m
        where m.id = new.paid_method_id and m.organization_id = new.organization_id and m.deleted_at is null and m.is_active) then
    raise exception 'El método de pago no existe o no está activo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.sync_invoice_location() from public, anon, authenticated;
-- Antes que invoices_validate_document (orden alfabético): el ajuste tomado de la sede también se valida.
create trigger invoices_sync_location before insert or update of location_id, point_of_sale, payment_method_id, paid_method_id
  on public.invoices for each row execute function oblicua_private.sync_invoice_location();

-- ─── Envíos de la factura por correo ──────────────────────────────────────────
-- Los registra la función invoice-document con la sesión de quien envía; el
-- límite de correos por hora lo pone email_messages.
create table public.invoice_sends (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  invoice_id uuid not null,
  recipient text not null check (length(recipient) between 3 and 320),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  error text check (error is null or length(error) <= 1000),
  email_message_id uuid references public.email_messages(id),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  foreign key (organization_id, invoice_id) references public.invoices(organization_id, id)
);
create index invoice_sends_invoice_idx on public.invoice_sends(invoice_id, created_at desc);

alter table public.invoice_sends enable row level security;
revoke all on public.invoice_sends from anon, authenticated;
grant select, insert on public.invoice_sends to authenticated;
grant update (status, error) on public.invoice_sends to authenticated;
-- Todos ven los envíos de la cuenta; envía quien puede editar la factura (no anulada ni borrador).
create policy invoice_sends_read on public.invoice_sends for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());
create policy invoice_sends_insert on public.invoice_sends for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.can_edit_invoice(invoice_id)
    and exists (select 1 from public.invoices i where i.id = invoice_id and i.status in ('issued', 'paid')));
create policy invoice_sends_update on public.invoice_sends for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

-- ─── Guardar un borrador con sus líneas en una sola transacción ───────────────
-- p_invoice: number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes,
--   client_document, client_contact_info, seller_name, point_of_sale, preset_id,
--   location_id, payment_method_id. Con sede, el punto de venta es su nombre.
create or replace function public.save_invoice(p_id uuid, p_invoice jsonb, p_items jsonb)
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
    insert into public.invoices(organization_id, created_by, number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes,
      client_document, client_contact_info, seller_name, point_of_sale, preset_id, location_id, payment_method_id)
    values (org, uid, btrim(p_invoice->>'number'), coalesce((p_invoice->>'issue_date')::date, current_date),
      (p_invoice->>'due_date')::date, coalesce((p_invoice->>'owner_id')::uuid, uid), (p_invoice->>'contact_id')::uuid,
      (p_invoice->>'company_id')::uuid, (p_invoice->>'deal_id')::uuid, nullif(btrim(p_invoice->>'notes'), ''),
      nullif(btrim(p_invoice->>'client_document'), ''), nullif(btrim(p_invoice->>'client_contact_info'), ''),
      nullif(btrim(p_invoice->>'seller_name'), ''), nullif(btrim(p_invoice->>'point_of_sale'), ''), (p_invoice->>'preset_id')::uuid,
      (p_invoice->>'location_id')::uuid, (p_invoice->>'payment_method_id')::uuid)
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
      notes = nullif(btrim(p_invoice->>'notes'), ''),
      client_document = nullif(btrim(p_invoice->>'client_document'), ''),
      client_contact_info = nullif(btrim(p_invoice->>'client_contact_info'), ''),
      seller_name = nullif(btrim(p_invoice->>'seller_name'), ''),
      point_of_sale = nullif(btrim(p_invoice->>'point_of_sale'), ''),
      preset_id = (p_invoice->>'preset_id')::uuid,
      location_id = (p_invoice->>'location_id')::uuid,
      payment_method_id = (p_invoice->>'payment_method_id')::uuid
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

commit;
