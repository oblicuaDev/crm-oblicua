begin;

-- ─── Tipos de tarea (configuración propia de cada cuenta) ─────────────────────
-- Cada cuenta recibe los tipos base (system_key: call, email, meeting) y su
-- superadministrador agrega los personalizados como filas, sin columnas nuevas.
create table public.task_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  -- Solo los tipos base lo tienen; no se renombran ni se archivan.
  system_key text check (system_key in ('call', 'email', 'meeting')),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  check (system_key is null or deleted_at is null)
);
create unique index task_types_active_name_idx on public.task_types(organization_id, lower(name)) where deleted_at is null;
create unique index task_types_system_key_idx on public.task_types(organization_id, system_key) where system_key is not null;
create trigger task_types_updated_at before update on public.task_types
  for each row execute function oblicua_private.touch_updated_at();

create function oblicua_private.seed_task_types()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.task_types(organization_id, name, system_key, position, created_by)
  values (new.id, 'Llamada', 'call', 0, new.created_by),
    (new.id, 'Correo', 'email', 1, new.created_by),
    (new.id, 'Reunión', 'meeting', 2, new.created_by);
  return null;
end;
$$;
revoke all on function oblicua_private.seed_task_types() from public, anon, authenticated;
create trigger organizations_seed_task_types after insert on public.organizations
  for each row execute function oblicua_private.seed_task_types();

-- Cuentas existentes.
insert into public.task_types(organization_id, name, system_key, position, created_by)
select o.id, t.name, t.system_key, t.position, o.created_by
from public.organizations o,
  (values ('Llamada', 'call', 0), ('Correo', 'email', 1), ('Reunión', 'meeting', 2)) as t(name, system_key, position);

-- Los tipos base no se renombran; ningún tipo con tareas activas se archiva.
create function oblicua_private.protect_task_type()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.system_key is not null and new.name is distinct from old.name then
    raise exception 'Los tipos de tarea base no se renombran';
  end if;
  if new.deleted_at is not null and old.deleted_at is null and exists (
    select 1 from public.tasks where task_type_id = new.id and deleted_at is null
  ) then
    raise exception 'El tipo de tarea tiene tareas activas';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.protect_task_type() from public, anon, authenticated;

-- ─── Tareas ───────────────────────────────────────────────────────────────────
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 4000),
  task_type_id uuid not null,
  -- todo: «Por hacer»; done: «Terminada». Estados fijos para todas las cuentas.
  status text not null default 'todo' check (status in ('todo', 'done')),
  -- Lo calcula la base (sync_task_progress); el cliente no lo escribe.
  progress numeric(5,2) not null default 0 check (progress between 0 and 100),
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  unique (organization_id, id),
  foreign key (organization_id, task_type_id) references public.task_types(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  check ((status = 'done') = (completed_at is not null))
);
create index tasks_active_organization_idx on public.tasks(organization_id, created_at desc) where deleted_at is null;
create index tasks_due_idx on public.tasks(organization_id, status, due_at) where deleted_at is null;
create index tasks_type_idx on public.tasks(task_type_id) where deleted_at is null;
create trigger tasks_updated_at before update on public.tasks
  for each row execute function oblicua_private.touch_updated_at();

create trigger task_types_protect before update of name, deleted_at on public.task_types
  for each row execute function oblicua_private.protect_task_type();

-- Tipos archivados no reciben tareas.
create function oblicua_private.validate_task_type()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.task_type_id is not distinct from old.task_type_id then return new; end if;
  if not exists (
    select 1 from public.task_types where id = new.task_type_id and deleted_at is null
  ) then
    raise exception 'El tipo de tarea no está activo';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_task_type() from public, anon, authenticated;
create trigger tasks_validate_type before insert or update of task_type_id on public.tasks
  for each row execute function oblicua_private.validate_task_type();

-- ─── Responsables (N:M) ───────────────────────────────────────────────────────
create table public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  user_id uuid not null,
  -- Lo cambia solo el propio responsable; completed_at lo pone la base.
  is_completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null)),
  check (is_completed = (completed_at is not null))
);
create unique index task_assignees_active_pair_idx on public.task_assignees(task_id, user_id) where deleted_at is null;
create index task_assignees_user_idx on public.task_assignees(organization_id, user_id) where deleted_at is null;
create trigger task_assignees_updated_at before update on public.task_assignees
  for each row execute function oblicua_private.touch_updated_at();

create function oblicua_private.validate_task_assignee()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.tasks where id = new.task_id and deleted_at is null) then
    raise exception 'La tarea no existe o está archivada';
  end if;
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.profiles p
      where p.id = new.user_id and p.organization_id = new.organization_id and p.deleted_at is null
    ) then
      raise exception 'El responsable debe ser un usuario activo de la empresa';
    end if;
    if new.is_completed and new.user_id is distinct from (select auth.uid()) then
      raise exception 'Solo el responsable marca su parte como completada';
    end if;
  elsif new.is_completed is distinct from old.is_completed
      and new.user_id is distinct from (select auth.uid()) then
    raise exception 'Solo el responsable marca su parte como completada';
  end if;
  new.completed_at = case
    when not new.is_completed then null
    when tg_op = 'UPDATE' and old.is_completed then old.completed_at
    else now()
  end;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_task_assignee() from public, anon, authenticated;
create trigger task_assignees_validate before insert or update on public.task_assignees
  for each row execute function oblicua_private.validate_task_assignee();

-- ─── Progreso ─────────────────────────────────────────────────────────────────
-- El 100 % se reparte por igual entre los responsables activos y solo sube
-- cuando uno marca su parte. Con responsables, la tarea queda «Terminada»
-- exactamente cuando todos completan (el estado no se cambia a mano); sin
-- responsables, el estado es manual y el progreso es 0 o 100.
create function oblicua_private.sync_task_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  total integer;
  completed integer;
  derived text;
