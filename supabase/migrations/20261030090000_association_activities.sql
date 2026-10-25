begin;

-- Asociar registros o adjuntar archivos queda en la cronología como actividad
-- (con autor, día y hora) en cada registro involucrado, y cuenta como última actividad.
alter table public.activities drop constraint activities_activity_type_check;
alter table public.activities drop constraint activities_body_html_check;
alter table public.activities
  add column related_type text check (related_type in ('contact', 'company', 'deal', 'attachment')),
  add column related_id uuid,
  add constraint activities_activity_type_check
    check (activity_type in ('note', 'call', 'meeting', 'email', 'whatsapp', 'association', 'attachment')),
  -- Las actividades de sistema no tienen texto: muestran el registro relacionado.
  add constraint activities_body_html_check check (
    (activity_type in ('association', 'attachment') and related_type is not null and related_id is not null)
    or length(btrim(body_html)) between 1 and 20000
  );

-- Una fila por cada lado de la asociación. Corre con los permisos de quien
-- asocia (la RLS exige created_by = usuario actual y la misma cuenta).
create function oblicua_private.log_association()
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
  values
    (new.organization_id, 'association',
      case when a_type = 'contact' then a_id end, case when a_type = 'company' then a_id end, case when a_type = 'deal' then a_id end,
      b_type, b_id, '', new.created_by, new.created_at),
    (new.organization_id, 'association',
      case when b_type = 'contact' then b_id end, case when b_type = 'company' then b_id end, case when b_type = 'deal' then b_id end,
      a_type, a_id, '', new.created_by, new.created_at);
  return null;
end;
$$;
revoke all on function oblicua_private.log_association() from public, anon, authenticated;
grant execute on function oblicua_private.log_association() to authenticated;
create trigger contact_companies_log after insert on public.contact_companies for each row execute function oblicua_private.log_association();
create trigger contact_contacts_log after insert on public.contact_contacts for each row execute function oblicua_private.log_association();
create trigger deal_contacts_log after insert on public.deal_contacts for each row execute function oblicua_private.log_association();
create trigger deal_companies_log after insert on public.deal_companies for each row execute function oblicua_private.log_association();

-- Adjuntos subidos directamente (los de una nota ya se ven dentro de la nota).
create function oblicua_private.log_attachment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.activity_id is not null then return null; end if;
  insert into public.activities(organization_id, activity_type, contact_id, company_id, deal_id, related_type, related_id, body_html, created_by, created_at)
  values (new.organization_id, 'attachment', new.contact_id, new.company_id, new.deal_id, 'attachment', new.id, '', new.created_by, new.created_at);
  return null;
end;
$$;
revoke all on function oblicua_private.log_attachment() from public, anon, authenticated;
grant execute on function oblicua_private.log_attachment() to authenticated;
create trigger attachments_log after insert on public.attachments for each row execute function oblicua_private.log_attachment();

-- Historial existente (asociaciones y adjuntos activos).
insert into public.activities(organization_id, activity_type, contact_id, company_id, related_type, related_id, body_html, created_by, created_at)
select organization_id, 'association', contact_id, null, 'company', company_id, '', created_by, created_at from public.contact_companies where deleted_at is null
union all
select organization_id, 'association', null, company_id, 'contact', contact_id, '', created_by, created_at from public.contact_companies where deleted_at is null
union all
select organization_id, 'association', contact_a_id, null, 'contact', contact_b_id, '', created_by, created_at from public.contact_contacts where deleted_at is null
union all
select organization_id, 'association', contact_b_id, null, 'contact', contact_a_id, '', created_by, created_at from public.contact_contacts where deleted_at is null
union all
select organization_id, 'association', contact_id, null, 'deal', deal_id, '', created_by, created_at from public.deal_contacts where deleted_at is null
union all
select organization_id, 'association', null, company_id, 'deal', deal_id, '', created_by, created_at from public.deal_companies where deleted_at is null;
insert into public.activities(organization_id, activity_type, deal_id, related_type, related_id, body_html, created_by, created_at)
select organization_id, 'association', deal_id, 'contact', contact_id, '', created_by, created_at from public.deal_contacts where deleted_at is null
union all
select organization_id, 'association', deal_id, 'company', company_id, '', created_by, created_at from public.deal_companies where deleted_at is null;
insert into public.activities(organization_id, activity_type, contact_id, company_id, deal_id, related_type, related_id, body_html, created_by, created_at)
select organization_id, 'attachment', contact_id, company_id, deal_id, 'attachment', id, '', created_by, created_at
from public.attachments where deleted_at is null and activity_id is null;

commit;
