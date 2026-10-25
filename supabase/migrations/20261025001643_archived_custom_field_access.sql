begin;

drop policy custom_fields_read on public.custom_fields;
create policy custom_fields_read on public.custom_fields for select to authenticated
  using (organization_id = (
    select p.organization_id from public.profiles p
    join public.organizations o on o.id = p.organization_id
    where p.id = (select auth.uid()) and p.deleted_at is null and o.deleted_at is null
  ) and (deleted_at is null or exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
      and p.organization_id = custom_fields.organization_id
      and p.role = 'superadmin' and p.deleted_at is null
  )));

commit;
