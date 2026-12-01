begin;
-- Las peticiones de pg_net solo salen tras el commit: con el rollback final no se envía nada.
-- La base puede tener tareas y avisos reales: cada comprobación se limita a la cuenta de prueba
-- (qa.n_org). Las funciones recorren todas las cuentas, como lo hace el cron.
select set_config('qa.n_1', gen_random_uuid()::text, true);
select set_config('qa.n_2', gen_random_uuid()::text, true);
select set_config('qa.n_3', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.n_1')::uuid, current_setting('qa.n_1') || '@example.invalid', '{"first_name":"Aviso","last_name":"Uno","job_title":"Ventas","organization_name":"QA Avisos 1","organization_nit":"999990000002101"}'),
  (current_setting('qa.n_2')::uuid, current_setting('qa.n_2') || '@example.invalid', '{"first_name":"Aviso","last_name":"Dos","job_title":"Ventas","organization_name":"QA Avisos 2","organization_nit":"999990000002102"}'),
  (current_setting('qa.n_3')::uuid, current_setting('qa.n_3') || '@example.invalid', '{"first_name":"Aviso","last_name":"Tres","job_title":"Ventas","organization_name":"QA Avisos 3","organization_nit":"999990000002103"}');
select set_config('qa.n_org', (select organization_id::text from public.profiles where id = current_setting('qa.n_1')::uuid), true);
update public.profiles set organization_id = current_setting('qa.n_org')::uuid, role = 'sales'
where id in (current_setting('qa.n_2')::uuid, current_setting('qa.n_3')::uuid);

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.n_1'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.tasks(organization_id, title, task_type_id, due_at, created_by)
select current_setting('qa.n_org')::uuid, t.title, (select id from public.task_types where system_key = 'call'), t.due, current_setting('qa.n_1')::uuid
from (values ('Vence pronto', now() + interval '30 minutes'), ('Vence mañana', now() + interval '1 day'), ('Sin fecha', null::timestamptz)) as t(title, due);
-- 1 se asigna a sí mismo (sin aviso) y asigna a 2 y 3 en la misma sentencia.
insert into public.task_assignees(organization_id, task_id, user_id, created_by)
select current_setting('qa.n_org')::uuid, t.id, u.id, current_setting('qa.n_1')::uuid
from public.tasks t, (values (current_setting('qa.n_1')::uuid), (current_setting('qa.n_2')::uuid), (current_setting('qa.n_3')::uuid)) as u(id)
where t.title in ('Vence pronto', 'Vence mañana');
reset role;

do $$
begin
  -- Asignación: un aviso por responsable distinto de quien asigna, con su correo.
  if (select count(*) from public.task_notifications where kind = 'assigned' and organization_id = current_setting('qa.n_org')::uuid) <> 4 then
    raise exception 'Se esperaban 4 avisos de asignación (2 tareas × 2 usuarios)';
  end if;
  if exists (select 1 from public.task_notifications where kind = 'assigned' and organization_id = current_setting('qa.n_org')::uuid
      and user_id = current_setting('qa.n_1')::uuid) then
    raise exception 'Se avisó a quien se asignó a sí mismo';
  end if;
  if exists (select 1 from public.task_notifications n join auth.users u on u.id = n.user_id
      where n.organization_id = current_setting('qa.n_org')::uuid and n.kind = 'assigned'
        and (n.recipient_email <> u.email or n.actor_id <> current_setting('qa.n_1')::uuid)) then
    raise exception 'Correo o autor del aviso incorrectos';
  end if;
end;
$$;

-- 2 completa su parte de la que vence pronto: no recibe aviso de vencimiento.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.n_2'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.task_assignees set is_completed = true
where task_id = (select id from public.tasks where title = 'Vence pronto' and organization_id = current_setting('qa.n_org')::uuid)
  and user_id = current_setting('qa.n_2')::uuid;
reset role;

-- Avisos de vencimiento de la cuenta de prueba.
create function pg_temp.due_soon_count() returns bigint language sql as $$
  select count(*) from public.task_notifications
  where kind = 'due_soon' and organization_id = current_setting('qa.n_org')::uuid
$$;

do $$
declare
  before bigint;
begin
  before := pg_temp.due_soon_count();
  perform oblicua_private.enqueue_task_due_reminders();
  -- Solo «Vence pronto» (dentro de la hora) y solo 1 y 3 (2 ya completó su parte).
  if pg_temp.due_soon_count() - before <> 2 then
    raise exception 'Se esperaban 2 avisos de vencimiento y hubo %', pg_temp.due_soon_count() - before;
  end if;
  if exists (select 1 from public.task_notifications n join public.tasks t on t.id = n.task_id
      where n.organization_id = current_setting('qa.n_org')::uuid and n.kind = 'due_soon'
        and (t.title <> 'Vence pronto' or n.user_id = current_setting('qa.n_2')::uuid)) then
    raise exception 'Aviso de vencimiento para quien no corresponde';
  end if;
  -- El cron corre cada 5 minutos: la misma fecha nunca se avisa dos veces.
  before := pg_temp.due_soon_count();
  perform oblicua_private.enqueue_task_due_reminders();
  if pg_temp.due_soon_count() <> before then raise exception 'Se repitió el aviso de vencimiento'; end if;
  -- Reprogramar dentro de la ventana genera un aviso nuevo para la nueva fecha.
  update public.tasks set due_at = now() + interval '45 minutes'
  where title = 'Vence pronto' and organization_id = current_setting('qa.n_org')::uuid;
  before := pg_temp.due_soon_count();
  perform oblicua_private.enqueue_task_due_reminders();
  if pg_temp.due_soon_count() - before <> 2 then raise exception 'La nueva fecha no generó avisos'; end if;
  -- Ventana más amplia: incluye la de mañana (para 1, 2 y 3, que no la completaron).
  before := pg_temp.due_soon_count();
  perform oblicua_private.enqueue_task_due_reminders(interval '2 days');
  if pg_temp.due_soon_count() - before <> 3 then
    raise exception 'La ventana configurable no funcionó: se esperaban 3 avisos y hubo %', pg_temp.due_soon_count() - before;
  end if;
end;
$$;

-- Reserva: dos ejecuciones no reciben el mismo aviso; cerrar como fallido programa el reintento.
-- Puede haber avisos reales pendientes: se reserva en tandas hasta vaciar la bandeja y se
-- comprueba que cada aviso de prueba salga exactamente una vez.
set local role service_role;
do $$
declare
  first_batch uuid[];
  batch uuid[];
  claimed uuid[] := '{}';
  ours uuid[] := (select array_agg(id) from public.task_notifications where organization_id = current_setting('qa.n_org')::uuid);
begin
  select array_agg(id) into first_batch from public.claim_task_notifications(5);
  if cardinality(first_batch) <> 5 then raise exception 'La primera tanda no reservó 5 avisos'; end if;
  claimed := first_batch;
  loop
    select array_agg(id) into batch from public.claim_task_notifications(100);
    exit when batch is null;
    if batch && claimed then raise exception 'La reserva entregó un aviso dos veces'; end if;
    claimed := claimed || batch;
  end loop;
  if not (claimed @> ours) then raise exception 'Quedaron avisos de prueba sin reservar'; end if;
  if (select count(*) from unnest(claimed) as c(id) where c.id = any (ours)) <> cardinality(ours) then
    raise exception 'Un aviso de prueba se reservó más de una vez';
  end if;
  if exists (select 1 from public.claim_task_notifications(100)) then raise exception 'Se reservó un aviso ya reservado'; end if;
  -- Para cerrar se usan avisos de prueba.
  first_batch := ours;
  perform public.complete_task_notification(first_batch[1], 'sent');
  perform public.complete_task_notification(first_batch[2], 'failed', 'SMTP caído');
  perform public.complete_task_notification(first_batch[3], 'skipped', 'La tarea fue eliminada');
  if (select status from public.task_notifications where id = first_batch[1]) <> 'sent'
    or (select sent_at from public.task_notifications where id = first_batch[1]) is null then
    raise exception 'No quedó como enviado';
  end if;
  if (select next_attempt_at from public.task_notifications where id = first_batch[2]) <= now() then
    raise exception 'El fallido no programó el reintento';
  end if;
  -- Un enviado no se vuelve a reservar ni a cerrar.
  perform public.complete_task_notification(first_batch[1], 'failed', 'x');
  if (select status from public.task_notifications where id = first_batch[1]) <> 'sent' then raise exception 'Se reabrió un aviso enviado'; end if;
  -- service_role no escribe la bandeja directamente: solo a través de las funciones.
  begin
    update public.task_notifications set status = 'pending';
    raise exception 'service_role editó la bandeja';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- El cliente no ve la bandeja ni puede reservar avisos.
set local role authenticated;
do $$
begin
  begin
    perform 1 from public.task_notifications;
    raise exception 'El cliente leyó la bandeja';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.claim_task_notifications(1);
    raise exception 'El cliente reservó avisos';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- El trabajo de pg_cron quedó programado cada 5 minutos.
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'task-notifications' and schedule = '*/5 * * * *') then
    raise exception 'Falta el trabajo de pg_cron';
  end if;
  -- Los correos de «Tarea por vencer» están desactivados (20261205090000).
  if exists (select 1 from cron.job where jobname = 'task-notifications' and command like '%enqueue_task_due_reminders%') then
    raise exception 'El cron sigue encolando avisos de vencimiento';
  end if;
end;
$$;
select 'PASS: avisos de asignación y de vencimiento, sin repetir, con reserva y reintentos; el cron no encola vencimientos' as result;
rollback;
