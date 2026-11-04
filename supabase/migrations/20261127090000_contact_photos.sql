begin;

-- ─── Foto de los contactos ────────────────────────────────────────────────────
-- Bucket privado: la app pide una URL firmada para mostrarla. La imagen llega ya
-- recortada y reducida desde el navegador (src/lib/contactPhotos.ts); el límite
-- de 5 MB es solo una red de seguridad. Ruta: <organization_id>/<contact_id>/<uuid>.<ext>.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('contact-photos', 'contact-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

alter table public.contacts add column photo_path text
  check (photo_path is null or photo_path like organization_id::text || '/' || id::text || '/%');
comment on column public.contacts.photo_path is 'Ruta de la foto en el bucket contact-photos (null = sin foto, se muestran las iniciales).';

-- La política contacts_update ya exige el permiso de edición del contacto.
grant update (photo_path) on public.contacts to authenticated;

-- ¿Puede el usuario editar este contacto? Misma regla que contacts_update y los
-- valores personalizados. El id llega como texto (sale de la ruta del archivo).
create function oblicua_private.can_edit_contact(p_contact text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.contacts r
    where r.id::text = p_contact and r.deleted_at is null
      and r.organization_id = oblicua_private.current_organization_id()
      and ((select oblicua_private.record_permission('contact', 'edit')) = 'all'
        or ((select oblicua_private.record_permission('contact', 'edit')) = 'own' and r.owner_id = (select auth.uid())))
  )
$$;
revoke all on function oblicua_private.can_edit_contact(text) from public, anon;
grant execute on function oblicua_private.can_edit_contact(text) to authenticated;

-- Ver: miembros de la cuenta que pueden ver el contacto (la RLS de contacts filtra).
create policy contact_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'contact-photos'
    and (storage.foldername(name))[1] = oblicua_private.current_organization_id()::text
    and exists (select 1 from public.contacts c where c.id::text = (storage.foldername(name))[2]));
-- Subir y borrar: quien puede editar el contacto. Borrar sirve para quitar la foto
-- anterior al cambiarla o al quitarla.
create policy contact_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'contact-photos'
    and (storage.foldername(name))[1] = oblicua_private.current_organization_id()::text
    and oblicua_private.can_edit_contact((storage.foldername(name))[2]));
create policy contact_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'contact-photos'
    and (storage.foldername(name))[1] = oblicua_private.current_organization_id()::text
    and oblicua_private.can_edit_contact((storage.foldername(name))[2]));

commit;
