begin;

-- Hace cumplir en la base los permisos de Configuración → Permisos, que hasta
-- ahora solo ocultaban pantallas: ver, crear, editar y eliminar contactos,
-- empresas y negocios, con alcance none / own (propietario) / all.
--
-- * Permiso efectivo: fila de user_permissions si existe; si no, la del rol en
--   role_permissions. superadmin y admin siempre tienen todo (igual que
--   PermissionGate). Sin fila, nada: toda cuenta recibe sus filas al crearse.
-- * Las funciones definer, service_role, la API y las automatizaciones no pasan
--   por RLS: no cambian.
-- * Facturas, tareas e informes conservan su visibilidad propia.
-- * Quien solo ve lo suyo no puede ceder un registro: Postgres valida la fila
--   nueva contra las políticas de lectura.

create function oblicua_private.record_permission(p_object text, p_action text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  member public.profiles%rowtype;
  grants jsonb;
begin
  select * into member from public.profiles p where p.id = auth.uid() and p.deleted_at is null;
  if not found then return 'none'; end if;
  if member.role in ('superadmin', 'admin') then return 'all'; end if;
  select to_jsonb(u) into grants from public.user_permissions u
    where u.user_id = member.id and u.organization_id = member.organization_id;
  if grants is null then
    select to_jsonb(r) into grants from public.role_permissions r
      where r.organization_id = member.organization_id and r.role = member.role;
  end if;
  if grants is null then return 'none'; end if;
  if p_action = 'create' then
    return case when (grants->>(p_object || '_can_create'))::boolean then 'all' else 'none' end;
  end if;
  return coalesce(grants->>(p_object || '_' || p_action || '_scope'), 'none');
end;
$$;
revoke all on function oblicua_private.record_permission(text, text) from public, anon;
grant execute on function oblicua_private.record_permission(text, text) to authenticated;

-- Una actividad se ve si se ve alguno de sus registros. Corre como el usuario:
-- las políticas de cada tabla deciden.
create function oblicua_private.activity_is_visible(
  p_contact uuid, p_company uuid, p_deal uuid, p_participants uuid[], p_related_type text, p_related_id uuid
) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.contacts c where c.id = p_contact or c.id = any(p_participants)
      or (p_related_type = 'contact' and c.id = p_related_id))
    or exists (select 1 from public.companies c where c.id = p_company
      or (p_related_type = 'company' and c.id = p_related_id))
    or exists (select 1 from public.deals d where d.id = p_deal
      or (p_related_type = 'deal' and d.id = p_related_id))
$$;
revoke all on function oblicua_private.activity_is_visible(uuid, uuid, uuid, uuid[], text, uuid) from public, anon;
grant execute on function oblicua_private.activity_is_visible(uuid, uuid, uuid, uuid[], text, uuid) to authenticated;

-- Automatismos y validadores: dependen de la integridad de los datos, no de lo
-- que el usuario pueda ver. Sin esto, crear un contacto con correo corporativo
-- o una factura con empresa fallaría para quien no ve empresas. El aislamiento
-- entre cuentas lo siguen dando las FK compuestas.
alter function oblicua_private.associate_contact_company() security definer;
alter function oblicua_private.validate_invoice() security definer;
alter function oblicua_private.validate_task_link() security definer;
alter function oblicua_private.validate_participants() security definer;

-- contacts
drop policy contacts_read on public.contacts;
drop policy contacts_insert on public.contacts;
drop policy contacts_update on public.contacts;
create policy contacts_read on public.contacts for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and ((select oblicua_private.record_permission('contact', 'view')) = 'all' or ((select oblicua_private.record_permission('contact', 'view')) = 'own' and owner_id = (select auth.uid()))))
    or deleted_by = (select auth.uid())
  ));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and (select oblicua_private.record_permission('contact', 'create')) = 'all');
