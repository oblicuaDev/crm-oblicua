begin;

-- «Registrar mensaje de WhatsApp»: los mismos campos de una llamada (un contacto,
-- entrante o saliente, fecha y hora y notas opcionales). Se distingue por su
-- tipo de actividad; call_direction guarda el sentido de ambos.
alter table public.activities drop constraint activities_body_html_check;
alter table public.activities add constraint activities_body_html_check check (
  (activity_type in ('association', 'attachment') and related_type is not null and related_id is not null)
  or (activity_type = 'meeting' and title is not null and occurred_at is not null and length(body_html) <= 20000)
  or (activity_type in ('call', 'whatsapp') and call_direction is not null and occurred_at is not null
      and cardinality(participant_contact_ids) = 1 and length(body_html) <= 20000)
  or length(btrim(body_html)) between 1 and 20000
);

drop index public.activities_participants_idx;
create index activities_participants_idx on public.activities using gin (participant_contact_ids)
  where deleted_at is null and activity_type in ('meeting', 'call', 'whatsapp');

create or replace function oblicua_private.validate_participants()
returns trigger language plpgsql set search_path = '' as $$
begin
  if cardinality(new.participant_contact_ids) = 0 then return new; end if;
  if new.activity_type not in ('meeting', 'call', 'whatsapp') then
    raise exception 'Solo las reuniones, llamadas y mensajes de WhatsApp tienen participantes';
  end if;
  if (select count(distinct p) from unnest(new.participant_contact_ids) p) <> cardinality(new.participant_contact_ids) then
    raise exception 'Participante repetido';
  end if;
  if exists (
    select 1 from unnest(new.participant_contact_ids) p
    where not exists (
      select 1 from public.contacts c
      where c.id = p and c.organization_id = new.organization_id and c.deleted_at is null)
  ) then
    raise exception 'Participante no válido';
  end if;
  return new;
end;
$$;

create or replace function oblicua_private.refresh_last_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_data public.activities%rowtype := coalesce(new, old);
  touched_type text;
  touched_id uuid;
begin
  for touched_type, touched_id in
    select t, i from (values
      ('contact', row_data.contact_id), ('company', row_data.company_id), ('deal', row_data.deal_id),
      (case when row_data.activity_type = 'association' then row_data.related_type end, row_data.related_id)
    ) as v(t, i) where t is not null and i is not null
    union
    select 'contact', p from unnest(row_data.participant_contact_ids || coalesce(old.participant_contact_ids, '{}')) p
  loop
    if touched_type = 'contact' then
      update public.contacts set last_activity_at = (
        select max(coalesce(occurred_at, created_at)) from public.activities where deleted_at is null
          and (contact_id = touched_id
            or (activity_type = 'association' and related_type = 'contact' and related_id = touched_id)
            or (activity_type in ('meeting', 'call', 'whatsapp') and participant_contact_ids @> array[touched_id]))
      ) where id = touched_id;
    elsif touched_type = 'company' then
      update public.companies set last_activity_at = (
        select max(coalesce(occurred_at, created_at)) from public.activities where deleted_at is null
          and (company_id = touched_id or (activity_type = 'association' and related_type = 'company' and related_id = touched_id))
      ) where id = touched_id;
    elsif touched_type = 'deal' then
      update public.deals set last_activity_at = (
        select max(coalesce(occurred_at, created_at)) from public.activities where deleted_at is null
          and (deal_id = touched_id or (activity_type = 'association' and related_type = 'deal' and related_id = touched_id))
      ) where id = touched_id;
    end if;
  end loop;
  return null;
end;
$$;

commit;
