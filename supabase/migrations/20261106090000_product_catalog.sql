begin;

-- ¿El usuario actual es administrador activo (superadmin o admin) de su cuenta?
create function oblicua_private.is_account_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role in ('superadmin', 'admin') and p.deleted_at is null)
$$;
revoke all on function oblicua_private.is_account_admin() from public, anon, authenticated;
grant execute on function oblicua_private.is_account_admin() to authenticated;

-- ─── Catálogo de productos (filas por cuenta) ─────────────────────────────────
-- Lo usan facturas y cotizaciones. Las líneas copian nombre, precio e IVA al
-- elegir el producto: cambiar el catálogo no altera documentos ya registrados.
create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 200),
  -- Código o referencia interna (opcional).
  code text check (code is null or length(btrim(code)) between 1 and 60),
  description text check (description is null or char_length(description) <= 2000),
  unit text not null default 'unidad' check (length(btrim(unit)) between 1 and 40),
  -- Precio unitario antes de IVA, en la moneda de la cuenta (COP).
  unit_price numeric(15,2) not null default 0 check (unit_price between 0 and 9999999999999),
  -- IVA sugerido para las líneas, en porcentaje.
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  -- Inactivo: no se ofrece en documentos nuevos, pero sigue en los que ya lo usan.
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index products_active_name_idx on public.products(organization_id, lower(btrim(name))) where deleted_at is null;
create unique index products_active_code_idx on public.products(organization_id, lower(btrim(code))) where deleted_at is null and code is not null;
create trigger products_updated_at before update on public.products
  for each row execute function oblicua_private.touch_updated_at();

alter table public.products enable row level security;
revoke all on public.products from anon, authenticated;
grant select, insert on public.products to authenticated;
grant update (name, code, description, unit, unit_price, tax_rate, is_active, deleted_at, deleted_by) on public.products to authenticated;

-- Todos los miembros consultan el catálogo; solo los administradores lo administran.
create policy products_read on public.products for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or oblicua_private.is_account_admin()));
create policy products_insert on public.products for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and oblicua_private.is_account_admin());
create policy products_update on public.products for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_account_admin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
