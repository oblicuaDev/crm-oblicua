begin;

-- Empresa activa del usuario autenticado. SECURITY DEFINER evita la recursión
-- de RLS al usarla dentro de políticas de public.profiles.
create function oblicua_private.current_organization_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.organization_id from public.profiles p
  join public.organizations o on o.id = p.organization_id
  where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
$$;
revoke all on function oblicua_private.current_organization_id() from public, anon, authenticated;
grant usage on schema oblicua_private to authenticated;
grant execute on function oblicua_private.current_organization_id() to authenticated;

-- Los miembros de una empresa se ven entre sí para poder asignar propietarios.
create policy profiles_read_organization on public.profiles for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());

-- Permite FK compuesta: el propietario debe pertenecer a la misma empresa del contacto.
alter table public.profiles add constraint profiles_organization_id_id_key unique (organization_id, id);

alter table public.contacts add column owner_id uuid;
update public.contacts set owner_id = created_by;
alter table public.contacts
  alter column owner_id set not null,
  alter column owner_id set default auth.uid(),
  add constraint contacts_owner_fk foreign key (organization_id, owner_id)
    references public.profiles(organization_id, id);
create index contacts_owner_idx on public.contacts(organization_id, owner_id) where deleted_at is null;

-- Un perfil archivado no puede recibir contactos nuevos.
create function oblicua_private.validate_contact_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id then return new; end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = new.owner_id and p.organization_id = new.organization_id and p.deleted_at is null
  ) then
    raise exception 'El propietario debe ser un usuario activo de la empresa';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_contact_owner() from public, anon, authenticated;
create trigger contacts_validate_owner before insert or update of owner_id on public.contacts
  for each row execute function oblicua_private.validate_contact_owner();

grant update (owner_id) on public.contacts to authenticated;

-- Al crear desde la interfaz, el propietario es siempre quien crea el contacto.
drop policy contacts_insert on public.contacts;
create policy contacts_insert on public.contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid())
    and organization_id = oblicua_private.current_organization_id());

commit;