-- Editar y archivar se distinguen en la fila nueva. El propietario se evalúa
-- también en ella: al archivar no puede cambiar.
create policy contacts_update on public.contacts for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (((select oblicua_private.record_permission('contact', 'edit')) = 'all' or ((select oblicua_private.record_permission('contact', 'edit')) = 'own' and owner_id = (select auth.uid()))) or ((select oblicua_private.record_permission('contact', 'delete')) = 'all' or ((select oblicua_private.record_permission('contact', 'delete')) = 'own' and owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and (select oblicua_private.record_permission('contact', 'edit')) <> 'none')
    or (deleted_at is not null and deleted_by = (select auth.uid()) and ((select oblicua_private.record_permission('contact', 'delete')) = 'all' or ((select oblicua_private.record_permission('contact', 'delete')) = 'own' and owner_id = (select auth.uid()))))
  ));

-- companies
drop policy companies_read on public.companies;
drop policy companies_insert on public.companies;
drop policy companies_update on public.companies;
create policy companies_read on public.companies for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and ((select oblicua_private.record_permission('company', 'view')) = 'all' or ((select oblicua_private.record_permission('company', 'view')) = 'own' and owner_id = (select auth.uid()))))
    or deleted_by = (select auth.uid())
  ));
create policy companies_insert on public.companies for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and (select oblicua_private.record_permission('company', 'create')) = 'all');
-- Editar y archivar se distinguen en la fila nueva. El propietario se evalúa
-- también en ella: al archivar no puede cambiar.
create policy companies_update on public.companies for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (((select oblicua_private.record_permission('company', 'edit')) = 'all' or ((select oblicua_private.record_permission('company', 'edit')) = 'own' and owner_id = (select auth.uid()))) or ((select oblicua_private.record_permission('company', 'delete')) = 'all' or ((select oblicua_private.record_permission('company', 'delete')) = 'own' and owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and (select oblicua_private.record_permission('company', 'edit')) <> 'none')
    or (deleted_at is not null and deleted_by = (select auth.uid()) and ((select oblicua_private.record_permission('company', 'delete')) = 'all' or ((select oblicua_private.record_permission('company', 'delete')) = 'own' and owner_id = (select auth.uid()))))
  ));

-- deals
drop policy deals_read on public.deals;
drop policy deals_insert on public.deals;
drop policy deals_update on public.deals;
create policy deals_read on public.deals for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and ((select oblicua_private.record_permission('deal', 'view')) = 'all' or ((select oblicua_private.record_permission('deal', 'view')) = 'own' and owner_id = (select auth.uid()))))
    or deleted_by = (select auth.uid())
  ));
