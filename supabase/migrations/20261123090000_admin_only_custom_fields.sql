begin;

-- ─── Campos personalizados solo para administradores ──────────────────────────
-- Un campo con admin_only (p. ej. «Contraseña del cliente», que llega de HubSpot)
-- y sus valores solo los ven y escriben el superadministrador y los
-- administradores. No salen en webhooks, en la API ni en la búsqueda.
alter table public.custom_fields add column admin_only boolean not null default false;
grant update (admin_only) on public.custom_fields to authenticated;

-- ¿Quien está en sesión puede ver o escribir los valores de este campo?
-- security definer: debe leer el campo aunque la RLS se lo oculte.
create function oblicua_private.custom_field_allowed(p_field_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not coalesce((select f.admin_only from public.custom_fields f where f.id = p_field_id), false)
    or oblicua_private.is_account_admin()
$$;
revoke all on function oblicua_private.custom_field_allowed(uuid) from public, anon, authenticated;
grant execute on function oblicua_private.custom_field_allowed(uuid) to authenticated;

-- Restrictivas: se suman (Y) a las políticas que ya tienen estas tablas.
create policy custom_fields_admin_only on public.custom_fields as restrictive for select to authenticated
  using (not admin_only or oblicua_private.is_account_admin());

create policy contact_values_admin_only_read on public.contact_custom_values as restrictive for select to authenticated
  using (oblicua_private.custom_field_allowed(field_id));
create policy contact_values_admin_only_insert on public.contact_custom_values as restrictive for insert to authenticated
  with check (oblicua_private.custom_field_allowed(field_id));
create policy contact_values_admin_only_update on public.contact_custom_values as restrictive for update to authenticated
  using (oblicua_private.custom_field_allowed(field_id)) with check (oblicua_private.custom_field_allowed(field_id));

create policy company_values_admin_only_read on public.company_custom_values as restrictive for select to authenticated
  using (oblicua_private.custom_field_allowed(field_id));
create policy company_values_admin_only_insert on public.company_custom_values as restrictive for insert to authenticated
  with check (oblicua_private.custom_field_allowed(field_id));
create policy company_values_admin_only_update on public.company_custom_values as restrictive for update to authenticated
  using (oblicua_private.custom_field_allowed(field_id)) with check (oblicua_private.custom_field_allowed(field_id));

create policy deal_values_admin_only_read on public.deal_custom_values as restrictive for select to authenticated
  using (oblicua_private.custom_field_allowed(field_id));
create policy deal_values_admin_only_insert on public.deal_custom_values as restrictive for insert to authenticated
  with check (oblicua_private.custom_field_allowed(field_id));
create policy deal_values_admin_only_update on public.deal_custom_values as restrictive for update to authenticated
  using (oblicua_private.custom_field_allowed(field_id)) with check (oblicua_private.custom_field_allowed(field_id));

-- ─── Lo que se salta la RLS (security definer) ────────────────────────────────
-- Payload de webhooks y respuestas de la API: sin campos solo para administradores.
create or replace function oblicua_private.webhook_custom_fields(p_object_type text, p_object_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  execute format(
    'select coalesce(jsonb_object_agg(f.field_key, v.value), ''{}''::jsonb)
     from public.%I v join public.custom_fields f on f.id = v.field_id
     where v.%I = $1 and v.deleted_at is null and f.deleted_at is null and not f.admin_only',
    p_object_type || '_custom_values', p_object_type || '_id') into result using p_object_id;
  return result;
end;
$$;

-- Cambios de propiedad: un campo solo para administradores no avisa (el aviso lleva el valor).
create or replace function oblicua_private.webhook_custom_value_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  object_type text := tg_argv[0];
  record_id uuid := (to_jsonb(new) ->> (tg_argv[0] || '_id'))::uuid;
  new_value text := case when new.deleted_at is null then new.value end;
  old_value text;
  property text;
  restricted boolean;
  archived boolean;
begin
  if tg_op = 'UPDATE' and old.deleted_at is null then old_value := old.value; end if;
  if new_value is not distinct from old_value then return null; end if;
  select f.field_key, f.admin_only into property, restricted from public.custom_fields f where f.id = new.field_id;
  if restricted then return null; end if;
  -- Los valores de un registro archivado no avisan (su archivo ya envió deletion).
  execute format('select deleted_at is not null from public.%I where id = $1',
    case object_type when 'contact' then 'contacts' when 'company' then 'companies' else 'deals' end)
    into archived using record_id;
  if archived then return null; end if;
  perform oblicua_private.emit_property_change(new.organization_id, object_type, record_id, property, new_value, old_value);
  return null;
end;
$$;

-- Búsqueda en campos abiertos: nunca por un campo solo para administradores.
create or replace function oblicua_private.custom_value_matches(p_object text, p_search text)
returns table (record_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  v_text text := oblicua_private.fold(btrim(p_search));
  v_table text := case p_object when 'contact' then 'contact_custom_values' when 'company' then 'company_custom_values' when 'deal' then 'deal_custom_values' end;
  v_fk text := p_object || '_id';
begin
  if v_table is null then raise exception 'Tipo de registro no válido'; end if;
  if char_length(v_text) < 3 then return; end if;
  return query execute format($q$
    select v.%2$I from public.%1$I v
    join public.custom_fields cf on cf.id = v.field_id
    where v.deleted_at is null and cf.deleted_at is null and not cf.admin_only
      and v.organization_id = oblicua_private.current_organization_id()
      and cf.field_type in ('text', 'textarea', 'number', 'digits')
      and oblicua_private.fold(v.value) like %3$L
  $q$, v_table, v_fk, '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%');
end;
$$;

commit;
