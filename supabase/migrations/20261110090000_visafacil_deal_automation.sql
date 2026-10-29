begin;

-- Reemplazo nativo del escenario de Make de Visa Fácil (sin HubSpot): al cambiar
-- la etapa de un negocio, la Edge Function visafacil-deal-automation programa la
-- próxima llamada de sus contactos y crea la tarea del responsable, o crea el
-- negocio de reapertura cuando la visa se niega o se cancela.
--
-- Como toda personalización de cuenta, la activación y los nombres (etapas,
-- campos personalizados, días) son datos de la cuenta, no código: viven en
-- organization_automations.config.

-- ─── Automatizaciones por cuenta (feature flags) ──────────────────────────────
create table public.organization_automations (
  organization_id uuid not null references public.organizations(id),
  automation_key text not null check (automation_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  enabled boolean not null default false,
  config jsonb not null default '{}' check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (organization_id, automation_key)
);
create trigger organization_automations_updated_at before update on public.organization_automations
  for each row execute function oblicua_private.touch_updated_at();
alter table public.organization_automations enable row level security;
-- Los miembros ven qué está activo en su cuenta; se configura desde el editor SQL
-- (aún no hay pantalla en Configuración).
revoke all on public.organization_automations from public, anon, authenticated, service_role;
grant select on public.organization_automations to authenticated, service_role;
create policy organization_automations_read on public.organization_automations for select to authenticated
  using (organization_id = oblicua_private.current_organization_id());

-- ─── Ejecuciones (una por cambio de etapa) ────────────────────────────────────
-- El trigger solo encola y pide el procesamiento. La función reserva cada
-- ejecución con SKIP LOCKED y aplica todo en una transacción
-- (apply_deal_automation) que la marca como hecha: si falla, no queda nada a
-- medias y se reintenta; si ya se aplicó, no se repite.
create table public.deal_automation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  deal_id uuid not null,
  automation_key text not null,
  from_stage_id uuid,
  to_stage_id uuid not null,
  -- Quien movió el negocio (null si fue la API o un script con service_role).
  actor_id uuid references auth.users(id),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  result jsonb,
  last_error text check (last_error is null or char_length(last_error) <= 1000),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, deal_id) references public.deals(organization_id, id),
  foreign key (organization_id, automation_key) references public.organization_automations(organization_id, automation_key),
  check ((status in ('done', 'skipped')) = (finished_at is not null))
);
create index deal_automation_runs_pending_idx on public.deal_automation_runs(next_attempt_at)
  where status in ('pending', 'failed', 'running');
create index deal_automation_runs_deal_idx on public.deal_automation_runs(deal_id, created_at desc);
create trigger deal_automation_runs_updated_at before update on public.deal_automation_runs
  for each row execute function oblicua_private.touch_updated_at();
alter table public.deal_automation_runs enable row level security;
revoke all on public.deal_automation_runs from public, anon, authenticated, service_role;
grant select on public.deal_automation_runs to service_role;

