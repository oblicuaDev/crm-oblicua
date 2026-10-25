begin;

-- Miembros activos de la empresa del usuario, con su correo de auth.users,
-- para selectores de propietario y responsables. Solo expone la propia empresa.
create function public.organization_members()
returns table (id uuid, first_name text, last_name text, job_title text, role text, email text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, p.job_title, p.role, u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.deleted_at is null
    and p.organization_id = oblicua_private.current_organization_id()
  order by p.first_name, p.last_name
$$;
revoke all on function public.organization_members() from public, anon;
grant execute on function public.organization_members() to authenticated;

commit;
