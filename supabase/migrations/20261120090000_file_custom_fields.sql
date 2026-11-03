-- Campos de tipo «Archivos»: cada uno agrupa adjuntos del registro. El archivo
-- sigue siendo una fila de attachments (mismos permisos, bucket y caja de
-- adjuntos); custom_field_id solo dice a qué campo pertenece.
-- position ordena los campos dentro de su caja; 1000 deja al final los que no
-- tienen un orden definido (se desempatan por fecha de creación).
begin;

alter table public.custom_fields drop constraint custom_fields_field_type_check;
alter table public.custom_fields add constraint custom_fields_field_type_check
  check (field_type in ('text', 'textarea', 'number', 'digits', 'date', 'select', 'checkbox', 'file'));
-- El registro debe existir para adjuntarle archivos: no pueden exigirse al crearlo.
alter table public.custom_fields add constraint custom_fields_file_not_required
  check (field_type <> 'file' or not required);
alter table public.custom_fields add column position integer not null default 1000;

alter table public.attachments add column custom_field_id uuid;
alter table public.attachments add constraint attachments_custom_field_fkey
  foreign key (organization_id, custom_field_id) references public.custom_fields(organization_id, id);
alter table public.attachments add constraint attachments_note_or_field
  check (num_nonnulls(activity_id, custom_field_id) <= 1);
create index attachments_custom_field_idx on public.attachments(custom_field_id)
  where deleted_at is null and custom_field_id is not null;

-- El campo debe ser de archivos, estar activo y ser del tipo del registro.
create function oblicua_private.validate_attachment_field()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.custom_field_id is null then return new; end if;
  if not exists (
    select 1 from public.custom_fields f
    where f.id = new.custom_field_id and f.organization_id = new.organization_id
      and f.deleted_at is null and f.field_type = 'file'
      and f.object_type = case when new.contact_id is not null then 'contact' when new.company_id is not null then 'company' else 'deal' end
  ) then
    raise exception 'El campo no admite archivos en este registro';
  end if;
  return new;
end $$;
create trigger attachments_validate_field before insert on public.attachments
  for each row execute function oblicua_private.validate_attachment_field();

-- Los archivos no se guardan como valor (formularios, Excel ni API).
create function oblicua_private.reject_file_field_value()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.custom_fields f where f.id = new.field_id and f.field_type = 'file') then
    raise exception 'Un campo de archivos no guarda valores';
  end if;
  return new;
end $$;
create trigger contact_values_no_file before insert or update on public.contact_custom_values
  for each row execute function oblicua_private.reject_file_field_value();
create trigger company_values_no_file before insert or update on public.company_custom_values
  for each row execute function oblicua_private.reject_file_field_value();
create trigger deal_values_no_file before insert or update on public.deal_custom_values
  for each row execute function oblicua_private.reject_file_field_value();

commit;