-- ─── Petición a la Edge Function ──────────────────────────────────────────────
-- URL y secreto en Supabase Vault:
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/visafacil-deal-automation', 'visafacil_deal_automation_url');
--   select vault.create_secret('<mismo valor que VISAFACIL_AUTOMATION_SECRET>', 'visafacil_deal_automation_secret');
-- Sin ellos no se llama a la función; las ejecuciones quedan pendientes.
create function oblicua_private.request_deal_automation(p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  automation_url text;
  automation_secret text;
begin
  select decrypted_secret into automation_url from vault.decrypted_secrets where name = 'visafacil_deal_automation_url';
  select decrypted_secret into automation_secret from vault.decrypted_secrets where name = 'visafacil_deal_automation_secret';
  if automation_url is null or automation_secret is null then return; end if;
  perform net.http_post(
    url := automation_url,
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-automation-secret', automation_secret),
    timeout_milliseconds := 10000
  );
exception when others then
  -- Pedir el procesamiento nunca impide mover el negocio; el cron reintenta.
  raise warning 'visafacil-deal-automation: no se encoló la petición (%)', sqlerrm;
end;
$$;
revoke all on function oblicua_private.request_deal_automation(jsonb) from public, anon, authenticated;

-- ─── Trigger: solo cuando cambia la etapa ─────────────────────────────────────
-- Por sentencia (con tablas de transición, que Postgres no admite junto a
-- «update of stage_id»): mover varios negocios a la vez envía una sola petición.
-- Solo encola en cuentas con la automatización activa. Crear un negocio (INSERT)
-- no dispara nada, así el negocio de reapertura no vuelve a entrar.
create function oblicua_private.enqueue_deal_stage_automations()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  queued jsonb;
begin
  with changed as (
    select n.id, n.organization_id, n.name, n.pipeline_id, n.stage_id, n.owner_id,
      o.pipeline_id as old_pipeline_id, o.stage_id as old_stage_id
    from new_rows n join old_rows o on o.id = n.id
    where n.stage_id is distinct from o.stage_id and n.deleted_at is null
  ), inserted as (
    insert into public.deal_automation_runs(organization_id, deal_id, automation_key, from_stage_id, to_stage_id, actor_id)
    select c.organization_id, c.id, a.automation_key, c.old_stage_id, c.stage_id, (select auth.uid())
    from changed c
    join public.organization_automations a on a.organization_id = c.organization_id
      and a.automation_key = 'visafacil_deal_automation' and a.enabled
    returning id, deal_id
  )
  select jsonb_agg(jsonb_build_object(
      'run_id', i.id,
      'record', jsonb_build_object('id', c.id, 'organization_id', c.organization_id, 'name', c.name,
        'pipeline_id', c.pipeline_id, 'stage_id', c.stage_id, 'owner_id', c.owner_id),
      'old_record', jsonb_build_object('pipeline_id', c.old_pipeline_id, 'stage_id', c.old_stage_id)))
  into queued
  from (select * from inserted limit 100) i join changed c on c.id = i.deal_id;
  -- Más de 100 en una sentencia: el resto lo toma la siguiente pasada del cron.
  if queued is not null then
    perform oblicua_private.request_deal_automation(
      jsonb_build_object('type', 'UPDATE', 'schema', 'public', 'table', 'deals', 'runs', queued));
  end if;
  return null;
end;
$$;
revoke all on function oblicua_private.enqueue_deal_stage_automations() from public, anon, authenticated;
create trigger deals_stage_automation after update on public.deals
  referencing old table as old_rows new table as new_rows
  for each statement execute function oblicua_private.enqueue_deal_stage_automations();

-- Cada 5 minutos: pide procesar lo pendiente (Vault sin configurar, función
-- caída, reintentos de fallidos o ejecuciones que no terminaron).
create function oblicua_private.retry_deal_automations()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.deal_automation_runs r
    where (r.status in ('pending', 'failed') and r.attempts < 5 and r.next_attempt_at <= now()
        and r.created_at < now() - interval '1 minute')
      or (r.status = 'running' and r.locked_until < now())
  ) then
    perform oblicua_private.request_deal_automation(jsonb_build_object('type', 'RETRY'));
  end if;
end;
$$;
revoke all on function oblicua_private.retry_deal_automations() from public, anon, authenticated;
select cron.schedule('visafacil-deal-automation', '*/5 * * * *', 'select oblicua_private.retry_deal_automations()');

-- ─── Procesamiento (solo service_role, desde la Edge Function) ────────────────
-- Reserva ejecuciones: las indicadas (p_ids) o, sin ids, las que estén por
-- procesar. Pendientes, fallidas con intentos disponibles (máx. 5) o reservadas
-- hace más de 5 minutos por una ejecución que no terminó.
create function public.claim_deal_automation_runs(p_ids uuid[] default null, p_limit integer default 20)
returns setof public.deal_automation_runs
language sql security definer set search_path = '' as $$
  update public.deal_automation_runs r
  set status = 'running', attempts = r.attempts + 1, locked_until = now() + interval '5 minutes'
  where r.id in (
    select q.id from public.deal_automation_runs q
    where (p_ids is null or q.id = any(p_ids))
      and ((q.status in ('pending', 'failed') and q.attempts < 5 and q.next_attempt_at <= now())
        or (q.status = 'running' and q.locked_until < now()))
    order by q.created_at
    limit greatest(1, least(p_limit, 100))
    for update skip locked
  )
  returning r.*
$$;

