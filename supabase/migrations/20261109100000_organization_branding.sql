begin;

-- Campos de información y marca de la organización
alter table public.organizations
  add column if not exists brand_color    text
    check (brand_color is null or brand_color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists address        text
    check (address        is null or length(btrim(address))        between 1 and 300),
  add column if not exists phone          text
    check (phone          is null or length(btrim(phone))          between 1 and 30),
  add column if not exists contact_email  text
    check (contact_email  is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists website        text
    check (website        is null or length(btrim(website))        between 1 and 200);

-- Permitir que superadmin y admin actualicen los campos de marca e información
grant update (brand_color, address, phone, contact_email, website) on public.organizations to authenticated;

-- Ampliar política de actualización para incluir admin (antes solo superadmin)
drop policy if exists organizations_update_logo on public.organizations;
create policy organizations_update_logo on public.organizations for update to authenticated
  using (exists (
    select 1 from public.profiles p
    where  p.id              = auth.uid()
      and  p.organization_id = organizations.id
      and  p.role            in ('superadmin', 'admin')
      and  p.deleted_at      is null
  ));

commit;
