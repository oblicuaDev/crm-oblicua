begin;

-- Un adjunto puede venir de una nota. Sigue perteneciendo al registro (contacto,
-- empresa o negocio), así que se ve en la nota y en la caja de adjuntos.
alter table public.activities add constraint activities_organization_id_id_key unique (organization_id, id);
alter table public.attachments
  add column activity_id uuid,
  add constraint attachments_activity_fk foreign key (organization_id, activity_id)
    references public.activities(organization_id, id);
create index attachments_activity_idx on public.attachments(organization_id, activity_id)
  where deleted_at is null and activity_id is not null;

-- El adjunto de una nota debe apuntar al mismo registro que la nota.
create function oblicua_private.validate_attachment_activity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.activity_id is null then return new; end if;
  if not exists (
    select 1 from public.activities a
    where a.id = new.activity_id and a.organization_id = new.organization_id and a.deleted_at is null
      and a.contact_id is not distinct from new.contact_id
      and a.company_id is not distinct from new.company_id
      and a.deal_id is not distinct from new.deal_id
  ) then
    raise exception 'El adjunto debe pertenecer al mismo registro que la nota';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.validate_attachment_activity() from public, anon, authenticated;
create trigger attachments_validate_activity before insert or update of activity_id on public.attachments
  for each row execute function oblicua_private.validate_attachment_activity();

commit;
