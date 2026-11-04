begin;

-- ─── Reserva de números de factura ────────────────────────────────────────────
-- Como las sillas de un cine: al abrir «Crear factura» (o convertir una cotización)
-- la base aparta el siguiente número para esa persona. Mientras el formulario
-- siga abierto la app renueva la reserva; si se cierra sin guardar, se libera, y
-- si el navegador se cierra, vence sola a los 10 minutos. Nadie más puede usar un
-- número reservado y vigente, ni a mano ni desde la API.
--
-- Un número liberado o vencido vuelve a entregarse antes de seguir la secuencia,
-- para no dejar huecos en la numeración.
--
-- Todo se serializa con el mismo candado por cuenta que ya usaba la API
-- ('invoice_number:' || organization_id), así dos personas nunca reciben el mismo.

create table public.invoice_number_reservations (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  number text not null check (length(btrim(number)) between 1 and 40),
  reserved_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, number)
);
create index invoice_number_reservations_lookup_idx on public.invoice_number_reservations(organization_id, lower(btrim(number)));
comment on table public.invoice_number_reservations is
  'Números de factura apartados por quien está creando una factura. expires_at <= now(): libre para volver a entregarse.';

-- Solo se maneja con las funciones de abajo.
alter table public.invoice_number_reservations enable row level security;
revoke all on public.invoice_number_reservations from anon, authenticated;

create function oblicua_private.lock_invoice_numbers(p_organization_id uuid)
returns void language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('invoice_number:' || p_organization_id::text, 0))
$$;

