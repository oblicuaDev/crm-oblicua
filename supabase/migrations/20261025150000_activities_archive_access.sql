begin;

-- Postgres valida la fila nueva de un UPDATE contra las políticas de lectura.
-- Sin esta política, archivar (deleted_at) deja la fila invisible y el borrado
-- lógico falla. El autor puede leer sus actividades archivadas; la aplicación
-- sigue filtrando deleted_at is null.
create policy activities_read_own_archived on public.activities for select to authenticated
  using (created_by = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

commit;
