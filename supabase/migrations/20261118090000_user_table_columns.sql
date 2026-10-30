begin;

-- Columnas adicionales que cada usuario agrega a la tabla de cada tipo de
-- registro. Las columnas por defecto del objeto son fijas y no se guardan aquí.
create table public.user_table_columns (
  user_id uuid not null,
  organization_id uuid not null references public.organizations(id),
  object_type text not null check (object_type in ('contact', 'company', 'deal')),
  -- Campos de custom_fields en el orden en que se agregaron. Sin FK: los
  -- archivados simplemente dejan de mostrarse.
  field_ids uuid[] not null default '{}' check (cardinality(field_ids) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, object_type),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id)
);
create trigger user_table_columns_updated_at before update on public.user_table_columns
  for each row execute function oblicua_private.touch_updated_at();

alter table public.user_table_columns enable row level security;
revoke all on public.user_table_columns from anon, authenticated;
grant select, insert, update on public.user_table_columns to authenticated;

-- Cada usuario solo ve y cambia su propia configuración.
create policy user_table_columns_read on public.user_table_columns for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy user_table_columns_insert on public.user_table_columns for insert to authenticated
  with check (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy user_table_columns_update on public.user_table_columns for update to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id())
  with check (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

commit;