-- Cierra una ejecución reservada sin aplicar nada: descartada (no aplica) o
-- fallida (se reintenta más tarde, con espera creciente).
create function public.complete_deal_automation_run(p_id uuid, p_status text, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('skipped', 'failed') then raise exception 'Estado de ejecución inválido'; end if;
  update public.deal_automation_runs r
  set status = p_status,
    last_error = left(p_error, 1000),
    locked_until = null,
    finished_at = case when p_status = 'skipped' then now() end,
    next_attempt_at = case when p_status = 'failed' then now() + r.attempts * interval '10 minutes' else r.next_attempt_at end
  where r.id = p_id and r.status = 'running';
end;
$$;

-- Aplica en una sola transacción lo que decidió la Edge Function y marca la
-- ejecución como hecha. p_plan:
--   actor_id        autor de los cambios (created_by)
--   contact_values  [{contact_id, field_id, value}] campos personalizados de contactos
--   new_deal        {name, pipeline_id, stage_id, owner_id, contact_ids} o ausente
--   task            {title, description, task_type_id, due_at, assignee_id, contact_ids}
-- Los triggers de siempre validan cada escritura (tipos de campo, propietario,
-- etapa activa, misma cuenta por las FK compuestas).
create function public.apply_deal_automation(p_run_id uuid, p_plan jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  run public.deal_automation_runs;
  actor uuid := (p_plan->>'actor_id')::uuid;
  new_deal jsonb := p_plan->'new_deal';
  task jsonb := p_plan->'task';
  v_deal_id uuid;
  v_task_id uuid;
  updated_values integer := 0;
  result jsonb;
begin
  select * into run from public.deal_automation_runs where id = p_run_id for update;
  if run.id is null or run.status <> 'running' then
    raise exception 'La ejecución no está reservada' using errcode = 'P0002';
  end if;
  if actor is null then raise exception 'Falta el autor de los cambios'; end if;

  insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
  select run.organization_id, (v->>'contact_id')::uuid, (v->>'field_id')::uuid, v->>'value', actor
  from jsonb_array_elements(coalesce(p_plan->'contact_values', '[]'::jsonb)) v
  on conflict (contact_id, field_id) do update set value = excluded.value, deleted_at = null, deleted_by = null;
  get diagnostics updated_values = row_count;

  if jsonb_typeof(new_deal) = 'object' then
    insert into public.deals(organization_id, name, pipeline_id, stage_id, owner_id, created_by)
    values (run.organization_id, new_deal->>'name', (new_deal->>'pipeline_id')::uuid, (new_deal->>'stage_id')::uuid,
      (new_deal->>'owner_id')::uuid, actor)
    returning id into v_deal_id;
    insert into public.deal_contacts(organization_id, deal_id, contact_id, created_by)
    select run.organization_id, v_deal_id, c::uuid, actor
    from jsonb_array_elements_text(coalesce(new_deal->'contact_ids', '[]'::jsonb)) c;
  end if;

  insert into public.tasks(organization_id, title, description, task_type_id, due_at, created_by)
  values (run.organization_id, task->>'title', task->>'description', (task->>'task_type_id')::uuid,
    (task->>'due_at')::timestamptz, actor)
  returning id into v_task_id;
  insert into public.task_deals(organization_id, task_id, deal_id, created_by)
  values (run.organization_id, v_task_id, coalesce(v_deal_id, run.deal_id), actor);
  insert into public.task_contacts(organization_id, task_id, contact_id, created_by)
  select run.organization_id, v_task_id, c::uuid, actor
  from jsonb_array_elements_text(coalesce(task->'contact_ids', '[]'::jsonb)) c;
  -- El responsable va al final y en una sola sentencia, como en la interfaz:
  -- la tarea se envía una sola vez a google-calendar-sync (20261106090000) y el
  -- responsable recibe el aviso de asignación si no es el autor (20261108090000).
  insert into public.task_assignees(organization_id, task_id, user_id, created_by)
  values (run.organization_id, v_task_id, (task->>'assignee_id')::uuid, actor);

  result := jsonb_build_object('task_id', v_task_id, 'deal_id', v_deal_id, 'contact_values', updated_values);
  update public.deal_automation_runs
  set status = 'done', finished_at = now(), locked_until = null, last_error = null, result = apply_deal_automation.result
  where id = p_run_id;
  return result;
end;
$$;

revoke all on function public.claim_deal_automation_runs(uuid[], integer) from public, anon, authenticated;
revoke all on function public.complete_deal_automation_run(uuid, text, text) from public, anon, authenticated;
revoke all on function public.apply_deal_automation(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_deal_automation_runs(uuid[], integer) to service_role;
grant execute on function public.complete_deal_automation_run(uuid, text, text) to service_role;
grant execute on function public.apply_deal_automation(uuid, jsonb) to service_role;

commit;
