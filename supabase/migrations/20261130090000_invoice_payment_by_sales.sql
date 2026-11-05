begin;

-- ─── Registrar el pago de cualquier factura ──────────────────────────────────
-- Quien recibe el dinero no siempre es quien hizo la factura (caja, otra sede).
-- Cualquier persona activa de la cuenta puede pasar una factura de «Abierto» a
-- «Pagado» con la fecha y el método de pago. Lo demás (editar, anular, revertir
-- el pago) sigue reservado al asesor, a quien la registró y a los administradores
-- (política invoices_update). paid_by guarda quién registró el pago.

alter table public.invoices
  add column paid_by uuid references auth.users(id) on delete set null;

-- paid_by se llena al pasar a pagada y se borra al revertir el pago, venga el
-- cambio de la función de abajo o de una edición directa del asesor.
create function oblicua_private.invoices_track_paid_by()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    new.paid_by := (select auth.uid());
  elsif new.status <> 'paid' then
    new.paid_by := null;
  end if;
  return new;
end;
$$;
create trigger invoices_track_paid_by before update of status on public.invoices
  for each row execute function oblicua_private.invoices_track_paid_by();

create function public.register_invoice_payment(p_invoice_id uuid, p_paid_on date default null, p_paid_method_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  if not oblicua_private.has_role('superadmin', 'admin', 'manager', 'sales') then
    raise exception 'No tienes permiso para registrar pagos' using errcode = '42501';
  end if;
  select status into v_status from public.invoices
  where id = p_invoice_id and organization_id = oblicua_private.current_organization_id() and deleted_at is null
  for update;
  if not found then raise exception 'La factura no existe o fue eliminada' using errcode = 'P0002'; end if;
  if v_status <> 'issued' then raise exception 'Solo se registra el pago de una factura abierta'; end if;
  if p_paid_on is not null and p_paid_on > current_date + 1 then raise exception 'La fecha de pago no puede ser futura'; end if;

  -- Los triggers de la tabla validan el método de pago, sincronizan la sede y
  -- disparan los webhooks igual que una edición normal.
  update public.invoices
  set status = 'paid', paid_on = coalesce(p_paid_on, current_date), paid_method_id = p_paid_method_id
  where id = p_invoice_id;
end;
$$;
revoke all on function public.register_invoice_payment(uuid, date, uuid) from public, anon;
grant execute on function public.register_invoice_payment(uuid, date, uuid) to authenticated;

commit;
