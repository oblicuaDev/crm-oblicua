begin;

-- «Registrar reunión»: como una nota, con título, fecha y hora de la reunión y
-- los contactos que participaron. Los participantes van en la misma fila (sin
-- tabla aparte) y la reunión aparece también en la cronología de cada uno.
alter table public.activities
  add column title text check (title is null or length(btrim(title)) between 1 and 200),
  add column occurred_at timestamptz,
  add column participant_contact_ids uuid[] not null default '{}'
    check (cardinality(participant_contact_ids) <= 100);

alter table public.activities drop constraint activities_body_html_check;
alter table public.activities add constraint activities_body_html_check check (
  (activity_type in ('association', 'attachment') and related_type is not null and related_id is not null)
  -- Las notas de la reunión son opcionales; título y fecha no.
  or (activity_type = 'meeting' and title is not null and occurred_at is not null and length(body_html) <= 20000)
  or length(btrim(body_html)) between 1 and 20000
);

create index activities_participants_idx on public.activities using gin (participant_contact_ids)
  where deleted_at is null and activity_type = 'meeting';

-- Los participantes deben ser contactos activos de la misma empresa, sin repetir.
create function oblicua_private.validate_participants()
returns trigger language plpgsql set search_path = '' as $$
begin
  if cardinality(new.participant_contact_ids) = 0 then return new; end if;
  if new.activity_type <> 'meeting' then
    raise exception 'Solo las reuniones tienen participantes';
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
revoke all on function oblicua_private.validate_participants() from public, anon, authenticated;
create trigger activities_validate_participants before insert or update of participant_contact_ids on public.activities
  for each row execute function oblicua_private.validate_participants();

-- El autor puede corregir su reunión.
grant update (title, occurred_at, participant_contact_ids) on public.activities to authenticated;

-- La última actividad cuenta también las reuniones donde el contacto participó,
-- con la fecha de la reunión.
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
            or (activity_type = 'meeting' and participant_contact_ids @> array[touched_id]))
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

-- Recalcular también al cambiar la fecha o los participantes de una reunión.
drop trigger activities_refresh_last_activity on public.activities;
create trigger activities_refresh_last_activity
  after insert or update of deleted_at, occurred_at, participant_contact_ids on public.activities
  for each row execute function oblicua_private.refresh_last_activity();

commit;
