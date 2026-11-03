begin;

-- ─── Ajustes preestablecidos de facturas (Configuración › Objetos › Facturas) ──
-- Como en HubSpot, cada cuenta tiene varios y uno predeterminado; cada factura
-- usa uno. Fijan cómo se presenta el documento y los valores con que se abre una
-- factura nueva. Sin ninguno guardado valen los predeterminados (réplica en
-- lib/invoiceSettings.ts).
create table public.invoice_presets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  is_default boolean not null default false,
  -- Título del documento; sin título propio es «Factura».
  document_title text check (document_title is null or length(btrim(document_title)) between 1 and 60),
  -- Hasta cuatro datos de la factura que van junto al número y las fechas.
  document_fields text[] not null default '{}' check (cardinality(document_fields) <= 4
    and document_fields <@ array['client_document', 'client_contact_info', 'seller_name', 'point_of_sale', 'owner', 'deal']),
  -- Quien factura puede cambiar esos datos en cada factura.
  allow_field_changes boolean not null default false,
  -- La información de tu empresa, tal como sale en el documento.
  company_name text check (company_name is null or length(btrim(company_name)) between 1 and 200),
  address_line1 text check (address_line1 is null or length(btrim(address_line1)) between 1 and 200),
  address_line2 text check (address_line2 is null or length(btrim(address_line2)) between 1 and 200),
  city text check (city is null or length(btrim(city)) between 1 and 100),
  state text check (state is null or length(btrim(state)) between 1 and 100),
  postal_code text check (postal_code is null or length(btrim(postal_code)) between 1 and 20),
  country text check (country is null or length(btrim(country)) between 1 and 100),
  -- Días de los términos de pago neto; «Vence al recibirse» (0) siempre está.
  payment_terms integer[] not null default '{7,10,15,30,60,90}' check (cardinality(payment_terms) <= 12
    and array_position(payment_terms, null) is null and 1 <= all(payment_terms) and 365 >= all(payment_terms)),
  default_payment_term integer not null default 0 check (default_payment_term = 0 or default_payment_term = any(payment_terms)),
  -- Comentarios con que se abre cada factura nueva.
  default_comments text check (default_comments is null or char_length(default_comments) <= 4000),
  -- [{ "type": "NIT", "number": "900123456-7" }]
  tax_ids jsonb not null default '[]' check (jsonb_typeof(tax_ids) = 'array' and jsonb_array_length(tax_ids) <= 5),
  -- Aviso de divisa e impuestos al pie del documento.
  show_tax_notice boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  -- El predeterminado no se elimina: antes se elige otro.
  check (deleted_at is null or not is_default)
);
create unique index invoice_presets_default_idx on public.invoice_presets(organization_id) where is_default and deleted_at is null;
create unique index invoice_presets_name_idx on public.invoice_presets(organization_id, lower(btrim(name))) where deleted_at is null;

create function oblicua_private.stamp_invoice_preset()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
revoke all on function oblicua_private.stamp_invoice_preset() from public, anon, authenticated;
create trigger invoice_presets_stamp before insert or update on public.invoice_presets
  for each row execute function oblicua_private.stamp_invoice_preset();

-- Todos los miembros los leen (al facturar y ver el documento); los cambian los administradores.
alter table public.invoice_presets enable row level security;
revoke all on public.invoice_presets from anon, authenticated;
grant select, insert on public.invoice_presets to authenticated;
grant update (name, is_default, document_title, document_fields, allow_field_changes, company_name, address_line1, address_line2,
  city, state, postal_code, country, payment_terms, default_payment_term, default_comments, tax_ids, show_tax_notice, deleted_at, deleted_by)
  on public.invoice_presets to authenticated;
create policy invoice_presets_read on public.invoice_presets for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy invoice_presets_insert on public.invoice_presets for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.is_account_admin());
create policy invoice_presets_update on public.invoice_presets for update to authenticated
  using (organization_id = oblicua_private.current_organization_id() and deleted_at is null and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Cambia el predeterminado de la cuenta en una sola transacción (el índice admite uno solo).
create function public.set_default_invoice_preset(p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not oblicua_private.is_account_admin() then
    raise exception 'Solo un administrador cambia el ajuste predeterminado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.invoice_presets where id = p_id and deleted_at is null) then
    raise exception 'El ajuste preestablecido no existe o fue eliminado';
  end if;
  update public.invoice_presets set is_default = false
  where organization_id = oblicua_private.current_organization_id() and is_default and id <> p_id;
  update public.invoice_presets set is_default = true where id = p_id and not is_default;
end;
$$;
revoke all on function public.set_default_invoice_preset(uuid) from public, anon;
grant execute on function public.set_default_invoice_preset(uuid) to authenticated;

-- ─── Ajuste y datos del documento de cada factura ─────────────────────────────
-- preset_id: el ajuste con que se presenta (sin valor, el predeterminado).
-- document_fields: sus propios campos, si el ajuste permite cambiarlos.
alter table public.invoices
  add column preset_id uuid,
  add column document_fields text[] check (document_fields is null or (cardinality(document_fields) <= 4
    and document_fields <@ array['client_document', 'client_contact_info', 'seller_name', 'point_of_sale', 'owner', 'deal'])),
  add foreign key (organization_id, preset_id) references public.invoice_presets(organization_id, id);
create index invoices_preset_idx on public.invoices(organization_id, preset_id) where deleted_at is null and preset_id is not null;
grant update (preset_id, document_fields) on public.invoices to authenticated;

create function oblicua_private.validate_invoice_document()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.preset_id is not null and (tg_op = 'INSERT' or new.preset_id is distinct from old.preset_id)
      and not exists (select 1 from public.invoice_presets p
        where p.id = new.preset_id and p.organization_id = new.organization_id and p.deleted_at is null) then
    raise exception 'El ajuste preestablecido no existe o fue eliminado';
  end if;
  if new.document_fields is not null and (tg_op = 'INSERT' or new.document_fields is distinct from old.document_fields)
      and not coalesce((select p.allow_field_changes from public.invoice_presets p
        where p.organization_id = new.organization_id and p.deleted_at is null
          and (p.id = new.preset_id or (new.preset_id is null and p.is_default))), false) then
    raise exception 'El ajuste no permite cambiar los campos personalizados de la factura';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_invoice_document() from public, anon, authenticated;
create trigger invoices_validate_document before insert or update of preset_id, document_fields on public.invoices
  for each row execute function oblicua_private.validate_invoice_document();

-- ─── Guardar un borrador con sus líneas en una sola transacción ───────────────
-- p_invoice: number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes,
--   client_document, client_contact_info, seller_name, point_of_sale, preset_id.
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
      client_document, client_contact_info, seller_name, point_of_sale, preset_id)
    values (org, uid, btrim(p_invoice->>'number'), coalesce((p_invoice->>'issue_date')::date, current_date),
      (p_invoice->>'due_date')::date, coalesce((p_invoice->>'owner_id')::uuid, uid), (p_invoice->>'contact_id')::uuid,
      (p_invoice->>'company_id')::uuid, (p_invoice->>'deal_id')::uuid, nullif(btrim(p_invoice->>'notes'), ''),
      nullif(btrim(p_invoice->>'client_document'), ''), nullif(btrim(p_invoice->>'client_contact_info'), ''),
      nullif(btrim(p_invoice->>'seller_name'), ''), nullif(btrim(p_invoice->>'point_of_sale'), ''), (p_invoice->>'preset_id')::uuid)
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
      preset_id = (p_invoice->>'preset_id')::uuid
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
