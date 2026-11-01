-- Traspasa a otra persona de la misma empresa todo lo que está a nombre de un usuario:
-- propietario de contactos, empresas, negocios y facturas (también archivados),
-- responsable de tareas, llaves de la API y webhooks. Para cuando alguien deja la
-- cuenta o no debe figurar como responsable.
--
-- Uso (SQL Editor de Supabase o psql): cambiar los correos y move_authorship en las
-- primeras líneas del bloque, correr owner-references.sql antes, correr este archivo y
-- luego owner-references.sql otra vez. Es un solo bloque DO: se aplica completo o no
-- se aplica (el SQL Editor corre cada sentencia por separado, así que no se usan
-- tablas temporales ni begin/commit).
--
-- - Es una corrección de datos, no un cambio hecho en el CRM: se pausan los disparadores
--   de usuario (webhooks a Dapta, automatizaciones, avisos por correo, calendario,
--   auditoría y updated_at) para no disparar miles de eventos. Queda una entrada
--   manual en la auditoría con lo que se movió.
-- - Si la persona nueva ya es responsable de una tarea, la asignación anterior se
--   archiva en vez de duplicarse.
-- - Las llaves de la API siguen siendo las mismas (Dapta no cambia nada), pero actúan a
--   nombre de la persona nueva: lo que llegue sin owner_email queda a su nombre.
-- - move_authorship = true cambia también el autor de notas, actividades y tareas.
do $$
declare
  from_email text := lower('juliandelgadoacevedo@gmail.com');
  to_email text := lower('andreslatorrevisafacil@gmail.com');
  move_authorship boolean := true;

  from_id uuid;
  to_id uuid;
  org uuid;
  to_name text;
  moved jsonb := '{}';
  n bigint;
begin
  perform set_config('lock_timeout', '10s', true);

  select p.id, p.organization_id into from_id, org
  from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = from_email;
  select p.id, p.first_name || ' ' || p.last_name into to_id, to_name
  from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = to_email and p.organization_id = org and p.deleted_at is null;
  if from_id is null or to_id is null then
    raise exception 'Los dos correos deben ser usuarios de la misma empresa y el destino debe estar activo';
  end if;
  if from_id = to_id then raise exception 'Origen y destino son la misma persona'; end if;

  alter table public.contacts disable trigger user;
  alter table public.companies disable trigger user;
  alter table public.deals disable trigger user;
  alter table public.invoices disable trigger user;
  alter table public.task_assignees disable trigger user;
  alter table public.api_keys disable trigger user;
  alter table public.webhook_endpoints disable trigger user;
  alter table public.activities disable trigger user;
  alter table public.tasks disable trigger user;

  update public.contacts set owner_id = to_id where organization_id = org and owner_id = from_id;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('contactos', n);
  update public.companies set owner_id = to_id where organization_id = org and owner_id = from_id;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('empresas', n);
  update public.deals set owner_id = to_id where organization_id = org and owner_id = from_id;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('negocios', n);
  update public.invoices set owner_id = to_id where organization_id = org and owner_id = from_id;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('facturas', n);

  -- Tareas donde ya está la persona nueva: se archiva la asignación anterior.
  update public.task_assignees x set deleted_at = now(), deleted_by = to_id
  where x.organization_id = org and x.user_id = from_id and x.deleted_at is null
    and exists (select 1 from public.task_assignees y
                where y.task_id = x.task_id and y.user_id = to_id and y.deleted_at is null);
  update public.task_assignees set user_id = to_id
  where organization_id = org and user_id = from_id and deleted_at is null;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('tareas', n);

  update public.api_keys set created_by = to_id where organization_id = org and created_by = from_id and deleted_at is null;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('llaves_api', n);
  update public.webhook_endpoints set created_by = to_id where organization_id = org and created_by = from_id and deleted_at is null;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('webhooks', n);

  if move_authorship then
    update public.activities set created_by = to_id where organization_id = org and created_by = from_id;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('autor_actividades', n);
    update public.tasks set created_by = to_id where organization_id = org and created_by = from_id;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('autor_tareas', n);
  end if;

  alter table public.contacts enable trigger user;
  alter table public.companies enable trigger user;
  alter table public.deals enable trigger user;
  alter table public.invoices enable trigger user;
  alter table public.task_assignees enable trigger user;
  alter table public.api_keys enable trigger user;
  alter table public.webhook_endpoints enable trigger user;
  alter table public.activities enable trigger user;
  alter table public.tasks enable trigger user;

  -- Rastro en la auditoría (los disparadores estuvieron pausados), con lo que se movió.
  insert into public.audit_logs(org_id, user_id, user_name, action, entity_type, entity_id, entity_name, details)
  values (org, to_id, 'Mantenimiento', 'owner_transferred', 'user', from_id::text, to_name,
          jsonb_build_object('from_email', from_email, 'to_email', to_email, 'move_authorship', move_authorship, 'movidos', moved));
  raise notice 'Traspasado: %', moved;
end $$;
