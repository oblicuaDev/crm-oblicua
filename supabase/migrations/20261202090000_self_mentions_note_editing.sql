begin;

-- ─── Mencionarse a uno mismo ──────────────────────────────────────────────────
-- Antes no se notificaba a quien escribe la actividad. Ahora cualquiera puede
-- mencionarse (recordatorios personales, seguimiento) y recibe la notificación
-- como cualquier otra persona mencionada. El resto de la función no cambia.
create or replace function oblicua_private.activities_notify_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_type text;
  v_object uuid;
  v_excerpt text;
begin
  if new.deleted_at is not null or new.body_html not like '%data-mention=%' then return new; end if;
  v_ids := oblicua_private.mentioned_user_ids(new.body_html);
  if tg_op = 'UPDATE' then
    v_ids := array(select unnest(v_ids) except select unnest(oblicua_private.mentioned_user_ids(old.body_html)));
  end if;
  if cardinality(v_ids) = 0 then return new; end if;

  v_type := case when new.deal_id is not null then 'deal' when new.company_id is not null then 'company' else 'contact' end;
  v_object := coalesce(new.deal_id, new.company_id, new.contact_id);
  v_excerpt := left(btrim(regexp_replace(replace(replace(replace(replace(
    regexp_replace(regexp_replace(new.body_html, '<(br|/p|/div|/li)\b[^>]*>', ' ', 'gi'), '<[^>]+>', '', 'g'),
    '&nbsp;', ' '), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '\s+', ' ', 'g')), 240);

  -- Quien menciona en una edición es quien edita (puede ser un administrador).
  insert into public.notifications(organization_id, user_id, actor_id, kind, activity_id, object_type, object_id, excerpt)
  select new.organization_id, p.id, coalesce((select auth.uid()), new.created_by), 'mention', new.id, v_type, v_object, v_excerpt
  from public.profiles p
  where p.id = any(v_ids) and p.organization_id = new.organization_id and p.deleted_at is null;
  return new;
end;
$$;

-- ─── Editar notas: el autor o un administrador de la cuenta ───────────────────
-- Antes solo el autor podía editar (o archivar) su actividad. Los administradores
-- (superadmin y admin) ahora también pueden corregir el texto de cualquiera.
-- Archivar sigue registrando quién lo hizo (deleted_by).
drop policy activities_update on public.activities;
create policy activities_update on public.activities for update to authenticated
  using (deleted_at is null
    and (created_by = (select auth.uid()) or oblicua_private.is_account_admin())
    and organization_id = oblicua_private.current_organization_id())
  with check (organization_id = oblicua_private.current_organization_id()
    and (deleted_at is null or deleted_by = (select auth.uid())));

commit;
