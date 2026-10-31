begin;

-- Filtros adicionales que cada usuario agrega a cada vista de lista (pestaña).
-- Propietario y fecha de creación son fijos y no se guardan aquí.
create table public.user_view_filters (
  user_id uuid not null,
  organization_id uuid not null references public.organizations(id),
  -- <objeto>:<pestaña>, p. ej. contact:mine.
  view_key text not null check (view_key ~ '^(contact|company|deal):(all|mine)$'),
  -- Campos de custom_fields en el orden en que se agregaron. Sin FK: los
  -- archivados simplemente dejan de ofrecerse en la interfaz.
  field_ids uuid[] not null default '{}' check (cardinality(field_ids) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, view_key),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id)
);
create trigger user_view_filters_updated_at before update on public.user_view_filters
  for each row execute function oblicua_private.touch_updated_at();

alter table public.user_view_filters enable row level security;
revoke all on public.user_view_filters from anon, authenticated;
grant select, insert, update on public.user_view_filters to authenticated;

-- Cada usuario solo ve y cambia su propia configuración.
create policy user_view_filters_read on public.user_view_filters for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy user_view_filters_insert on public.user_view_filters for insert to authenticated
  with check (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy user_view_filters_update on public.user_view_filters for update to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id())
  with check (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

commit;
