begin;

-- ─── Archivos adjuntos de contactos, empresas y negocios ──────────────────────
-- Permitidos por ahora: imágenes, Office, PDF y ZIP; máximo 20 MB (20971520 bytes).
-- Debe coincidir con src/lib/attachments.ts.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('record-attachments', 'record-attachments', false, 20971520, array[
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'application/zip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  contact_id uuid,
  company_id uuid,
  deal_id uuid,
  -- Ruta en el bucket: <organization_id>/<objeto>/<registro>/<uuid>-<nombre>.
  storage_path text not null unique check (storage_path like organization_id::text || '/%'),
  file_name text not null check (length(btrim(file_name)) between 1 and 255
    and lower(file_name) ~ '\.(jpe?g|png|gif|webp|pdf|zip|docx?|xlsx?|pptx?)$'),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  foreign key (organization_id, contact_id) references public.contacts(organization_id, id),
  foreign key (organization_id, company_id) references public.companies(organization_id, id),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  check (num_nonnulls(contact_id, company_id, deal_id) = 1),
  check ((deleted_at is null) = (deleted_by is null))
);
create index attachments_contact_idx on public.attachments(organization_id, contact_id) where deleted_at is null and contact_id is not null;
create index attachments_company_idx on public.attachments(organization_id, company_id) where deleted_at is null and company_id is not null;
create index attachments_deal_idx on public.attachments(organization_id, deal_id) where deleted_at is null and deal_id is not null;

alter table public.attachments enable row level security;
revoke all on public.attachments from anon, authenticated;
grant select, insert on public.attachments to authenticated;
grant update (deleted_at, deleted_by) on public.attachments to authenticated;
create policy attachments_read on public.attachments for select to authenticated
  using (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
-- Quita un adjunto quien lo subió o el superadministrador.
create policy attachments_update on public.attachments for update to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id()
    and (created_by = (select auth.uid()) or oblicua_private.is_superadmin()))
  with check (organization_id = oblicua_private.current_organization_id() and (deleted_at is null or deleted_by = (select auth.uid())));

-- Objetos del bucket: solo miembros de la cuenta dueña de la carpeta.
create policy record_attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'record-attachments'
    and (storage.foldername(name))[1] = oblicua_private.current_organization_id()::text);
create policy record_attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'record-attachments'
    and (storage.foldername(name))[1] = oblicua_private.current_organization_id()::text);
-- Sin UPDATE ni DELETE de objetos: quitar un adjunto es un borrado lógico de la fila.

commit;
