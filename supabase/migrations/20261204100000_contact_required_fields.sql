begin;

-- ─── Campos obligatorios al crear contactos (Visa Fácil) ──────────────────────
-- Nombre, correo y teléfono ya los exige la tabla contacts. Faltaban la cédula
-- («Documento de identidad») y la dirección, que son campos personalizados: se
-- marcan obligatorios y el formulario de creación no deja guardar sin ellos.
-- Solo aplica a las cuentas que tienen ambos campos (Visa Fácil). Los contactos
-- que ya existen sin esos datos no cambian; la base solo impide dejarlos vacíos
-- al editarlos.

update public.custom_fields f set required = true, updated_at = now()
where f.object_type = 'contact' and f.field_key in ('documento_de_identidad', 'direccion')
  and f.deleted_at is null and not f.required
  and (select count(*) from public.custom_fields o
    where o.organization_id = f.organization_id and o.object_type = 'contact'
      and o.field_key in ('documento_de_identidad', 'direccion') and o.deleted_at is null) = 2;

commit;
