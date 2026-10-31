begin;

-- ─── Logos de la empresa (bucket organization-logos) ──────────────────────────
-- Las políticas de 20261024170007 comparaban la carpeta con `name` dentro de una
-- subconsulta sobre organizations, así que tomaban organizations.name (el
-- nombre de la empresa) y no la ruta del archivo: ningún logo se podía subir
-- ni leer. Se corrigen con objects.name, la carpeta debe ser la de la cuenta y
-- suben el superadministrador y los administradores (como en Configuración → Marca).
-- Ruta: <organization_id>/<archivo>.
drop policy organization_logos_read on storage.objects;
drop policy organization_logos_insert on storage.objects;

create policy organization_logos_read on storage.objects for select to authenticated
using (bucket_id = 'organization-logos'
  and (storage.foldername(objects.name))[1] = oblicua_private.current_organization_id()::text);

create policy organization_logos_insert on storage.objects for insert to authenticated
with check (bucket_id = 'organization-logos'
  and (storage.foldername(objects.name))[1] = oblicua_private.current_organization_id()::text
  and oblicua_private.is_account_admin());
-- Sin DELETE ni UPDATE de objetos: los logos anteriores se conservan.

commit;
