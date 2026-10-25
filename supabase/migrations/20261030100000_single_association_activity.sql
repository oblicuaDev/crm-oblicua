begin;

-- Una asociación es bidireccional y vive en UNA fila (tabla de asociación) y
-- UNA actividad: el registro destino de la actividad es un lado y
-- related_type/related_id el otro. La cronología la muestra en ambos.

-- Quita los duplicados que dejaron el registro anterior (una fila por lado).
delete from public.activities a
using public.activities b
where a.activity_type = 'association' and b.activity_type = 'association'
  and a.organization_id = b.organization_id
  and a.id > b.id
  and a.created_at = b.created_at
  and coalesce(a.contact_id, a.company_id, a.deal_id) = b.related_id
  and coalesce(b.contact_id, b.company_id, b.deal_id) = a.related_id;

create or replace function oblicua_private.log_association()
returns trigger language plpgsql set search_path = '' as $$
declare
  a_type text; a_id uuid; b_type text; b_id uuid;
begin
  if tg_table_name = 'contact_companies' then a_type := 'contact'; a_id := new.contact_id; b_type := 'company'; b_id := new.company_id;
  elsif tg_table_name = 'contact_contacts' then a_type := 'contact'; a_id := new.contact_a_id; b_type := 'contact'; b_id := new.contact_b_id;
  elsif tg_table_name = 'deal_contacts' then a_type := 'deal'; a_id := new.deal_id; b_type := 'contact'; b_id := new.contact_id;
  else a_type := 'deal'; a_id := new.deal_id; b_type := 'company'; b_id := new.company_id;
  end if;
  insert into public.activities(organization_id, activity_type, contact_id, company_id, deal_id, related_type, related_id, body_html, created_by, created_at)
  values (new.organization_id, 'association',
    case when a_type = 'contact' then a_id end, case when a_type = 'company' then a_id end, case when a_type = 'deal' then a_id end,
    b_type, b_id, '', new.created_by, new.created_at);
  return null;
end;
$$;

-- La última actividad cuenta la actividad del registro y las asociaciones en
-- las que el registro es el «otro lado».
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
  loop
    if touched_type = 'contact' then
      update public.contacts set last_activity_at = (
        select max(created_at) from public.activities where deleted_at is null
          and (contact_id = touched_id or (activity_type = 'association' and related_type = 'contact' and related_id = touched_id))
      ) where id = touched_id;
    elsif touched_type = 'company' then
      update public.companies set last_activity_at = (
        select max(created_at) from public.activities where deleted_at is null
          and (company_id = touched_id or (activity_type = 'association' and related_type = 'company' and related_id = touched_id))
      ) where id = touched_id;
    elsif touched_type = 'deal' then
      update public.deals set last_activity_at = (
        select max(created_at) from public.activities where deleted_at is null
          and (deal_id = touched_id or (activity_type = 'association' and related_type = 'deal' and related_id = touched_id))
      ) where id = touched_id;
    end if;
  end loop;
  return null;
end;
$$;

create index activities_related_idx on public.activities(organization_id, related_type, related_id)
  where deleted_at is null and activity_type = 'association';

commit;
