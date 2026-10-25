begin;

-- Asociación muchos-a-muchos entre contactos y empresas comerciales.
create table public.contact_companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  contact_id uuid not null,
  company_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index contact_companies_active_pair_idx on public.contact_companies(contact_id, company_id)
  where deleted_at is null;
create index contact_companies_company_idx on public.contact_companies(organization_id, company_id)
  where deleted_at is null;
create trigger contact_companies_updated_at before update on public.contact_companies
  for each row execute function oblicua_private.touch_updated_at();

alter table public.contact_companies enable row level security;
revoke all on public.contact_companies from anon, authenticated;
grant select, insert on public.contact_companies to authenticated;
grant update (deleted_at, deleted_by) on public.contact_companies to authenticated;
create policy contact_companies_read on public.contact_companies for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy contact_companies_insert on public.contact_companies for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy contact_companies_update on public.contact_companies for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
-- Permite archivar: la fila nueva debe seguir siendo legible para quien la archiva.
create policy contact_companies_read_own_archived on public.contact_companies for select to authenticated
  using (deleted_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

-- Dominio de empresa a partir de un correo, o null si es gratuito o inválido.
create function oblicua_private.company_domain_from_email(email text)
returns text language sql immutable set search_path = '' as $$
  select case
    when d ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
      and length(d) <= 253
      and d !~ '(^|\.)(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail)\.[a-z.]+$'
    then d end
  from (select lower(btrim(split_part(email, '@', 2))) as d) as parts
$$;
revoke all on function oblicua_private.company_domain_from_email(text) from public, anon, authenticated;

-- Al crear un contacto con correo corporativo: busca la empresa por dominio,
-- la crea si no existe («oblicua.co» → «Oblicua.co») y asocia ambos registros.
-- Corre con los permisos de quien crea el contacto, así que respeta la RLS.
create function oblicua_private.associate_contact_company()
returns trigger language plpgsql set search_path = '' as $$
declare
  company_domain text := oblicua_private.company_domain_from_email(new.email);
  target_company uuid;
begin
  if company_domain is null then return new; end if;
  select id into target_company from public.companies
    where organization_id = new.organization_id and domain = company_domain and deleted_at is null;
  if target_company is null then
    insert into public.companies(organization_id, name, domain, owner_id, created_by)
    values (new.organization_id, upper(left(company_domain, 1)) || substr(company_domain, 2),
      company_domain, new.owner_id, new.created_by)
    on conflict (organization_id, domain) where deleted_at is null do nothing
    returning id into target_company;
    -- Otra transacción la creó al mismo tiempo: se reutiliza.
    if target_company is null then
      select id into target_company from public.companies
        where organization_id = new.organization_id and domain = company_domain and deleted_at is null;
    end if;
  end if;
  insert into public.contact_companies(organization_id, contact_id, company_id, created_by)
  values (new.organization_id, new.id, target_company, new.created_by)
  on conflict (contact_id, company_id) where deleted_at is null do nothing;
  return new;
end;
$$;
revoke all on function oblicua_private.associate_contact_company() from public, anon, authenticated;
grant execute on function oblicua_private.company_domain_from_email(text) to authenticated;
grant execute on function oblicua_private.associate_contact_company() to authenticated;
create trigger contacts_associate_company after insert on public.contacts
  for each row execute function oblicua_private.associate_contact_company();

-- Contactos existentes: misma regla, una sola vez.
insert into public.companies(organization_id, name, domain, owner_id, created_by)
select distinct on (c.organization_id, d.domain)
  c.organization_id, upper(left(d.domain, 1)) || substr(d.domain, 2), d.domain, c.owner_id, c.created_by
from public.contacts c
cross join lateral (select oblicua_private.company_domain_from_email(c.email) as domain) d
where c.deleted_at is null and d.domain is not null
order by c.organization_id, d.domain, c.created_at
on conflict (organization_id, domain) where deleted_at is null do nothing;

insert into public.contact_companies(organization_id, contact_id, company_id, created_by)
select c.organization_id, c.id, co.id, c.created_by
from public.contacts c
join public.companies co on co.organization_id = c.organization_id and co.deleted_at is null
  and co.domain = oblicua_private.company_domain_from_email(c.email)
where c.deleted_at is null
on conflict (contact_id, company_id) where deleted_at is null do nothing;

commit;
