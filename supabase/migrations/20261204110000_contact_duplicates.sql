begin;

-- ─── Cédula, correo y teléfono no se repiten al crear contactos ───────────────
-- El formulario de creación consulta contact_duplicate_fields antes de guardar y
-- no deja crear el contacto si alguno de esos datos ya pertenece a otro. Cuentan
-- también los contactos eliminados (borrado lógico): solo un contacto que ya no
-- está en la base libera sus datos. La respuesta dice qué dato se repite, nunca de
-- qué contacto es (quien crea puede no tener permiso de verlo). Los duplicados que
-- ya existían no se tocan. Sin índices: en una cuenta de ~42.000 contactos la
-- consulta tarda menos de medio segundo y solo corre al crear.
--
-- Se comparan normalizados:
--   correo     sin espacios y sin distinguir mayúsculas;
--   teléfono   solo los dígitos y sin el indicativo 57 (+57 300… = 300…). Sin
--              dígitos («Sin teléfono») no se compara;
--   cédula     solo letras y dígitos, en mayúsculas (pasaportes). Un valor con
--              dos documentos («A / B», de la unificación) cuenta para ambos.

create function oblicua_private.normalized_phone(value text)
returns text language sql immutable set search_path = '' as $$
  select case when length(digits) = 12 and digits like '57%' then substr(digits, 3) else digits end
  from (select regexp_replace(coalesce(value, ''), '\D', '', 'g') as digits) d;
$$;

create function oblicua_private.normalized_document(value text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(upper(coalesce(value, '')), '[^0-9A-Z]', '', 'g');
$$;

create function public.contact_duplicate_fields(p_email text, p_phone text, p_document text)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := oblicua_private.current_organization_id();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := oblicua_private.normalized_phone(p_phone);
  v_document text := oblicua_private.normalized_document(p_document);
  duplicated text[] := '{}';
begin
  if v_org is null then raise exception 'No hay empresa activa'; end if;
  if v_document <> '' and exists (
    select 1 from public.contact_custom_values v
    join public.custom_fields f on f.id = v.field_id and f.organization_id = v.organization_id
    where v.organization_id = v_org and v.deleted_at is null and f.object_type = 'contact'
      and f.field_key in ('documento_de_identidad', 'numero_de_cedula')
      and exists (select 1 from regexp_split_to_table(v.value, '/') part
        where oblicua_private.normalized_document(part) = v_document)
  ) then duplicated := array_append(duplicated, 'document'); end if;
  if v_email <> '' and exists (
    select 1 from public.contacts c where c.organization_id = v_org and lower(btrim(c.email)) = v_email
  ) then duplicated := array_append(duplicated, 'email'); end if;
  if v_phone <> '' and exists (
    select 1 from public.contacts c where c.organization_id = v_org and oblicua_private.normalized_phone(c.phone) = v_phone
  ) then duplicated := array_append(duplicated, 'phone'); end if;
  return duplicated;
end;
$$;
revoke all on function oblicua_private.normalized_phone(text), oblicua_private.normalized_document(text) from public, anon;
revoke all on function public.contact_duplicate_fields(text, text, text) from public, anon;
grant execute on function public.contact_duplicate_fields(text, text, text) to authenticated;

commit;
