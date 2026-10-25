begin;

-- Nuevo tipo de campo «Solo dígitos» (documentos, códigos): solo 0-9, sin
-- signos ni decimales, conserva ceros a la izquierda. Disponible en todas las cuentas.
alter table public.custom_fields drop constraint custom_fields_field_type_check;
alter table public.custom_fields add constraint custom_fields_field_type_check
  check (field_type in ('text', 'textarea', 'number', 'digits', 'date', 'select', 'checkbox'));

create or replace function oblicua_private.validate_contact_custom_value()
returns trigger language plpgsql set search_path = '' as $$
declare
  definition public.custom_fields%rowtype;
begin
  select * into definition from public.custom_fields
    where id = new.field_id and organization_id = new.organization_id
      and object_type = 'contact' and deleted_at is null;
  if not found then raise exception 'Campo personalizado inválido'; end if;
  if new.value = '' then
    if definition.required then raise exception 'Este campo es obligatorio'; end if;
    return new;
  end if;
  if definition.field_type = 'select' and not new.value = any(definition.options) then
    raise exception 'Opción no permitida';
  elsif definition.field_type = 'checkbox' and new.value not in ('true', 'false') then
    raise exception 'La casilla debe ser true o false';
  elsif definition.field_type = 'number' and new.value !~ '^-?[0-9]+(\.[0-9]+)?$' then
    raise exception 'Número inválido';
  elsif definition.field_type = 'digits' and new.value !~ '^[0-9]+$' then
    raise exception 'Solo se permiten dígitos';
  elsif definition.field_type = 'date' and new.value !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Fecha inválida';
  end if;
  if char_length(new.value) > 4000 then raise exception 'Valor demasiado largo'; end if;
  return new;
end;
$$;

create or replace function oblicua_private.validate_company_custom_value()
returns trigger language plpgsql set search_path = '' as $$
declare
  definition public.custom_fields%rowtype;
begin
  select * into definition from public.custom_fields
    where id = new.field_id and organization_id = new.organization_id
      and object_type = 'company' and deleted_at is null;
  if not found then raise exception 'Campo personalizado inválido'; end if;
  if new.value = '' then
    if definition.required then raise exception 'Este campo es obligatorio'; end if;
    return new;
  end if;
  if definition.field_type = 'select' and not new.value = any(definition.options) then
    raise exception 'Opción no permitida';
  elsif definition.field_type = 'checkbox' and new.value not in ('true', 'false') then
    raise exception 'La casilla debe ser true o false';
  elsif definition.field_type = 'number' and new.value !~ '^-?[0-9]+(\.[0-9]+)?$' then
    raise exception 'Número inválido';
  elsif definition.field_type = 'digits' and new.value !~ '^[0-9]+$' then
    raise exception 'Solo se permiten dígitos';
  elsif definition.field_type = 'date' and new.value !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Fecha inválida';
  end if;
  if char_length(new.value) > 4000 then raise exception 'Valor demasiado largo'; end if;
  return new;
end;
$$;

-- El campo de prueba de Visa Fácil pasa a «Solo dígitos» si sus valores lo cumplen.
update public.custom_fields f set field_type = 'digits'
where f.field_key = 'documento_de_identidad' and f.object_type = 'contact' and f.deleted_at is null
  and not exists (
    select 1 from public.contact_custom_values v
    where v.field_id = f.id and v.deleted_at is null and v.value !~ '^[0-9]*$'
  );

commit;
