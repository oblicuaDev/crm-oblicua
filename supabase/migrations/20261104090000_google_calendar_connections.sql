begin;

-- ─── Conexión de cada usuario con Google Calendar ─────────────────────────────
-- Los tokens se cifran en la Edge Function (AES-256-GCM con GOOGLE_TOKEN_ENCRYPTION_KEY,
-- un secreto de las funciones): la base solo guarda texto cifrado y una copia de la
-- base no basta para usarlos. El cliente no tiene ningún permiso sobre esta tabla;
-- solo las funciones (rol service_role) la leen y escriben. El navegador consulta el
-- estado con public.google_calendar_status(), que nunca devuelve tokens.
create table public.google_calendar_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null,
  -- Nombre del calendario principal (normalmente el correo de la cuenta de Google).
  google_account text check (google_account is null or char_length(google_account) <= 320),
  scopes text[] not null check (cardinality(scopes) between 1 and 20),
  -- Formato «v<versión de clave>.<iv base64url>.<texto cifrado base64url>».
  access_token_encrypted text check (access_token_encrypted ~ '^v[0-9]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  refresh_token_encrypted text check (refresh_token_encrypted ~ '^v[0-9]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  access_token_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  -- Activa: con tokens. Al desconectar se borran los tokens y la fila queda como historial.
  check ((deleted_at is null) = (refresh_token_encrypted is not null and access_token_encrypted is not null))
);
create unique index google_calendar_connections_active_user_idx on public.google_calendar_connections(user_id) where deleted_at is null;
create trigger google_calendar_connections_updated_at before update on public.google_calendar_connections
  for each row execute function oblicua_private.touch_updated_at();

-- ─── Estados del flujo OAuth (un solo uso, 10 minutos) ────────────────────────
-- Se guarda el hash del parámetro `state` (no el valor) y el verificador PKCE
-- cifrado; el callback marca el estado como usado de forma atómica.
create table public.google_oauth_states (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null,
  state_hash text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  code_verifier_encrypted text not null check (code_verifier_encrypted ~ '^v[0-9]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  -- Origen de la aplicación al que vuelve el navegador (validado contra APP_ORIGINS).
  return_origin text not null check (return_origin ~ '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id)
);
create index google_oauth_states_user_idx on public.google_oauth_states(user_id, created_at desc);

-- Máximo 10 intentos de conexión por usuario por hora.
create function oblicua_private.limit_google_oauth_states()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.google_oauth_states
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Demasiados intentos de conexión con Google' using errcode = 'P0429';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.limit_google_oauth_states() from public, anon, authenticated;
create trigger google_oauth_states_rate_limit before insert on public.google_oauth_states
  for each row execute function oblicua_private.limit_google_oauth_states();

-- ─── Permisos: nada para el cliente ───────────────────────────────────────────
alter table public.google_calendar_connections enable row level security;
alter table public.google_oauth_states enable row level security;
revoke all on public.google_calendar_connections, public.google_oauth_states from public, anon, authenticated, service_role;
-- Solo lo que usan las funciones: sin DELETE (desconectar borra los tokens, no la fila).
grant select, insert, update on public.google_calendar_connections, public.google_oauth_states to service_role;
-- Sin políticas: con RLS activa y sin permisos, anon y authenticated no leen ni escriben.

-- Estado de la conexión del usuario en sesión, sin tokens.
create function public.google_calendar_status()
returns table (connected boolean, google_account text, scopes text[], connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id is not null, c.google_account, coalesce(c.scopes, '{}'), c.created_at
  from (select 1) as one
  left join public.google_calendar_connections c
    on c.user_id = (select auth.uid()) and c.deleted_at is null
    and c.organization_id = oblicua_private.current_organization_id()
$$;
revoke all on function public.google_calendar_status() from public, anon, authenticated;
grant execute on function public.google_calendar_status() to authenticated;

commit;