-- Siguiente número libre de la cuenta (quien llama ya tiene el candado). Misma
-- regla de siempre: prefijo y relleno de la última factura registrada; primero un
-- número liberado o vencido, si no, el mayor entre facturas y reservas + 1. Ve
-- todas las facturas de la cuenta, no solo las que el usuario puede ver.
create function oblicua_private.allocate_invoice_number(p_organization_id uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prefix text;
  v_width int;
  v_number text;
  v_next numeric;
begin
  -- Reservas cuyo número ya quedó en una factura: no se vuelven a entregar.
  delete from public.invoice_number_reservations r
  where r.organization_id = p_organization_id
    and exists (select 1 from public.invoices i where i.organization_id = p_organization_id and i.deleted_at is null
      and lower(btrim(i.number)) = lower(btrim(r.number)));

  select left(number, length(number) - length(substring(number from '[0-9]+$'))), length(substring(number from '[0-9]+$'))
    into v_prefix, v_width
  from public.invoices
  where organization_id = p_organization_id and deleted_at is null and number ~ '[0-9]+$'
  order by created_at desc, number desc
  limit 1;
  if v_width is null then return null; end if;

  select r.number into v_number
  from public.invoice_number_reservations r
  where r.organization_id = p_organization_id and r.expires_at <= now()
    and left(r.number, length(v_prefix)) = v_prefix and substring(r.number from length(v_prefix) + 1) ~ '^[0-9]+$'
  order by substring(r.number from length(v_prefix) + 1)::numeric
  limit 1;
  if v_number is not null then return v_number; end if;

  select max(value) + 1 into v_next from (
    select substring(i.number from length(v_prefix) + 1)::numeric as value
    from public.invoices i
    where i.organization_id = p_organization_id and i.deleted_at is null
      and left(i.number, length(v_prefix)) = v_prefix and substring(i.number from length(v_prefix) + 1) ~ '^[0-9]+$'
    union all
    select substring(r.number from length(v_prefix) + 1)::numeric
    from public.invoice_number_reservations r
    where r.organization_id = p_organization_id
      and left(r.number, length(v_prefix)) = v_prefix and substring(r.number from length(v_prefix) + 1) ~ '^[0-9]+$'
  ) numbers;
  return v_prefix || lpad(v_next::text, greatest(v_width, length(v_next::text)), '0');
end;
$$;
revoke all on function oblicua_private.allocate_invoice_number(uuid) from public, anon, authenticated;
revoke all on function oblicua_private.lock_invoice_numbers(uuid) from public, anon, authenticated;

-- Aparta un número para quien llama por 10 minutos. Con p_current (el número que
-- ya tiene apartado) solo renueva la reserva; si la perdió (venció y se entregó a
-- otra persona, o ya se usó), aparta uno nuevo. Devuelve {number, expires_at,
-- renewed} o null si la cuenta aún no tiene facturas de las que seguir la numeración.
create function public.reserve_invoice_number(p_current text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_org uuid := oblicua_private.current_organization_id();
  v_user uuid := auth.uid();
  v_expires timestamptz := now() + interval '10 minutes';
  v_number text;
begin
  if v_org is null or v_user is null then raise exception 'Sin sesión activa'; end if;
  perform oblicua_private.lock_invoice_numbers(v_org);

  if nullif(btrim(p_current), '') is not null then
    update public.invoice_number_reservations r set expires_at = v_expires
    where r.organization_id = v_org and r.reserved_by = v_user and lower(btrim(r.number)) = lower(btrim(p_current))
      and not exists (select 1 from public.invoices i where i.organization_id = v_org and i.deleted_at is null
        and lower(btrim(i.number)) = lower(btrim(r.number)))
    returning r.number into v_number;
    if v_number is not null then
      return jsonb_build_object('number', v_number, 'expires_at', v_expires, 'renewed', true);
    end if;
  end if;

  v_number := oblicua_private.allocate_invoice_number(v_org);
  if v_number is null then return null; end if;
  insert into public.invoice_number_reservations(organization_id, number, reserved_by, expires_at)
  values (v_org, v_number, v_user, v_expires)
  on conflict (organization_id, number) do update
    set reserved_by = excluded.reserved_by, expires_at = excluded.expires_at, created_at = now();
  return jsonb_build_object('number', v_number, 'expires_at', v_expires, 'renewed', false);
end;
$$;
revoke all on function public.reserve_invoice_number(text) from public, anon;
grant execute on function public.reserve_invoice_number(text) to authenticated;

-- Suelta la reserva de quien llama (salió sin guardar o usó otro número): el
-- número queda libre para la siguiente persona.
create function public.release_invoice_number(p_number text)
returns void language sql volatile security definer set search_path = '' as $$
  update public.invoice_number_reservations
  set expires_at = now()
  where organization_id = oblicua_private.current_organization_id() and reserved_by = auth.uid()
    and lower(btrim(number)) = lower(btrim(p_number)) and expires_at > now()
$$;
revoke all on function public.release_invoice_number(text) from public, anon;
grant execute on function public.release_invoice_number(text) to authenticated;

-- Ninguna factura (editor, conversión de cotización, API o importación) toma un
-- número que otra persona tiene apartado. Al usarse, la reserva se borra.
create function oblicua_private.invoices_reserved_number()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_holder uuid;
begin
  if new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and lower(btrim(new.number)) = lower(btrim(old.number)) then return new; end if;
  perform oblicua_private.lock_invoice_numbers(new.organization_id);
  select reserved_by into v_holder
  from public.invoice_number_reservations
  where organization_id = new.organization_id and lower(btrim(number)) = lower(btrim(new.number)) and expires_at > now();
  if v_holder is not null and v_holder is distinct from auth.uid() then
    raise exception 'El número % está reservado: otra persona está creando una factura con él.', btrim(new.number)
      using hint = 'invoice_number_reserved';
  end if;
  delete from public.invoice_number_reservations
  where organization_id = new.organization_id and lower(btrim(number)) = lower(btrim(new.number));
  return new;
end;
$$;
create trigger invoices_reserved_number before insert or update of number, deleted_at on public.invoices
  for each row execute function oblicua_private.invoices_reserved_number();

-- Las sugerencias existentes usan el mismo asignador: también saltan los números
-- apartados y ven todas las facturas de la cuenta.
create or replace function oblicua_private.next_invoice_number_for(p_organization_id uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
begin
  perform oblicua_private.lock_invoice_numbers(p_organization_id);
  return oblicua_private.allocate_invoice_number(p_organization_id);
end;
$$;

-- Usada por convert_quote_to_invoice cuando no llega número. Con el candado hasta
-- el final de la transacción, nadie más toma el número antes de que se guarde.
create or replace function public.next_invoice_number()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_org uuid := oblicua_private.current_organization_id();
begin
  if v_org is null then return null; end if;
  perform oblicua_private.lock_invoice_numbers(v_org);
  return oblicua_private.allocate_invoice_number(v_org);
end;
$$;

commit;
