begin;

-- ─── Permiso «Gestionar facturas» ────────────────────────────────────────────
-- Cualquier persona de la cuenta crea facturas: mientras son borrador, quien la
-- registró y su asesor la corrigen, la eliminan y la emiten. Una vez creada, solo
-- quien tiene este permiso (y los administradores) la edita, la anula, registra o
-- revierte su pago. Se da por rol (Configuración → Permisos) o por persona.
-- Reemplaza la regla de 20261130090000, donde cualquiera registraba el pago.

alter table public.role_permissions add column can_manage_invoices boolean not null default false;
update public.role_permissions set can_manage_invoices = role in ('admin', 'manager');
alter table public.user_permissions add column can_manage_invoices boolean not null default false;

create function oblicua_private.can_manage_invoices()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p.role in ('superadmin', 'admin') then true
      else coalesce(u.can_manage_invoices, r.can_manage_invoices, false) end
    from public.profiles p
    left join public.user_permissions u on u.user_id = p.id and u.organization_id = p.organization_id
    left join public.role_permissions r on r.organization_id = p.organization_id and r.role = p.role
    where p.id = (select auth.uid()) and p.deleted_at is null
  ), false)
$$;
revoke all on function oblicua_private.can_manage_invoices() from public, anon;
grant execute on function oblicua_private.can_manage_invoices() to authenticated;

-- Editar (líneas, datos, estado): quien gestiona facturas o, en borrador, quien la
-- registró y su asesor.
create or replace function oblicua_private.can_edit_invoice(p_invoice_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i
    where i.id = p_invoice_id and i.deleted_at is null
      and i.organization_id = oblicua_private.current_organization_id()
      and (oblicua_private.can_manage_invoices()
        or (i.status = 'draft' and (i.owner_id = (select auth.uid()) or i.created_by = (select auth.uid()))))
  )
$$;

-- Enviar por correo no cambia la factura: lo siguen haciendo quien la registró y su asesor.
create function oblicua_private.can_send_invoice(p_invoice_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i
    where i.id = p_invoice_id and i.deleted_at is null
      and i.organization_id = oblicua_private.current_organization_id()
      and (oblicua_private.can_manage_invoices() or i.owner_id = (select auth.uid()) or i.created_by = (select auth.uid()))
  )
$$;
revoke all on function oblicua_private.can_send_invoice(uuid) from public, anon;
grant execute on function oblicua_private.can_send_invoice(uuid) to authenticated;

drop policy invoices_update on public.invoices;
create policy invoices_update on public.invoices for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (oblicua_private.can_manage_invoices()
      or (status = 'draft' and (owner_id = (select auth.uid()) or created_by = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

drop policy invoice_sends_insert on public.invoice_sends;
create policy invoice_sends_insert on public.invoice_sends for insert to authenticated
  with check (organization_id = oblicua_private.current_organization_id() and created_by = (select auth.uid())
    and oblicua_private.can_send_invoice(invoice_id)
    and exists (select 1 from public.invoices i where i.id = invoice_id and i.status in ('issued', 'paid')));

-- Registrar el pago: solo quien gestiona facturas.
create or replace function public.register_invoice_payment(p_invoice_id uuid, p_paid_on date default null, p_paid_method_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  if not oblicua_private.can_manage_invoices() then
    raise exception 'Solo quien tiene el permiso «Gestionar facturas» registra pagos' using errcode = '42501';
  end if;
  select status into v_status from public.invoices
  where id = p_invoice_id and organization_id = oblicua_private.current_organization_id() and deleted_at is null
  for update;
  if not found then raise exception 'La factura no existe o fue eliminada' using errcode = 'P0002'; end if;
  if v_status <> 'issued' then raise exception 'Solo se registra el pago de una factura abierta'; end if;
  if p_paid_on is not null and p_paid_on > current_date + 1 then raise exception 'La fecha de pago no puede ser futura'; end if;
  update public.invoices
  set status = 'paid', paid_on = coalesce(p_paid_on, current_date), paid_method_id = p_paid_method_id
  where id = p_invoice_id;
end;
$$;

-- Cuentas nuevas: administrador y gerente gestionan facturas; ventas no.
create or replace function oblicua_private.seed_role_permissions(p_org_id uuid)
returns void language sql set search_path = '' as $$
  insert into public.role_permissions(
    organization_id, role,
    contact_view_scope, contact_can_create, contact_edit_scope, contact_delete_scope,
    company_view_scope, company_can_create, company_edit_scope, company_delete_scope,
    deal_view_scope, deal_can_create, deal_edit_scope, deal_delete_scope,
    can_manage_team, can_export, can_manage_invoices
  )
  values
    (p_org_id, 'admin',
      'all', true, 'all', 'all',
      'all', true, 'all', 'all',
      'all', true, 'all', 'all',
      true, true, true),
    (p_org_id, 'manager',
      'all', true, 'all', 'none',
      'all', true, 'all', 'none',
      'all', true, 'all', 'all',
      false, true, true),
    (p_org_id, 'sales',
      'all', true, 'own', 'none',
      'all', false, 'none', 'none',
      'all', true, 'own', 'none',
      false, false, false)
  on conflict do nothing;
$$;

create or replace function public.save_role_permissions(p_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org_id uuid;
  v_item   jsonb;
  v_role   text;
begin
  select p.organization_id into v_org_id
  from public.profiles p
  where p.id = auth.uid() and p.role = 'superadmin' and p.deleted_at is null;
  if v_org_id is null then raise exception 'Solo el superadministrador puede modificar los permisos'; end if;

  for v_item in select * from jsonb_array_elements(p_permissions)
  loop
    v_role := v_item->>'role';
    if v_role not in ('admin', 'manager', 'sales') then continue; end if;

    update public.role_permissions set
      contact_view_scope   = coalesce(v_item->>'contactViewScope',   contact_view_scope),
      contact_can_create   = coalesce((v_item->>'contactCanCreate')::boolean, contact_can_create),
      contact_edit_scope   = coalesce(v_item->>'contactEditScope',   contact_edit_scope),
      contact_delete_scope = coalesce(v_item->>'contactDeleteScope', contact_delete_scope),
      company_view_scope   = coalesce(v_item->>'companyViewScope',   company_view_scope),
      company_can_create   = coalesce((v_item->>'companyCanCreate')::boolean, company_can_create),
      company_edit_scope   = coalesce(v_item->>'companyEditScope',   company_edit_scope),
      company_delete_scope = coalesce(v_item->>'companyDeleteScope', company_delete_scope),
      deal_view_scope      = coalesce(v_item->>'dealViewScope',      deal_view_scope),
      deal_can_create      = coalesce((v_item->>'dealCanCreate')::boolean, deal_can_create),
      deal_edit_scope      = coalesce(v_item->>'dealEditScope',      deal_edit_scope),
      deal_delete_scope    = coalesce(v_item->>'dealDeleteScope',    deal_delete_scope),
      can_manage_team      = coalesce((v_item->>'canManageTeam')::boolean, can_manage_team),
      can_export           = coalesce((v_item->>'canExport')::boolean,     can_export),
      can_manage_invoices  = coalesce((v_item->>'canManageInvoices')::boolean, can_manage_invoices)
    where organization_id = v_org_id and role = v_role;
  end loop;

  perform public.log_audit_event('permissions_changed', 'permissions', v_org_id::text,
    'Matriz de permisos', p_permissions);
end;
$$;

commit;