begin
  select count(*), count(*) filter (where is_completed) into total, completed
  from public.task_assignees where task_id = new.id and deleted_at is null;
  if total > 0 then
    derived := case when completed = total then 'done' else 'todo' end;
    if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status <> derived then
      raise exception 'La tarea se termina cuando todos sus responsables completan su parte';
    end if;
    new.status := derived;
    new.progress := round(completed * 100.0 / total, 2);
  else
    new.progress := case when new.status = 'done' then 100 else 0 end;
  end if;
  new.completed_at := case
    when new.status <> 'done' then null
    when tg_op = 'UPDATE' and old.status = 'done' then old.completed_at
    else now()
  end;
  return new;
end;
$$;
revoke all on function oblicua_private.sync_task_progress() from public, anon, authenticated;
create trigger tasks_sync_progress before insert or update on public.tasks
  for each row execute function oblicua_private.sync_task_progress();

-- Cada cambio de responsables recalcula la tarea (tasks_sync_progress hace el cálculo).
create function oblicua_private.refresh_task_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks set progress = progress
  where id = case when tg_op = 'DELETE' then old.task_id else new.task_id end;
  return null;
end;
$$;
revoke all on function oblicua_private.refresh_task_progress() from public, anon, authenticated;
create trigger task_assignees_refresh_progress
  after insert or update of is_completed, deleted_at or delete on public.task_assignees
  for each row execute function oblicua_private.refresh_task_progress();

-- ─── Asociaciones de la tarea (N:M, una fila por par) ─────────────────────────
create table public.task_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  contact_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index task_contacts_active_pair_idx on public.task_contacts(task_id, contact_id) where deleted_at is null;
create index task_contacts_contact_idx on public.task_contacts(organization_id, contact_id) where deleted_at is null;

create table public.task_companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  company_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index task_companies_active_pair_idx on public.task_companies(task_id, company_id) where deleted_at is null;
create index task_companies_company_idx on public.task_companies(organization_id, company_id) where deleted_at is null;

create table public.task_deals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  deal_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, task_id) references public.tasks(organization_id, id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index task_deals_active_pair_idx on public.task_deals(task_id, deal_id) where deleted_at is null;
create index task_deals_deal_idx on public.task_deals(organization_id, deal_id) where deleted_at is null;

-- Solo se asocian tareas y registros activos (la FK compuesta ya impide cruzar cuentas).
create function oblicua_private.validate_task_link()
returns trigger language plpgsql set search_path = '' as $$
declare
  record_active boolean;
begin
  if not exists (select 1 from public.tasks where id = new.task_id and deleted_at is null) then
    raise exception 'La tarea no existe o está archivada';
  end if;
  if tg_table_name = 'task_contacts' then
    record_active := exists (select 1 from public.contacts where id = new.contact_id and deleted_at is null);
  elsif tg_table_name = 'task_companies' then
    record_active := exists (select 1 from public.companies where id = new.company_id and deleted_at is null);
  else
    record_active := exists (select 1 from public.deals where id = new.deal_id and deleted_at is null);
  end if;
  if not record_active then raise exception 'El registro no existe o está archivado'; end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_task_link() from public, anon, authenticated;
create trigger task_contacts_validate before insert on public.task_contacts
  for each row execute function oblicua_private.validate_task_link();
create trigger task_companies_validate before insert on public.task_companies
  for each row execute function oblicua_private.validate_task_link();
create trigger task_deals_validate before insert on public.task_deals
  for each row execute function oblicua_private.validate_task_link();

-- ─── Permisos y RLS ───────────────────────────────────────────────────────────
alter table public.task_types enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_contacts enable row level security;
alter table public.task_companies enable row level security;
alter table public.task_deals enable row level security;
revoke all on public.task_types, public.tasks, public.task_assignees,
  public.task_contacts, public.task_companies, public.task_deals from anon, authenticated;

grant select, insert on public.task_types, public.tasks, public.task_assignees,
  public.task_contacts, public.task_companies, public.task_deals to authenticated;
grant update (name, position, deleted_at, deleted_by) on public.task_types to authenticated;
grant update (title, description, task_type_id, status, due_at, deleted_at, deleted_by) on public.tasks to authenticated;
grant update (is_completed, deleted_at, deleted_by) on public.task_assignees to authenticated;
grant update (deleted_at, deleted_by) on public.task_contacts, public.task_companies, public.task_deals to authenticated;

-- Tipos: todos los ven; solo el superadministrador crea y archiva los personalizados.
create policy task_types_read on public.task_types for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or oblicua_private.is_superadmin()));
create policy task_types_insert on public.task_types for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and system_key is null and oblicua_private.is_superadmin());
create policy task_types_update on public.task_types for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and oblicua_private.is_superadmin())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Tareas: cualquier miembro activo crea, edita y archiva.
create policy tasks_read on public.tasks for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy tasks_update on public.tasks for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Responsables: cualquier miembro asigna y quita; la completitud la valida el trigger.
create policy task_assignees_read on public.task_assignees for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_assignees_insert on public.task_assignees for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy task_assignees_update on public.task_assignees for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

create policy task_contacts_read on public.task_contacts for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_contacts_insert on public.task_contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy task_contacts_update on public.task_contacts for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_companies_read on public.task_companies for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_companies_insert on public.task_companies for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy task_companies_update on public.task_companies for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_deals_read on public.task_deals for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));
create policy task_deals_insert on public.task_deals for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy task_deals_update on public.task_deals for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
