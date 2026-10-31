begin;

-- ─── apply_deal_automation: variable del resultado ───────────────────────────
-- La versión de 20261110090000 guardaba el resultado con
-- `result = apply_deal_automation.result`. En PL/pgSQL el nombre de la función
-- solo califica los parámetros y variables especiales (FOUND); las variables
-- del DECLARE no, así que Postgres lo leía como la columna result de una tabla
-- «apply_deal_automation» y toda ejecución fallaba al final («missing
-- FROM-clause entry»), deshaciendo lo aplicado. La variable pasa a v_result
-- (ya no choca con la columna result) y el resto queda igual.
create or replace function public.apply_deal_automation(p_run_id uuid, p_plan jsonb)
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
  v_result jsonb;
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

  v_result := jsonb_build_object('task_id', v_task_id, 'deal_id', v_deal_id, 'contact_values', updated_values);
  update public.deal_automation_runs
  set status = 'done', finished_at = now(), locked_until = null, last_error = null, result = v_result
  where id = p_run_id;
  return v_result;
end;
$$;
-- create or replace conserva los permisos; se repiten por claridad.
revoke all on function public.apply_deal_automation(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_deal_automation(uuid, jsonb) to service_role;

commit;
