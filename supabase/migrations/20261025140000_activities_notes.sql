begin;

-- Actividades de la cronología. Arranca con notas; el tipo deja lugar a
-- llamadas, reuniones, correos y WhatsApp sin cambiar la tabla.
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  activity_type text not null check (activity_type in ('note', 'call', 'meeting', 'email', 'whatsapp')),
  -- Registro asociado («Para»). Hoy solo contactos; empresas y negocios
  -- tendrán su propia columna cuando existan sus tablas.
  contact_id uuid not null,
  -- HTML de texto enriquecido, ya saneado en el cliente con lista blanca.
  body_html text not null check (length(btrim(body_html)) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index activities_contact_idx on public.activities(organization_id, contact_id, created_at desc)
  where deleted_at is null;
create trigger activities_updated_at before update on public.activities
  for each row execute function oblicua_private.touch_updated_at();

alter table public.activities enable row level security;
revoke all on public.activities from anon, authenticated;
grant select, insert on public.activities to authenticated;
grant update (body_html, deleted_at, deleted_by) on public.activities to authenticated;

create policy activities_read on public.activities for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy activities_insert on public.activities for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
-- Solo el autor edita o archiva su propia actividad.
create policy activities_update on public.activities for update to authenticated
  using (deleted_at is null and created_by = (select auth.uid())
    and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