create policy deals_insert on public.deals for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and (select oblicua_private.record_permission('deal', 'create')) = 'all');
-- Editar y archivar se distinguen en la fila nueva. El propietario se evalúa
-- también en ella: al archivar no puede cambiar.
create policy deals_update on public.deals for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (((select oblicua_private.record_permission('deal', 'edit')) = 'all' or ((select oblicua_private.record_permission('deal', 'edit')) = 'own' and owner_id = (select auth.uid()))) or ((select oblicua_private.record_permission('deal', 'delete')) = 'all' or ((select oblicua_private.record_permission('deal', 'delete')) = 'own' and owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (
    (deleted_at is null and (select oblicua_private.record_permission('deal', 'edit')) <> 'none')
    or (deleted_at is not null and deleted_by = (select auth.uid()) and ((select oblicua_private.record_permission('deal', 'delete')) = 'all' or ((select oblicua_private.record_permission('deal', 'delete')) = 'own' and owner_id = (select auth.uid()))))
  ));

-- contact_custom_values: siguen a su registro
drop policy contact_values_read on public.contact_custom_values;
drop policy contact_values_insert on public.contact_custom_values;
drop policy contact_values_update on public.contact_custom_values;
create policy contact_values_read on public.contact_custom_values for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.contacts r where r.id = contact_custom_values.contact_id));
create policy contact_values_insert on public.contact_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.contacts r where r.id = contact_custom_values.contact_id and r.deleted_at is null and ((select oblicua_private.record_permission('contact', 'edit')) = 'all' or ((select oblicua_private.record_permission('contact', 'edit')) = 'own' and r.owner_id = (select auth.uid())))));
create policy contact_values_update on public.contact_custom_values for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.contacts r where r.id = contact_custom_values.contact_id and r.deleted_at is null and ((select oblicua_private.record_permission('contact', 'edit')) = 'all' or ((select oblicua_private.record_permission('contact', 'edit')) = 'own' and r.owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- company_custom_values: siguen a su registro
drop policy company_custom_values_read on public.company_custom_values;
drop policy company_custom_values_insert on public.company_custom_values;
drop policy company_custom_values_update on public.company_custom_values;
create policy company_custom_values_read on public.company_custom_values for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.companies r where r.id = company_custom_values.company_id));
create policy company_custom_values_insert on public.company_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.companies r where r.id = company_custom_values.company_id and r.deleted_at is null and ((select oblicua_private.record_permission('company', 'edit')) = 'all' or ((select oblicua_private.record_permission('company', 'edit')) = 'own' and r.owner_id = (select auth.uid())))));
create policy company_custom_values_update on public.company_custom_values for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.companies r where r.id = company_custom_values.company_id and r.deleted_at is null and ((select oblicua_private.record_permission('company', 'edit')) = 'all' or ((select oblicua_private.record_permission('company', 'edit')) = 'own' and r.owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- deal_custom_values: siguen a su registro
drop policy deal_custom_values_read on public.deal_custom_values;
drop policy deal_custom_values_insert on public.deal_custom_values;
drop policy deal_custom_values_update on public.deal_custom_values;
create policy deal_custom_values_read on public.deal_custom_values for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.deals r where r.id = deal_custom_values.deal_id));
create policy deal_custom_values_insert on public.deal_custom_values for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.deals r where r.id = deal_custom_values.deal_id and r.deleted_at is null and ((select oblicua_private.record_permission('deal', 'edit')) = 'all' or ((select oblicua_private.record_permission('deal', 'edit')) = 'own' and r.owner_id = (select auth.uid())))));
create policy deal_custom_values_update on public.deal_custom_values for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and exists (select 1 from public.deals r where r.id = deal_custom_values.deal_id and r.deleted_at is null and ((select oblicua_private.record_permission('deal', 'edit')) = 'all' or ((select oblicua_private.record_permission('deal', 'edit')) = 'own' and r.owner_id = (select auth.uid())))))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Cronología y adjuntos: siguen a su registro. El autor conserva lo suyo
-- (activities_read_own_archived).
drop policy activities_read on public.activities;
create policy activities_read on public.activities for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id() and (
    ((select oblicua_private.record_permission('contact', 'view')) = 'all' and (select oblicua_private.record_permission('company', 'view')) = 'all' and (select oblicua_private.record_permission('deal', 'view')) = 'all')
    or oblicua_private.activity_is_visible(contact_id, company_id, deal_id, participant_contact_ids, related_type, related_id)
  ));

drop policy attachments_read on public.attachments;
create policy attachments_read on public.attachments for select to authenticated
  using (organization_id = oblicua_private.current_organization_id() and (
    deleted_by = (select auth.uid())
    or (deleted_at is null and (
      ((select oblicua_private.record_permission('contact', 'view')) = 'all' and (select oblicua_private.record_permission('company', 'view')) = 'all' and (select oblicua_private.record_permission('deal', 'view')) = 'all')
      or oblicua_private.activity_is_visible(contact_id, company_id, deal_id, null, null, null)
    ))
  ));

-- El archivo solo se abre si se ve su fila en attachments.
drop policy record_attachments_read on storage.objects;
create policy record_attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'record-attachments'
    and (storage.foldername(name))[1] = (oblicua_private.current_organization_id())::text
    and exists (select 1 from public.attachments a where a.storage_path = name));

commit;
