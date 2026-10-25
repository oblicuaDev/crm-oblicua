begin;

-- Asociación entre dos contactos (simétrica): se guarda una sola fila por par,
-- con el menor id primero, para que A↔B y B↔A no se dupliquen.
create table public.contact_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  contact_a_id uuid not null,
  contact_b_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, contact_a_id) references public.contacts(organization_id, id),
  foreign key (organization_id, contact_b_id) references public.contacts(organization_id, id),
  check (contact_a_id < contact_b_id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index contact_contacts_active_pair_idx on public.contact_contacts(contact_a_id, contact_b_id)
  where deleted_at is null;

alter table public.contact_contacts enable row level security;
revoke all on public.contact_contacts from anon, authenticated;
grant select, insert on public.contact_contacts to authenticated;
grant update (deleted_at, deleted_by) on public.contact_contacts to authenticated;
create policy contact_contacts_read on public.contact_contacts for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy contact_contacts_insert on public.contact_contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy contact_contacts_update on public.contact_contacts for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
