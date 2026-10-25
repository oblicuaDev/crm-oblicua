begin;

-- Fecha de la actividad más reciente asociada al registro. La mantiene la base;
-- el cliente no puede escribirla (no tiene permiso de UPDATE sobre la columna).
alter table public.contacts add column last_activity_at timestamptz;
alter table public.companies add column last_activity_at timestamptz;

-- Recalcula a partir de las actividades activas: cubre crear y archivar.
-- SECURITY DEFINER porque el usuario no tiene permiso sobre esta columna.
create function oblicua_private.refresh_last_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_data public.activities%rowtype := coalesce(new, old);
begin
  if row_data.contact_id is not null then
    update public.contacts set last_activity_at = (
      select max(created_at) from public.activities
      where contact_id = row_data.contact_id and deleted_at is null
    ) where id = row_data.contact_id;
  end if;
  if row_data.company_id is not null then
    update public.companies set last_activity_at = (
      select max(created_at) from public.activities
      where company_id = row_data.company_id and deleted_at is null
    ) where id = row_data.company_id;
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.refresh_last_activity() from public, anon, authenticated;
create trigger activities_refresh_last_activity
  after insert or update of deleted_at on public.activities
  for each row execute function oblicua_private.refresh_last_activity();

-- Registros existentes.
update public.contacts c set last_activity_at = a.latest
from (select contact_id, max(created_at) as latest from public.activities
      where deleted_at is null and contact_id is not null group by contact_id) a
where a.contact_id = c.id;
update public.companies c set last_activity_at = a.latest
from (select company_id, max(created_at) as latest from public.activities
      where deleted_at is null and company_id is not null group by company_id) a
where a.company_id = c.id;

commit;
