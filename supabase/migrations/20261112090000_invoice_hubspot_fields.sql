begin;

-- ─── Datos de la factura como en HubSpot ──────────────────────────────────────
-- Se guardan en la factura tal como se capturaron al facturar (pueden diferir de
-- la ficha del contacto). Siguen editables tras emitir; una anulada no cambia.
alter table public.invoices
  add column client_document text check (client_document is null or length(btrim(client_document)) between 1 and 40),
  add column client_contact_info text check (client_contact_info is null or length(btrim(client_contact_info)) between 1 and 300),
  add column seller_name text check (seller_name is null or length(btrim(seller_name)) between 1 and 120),
  add column point_of_sale text check (point_of_sale is null or length(btrim(point_of_sale)) between 1 and 120);
create index invoices_point_of_sale_idx on public.invoices(organization_id, point_of_sale) where deleted_at is null and point_of_sale is not null;
grant update (client_document, client_contact_info, seller_name, point_of_sale) on public.invoices to authenticated;

-- ─── Facturas importadas de HubSpot ───────────────────────────────────────────
-- La importación dejó estos datos como líneas de las notas; se toman del archivo
-- de HubSpot y se quitan de las notas. Sin tocar updated_at ni las validaciones
-- de estado (las anuladas también se completan).
alter table public.invoices disable trigger invoices_validate, disable trigger invoices_updated_at;
update public.invoices i set
  client_document = nullif(left(btrim(r.properties->>'cedula_cliente'), 40), ''),
  -- En HubSpot «Correo y teléfono del cliente»; el teléfono aparte se agrega si no está ya.
  client_contact_info = nullif(left(concat_ws(' ', nullif(btrim(r.properties->>'correo_cliente'), ''),
    case when strpos(coalesce(r.properties->>'correo_cliente', ''), btrim(r.properties->>'telefono_cliente')) = 0
      then nullif(btrim(r.properties->>'telefono_cliente'), '') end), 300), ''),
  seller_name = nullif(left(btrim(r.properties->>'vendedor'), 120), ''),
  point_of_sale = nullif(left(btrim(r.properties->>'punto_de_venta'), 120), ''),
  notes = nullif(btrim(regexp_replace(i.notes,
    '^(Cédula del cliente|Correo del cliente|Teléfono del cliente|Punto de venta|Vendedor): [^\n]*\n?', '', 'gn'), E' \n'), '')
from hubspot_archive.records r
where r.organization_id = i.organization_id and r.object_type = 'invoices' and r.crm_table = 'invoices' and r.crm_id = i.id;
alter table public.invoices enable trigger invoices_validate, enable trigger invoices_updated_at;

-- ─── Guardar un borrador con sus líneas en una sola transacción ───────────────
-- p_invoice: number, issue_date, due_date, owner_id, contact_id, company_id, deal_id, notes,
--   client_document, client_contact_info, seller_name, point_of_sale.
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
      client_document, client_contact_info, seller_name, point_of_sale)
    values (org, uid, btrim(p_invoice->>'number'), coalesce((p_invoice->>'issue_date')::date, current_date),
      (p_invoice->>'due_date')::date, coalesce((p_invoice->>'owner_id')::uuid, uid), (p_invoice->>'contact_id')::uuid,
      (p_invoice->>'company_id')::uuid, (p_invoice->>'deal_id')::uuid, nullif(btrim(p_invoice->>'notes'), ''),
      nullif(btrim(p_invoice->>'client_document'), ''), nullif(btrim(p_invoice->>'client_contact_info'), ''),
      nullif(btrim(p_invoice->>'seller_name'), ''), nullif(btrim(p_invoice->>'point_of_sale'), ''))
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
      point_of_sale = nullif(btrim(p_invoice->>'point_of_sale'), '')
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

-- ─── Próximo número de factura ────────────────────────────────────────────────
-- Toma el prefijo de la última factura registrada (p. ej. «CDCVFP-») y sigue el
-- mayor número con ese prefijo, con el mismo relleno de ceros. Es una sugerencia:
-- el índice único de números evita duplicados si dos personas la usan a la vez.
create function public.next_invoice_number()
returns text language sql stable security invoker set search_path = '' as $$
  with last as (
    select left(number, length(number) - length(substring(number from '[0-9]+$'))) as prefix,
      length(substring(number from '[0-9]+$')) as width
    from public.invoices
    where organization_id = oblicua_private.current_organization_id() and deleted_at is null and number ~ '[0-9]+$'
    order by created_at desc, number desc
    limit 1
  ), next as (
    select l.prefix, l.width, max(substring(i.number from length(l.prefix) + 1)::numeric) + 1 as value
    from last l join public.invoices i on i.organization_id = oblicua_private.current_organization_id() and i.deleted_at is null
      and left(i.number, length(l.prefix)) = l.prefix and substring(i.number from length(l.prefix) + 1) ~ '^[0-9]+$'
    group by l.prefix, l.width
  )
  select prefix || lpad(value::text, greatest(width, length(value::text)), '0') from next
$$;
revoke all on function public.next_invoice_number() from public, anon;
grant execute on function public.next_invoice_number() to authenticated;

-- Puntos de venta ya usados en la cuenta, para sugerirlos al facturar.
create function public.invoice_points_of_sale()
returns setof text language sql stable security invoker set search_path = '' as $$
  select distinct point_of_sale from public.invoices
  where organization_id = oblicua_private.current_organization_id() and deleted_at is null and point_of_sale is not null
  order by 1
$$;
revoke all on function public.invoice_points_of_sale() from public, anon;
grant execute on function public.invoice_points_of_sale() to authenticated;

commit;
