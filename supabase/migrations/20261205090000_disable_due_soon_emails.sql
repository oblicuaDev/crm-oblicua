begin;

-- ─── Sin correos de «Tarea por vencer» ────────────────────────────────────────
-- En operaciones grandes el aviso de 1 hora antes del vencimiento (due_soon)
-- genera un volumen de correos difícil de manejar para el sistema y el usuario.
-- El trabajo de cada 5 minutos deja de encolarlos; siguen el aviso de tarea
-- asignada (trigger de task_assignees) y el recordatorio de citas un día antes.
-- enqueue_task_due_reminders se conserva, sin uso, por si se vuelve a activar.
select cron.schedule(
  'task-notifications',
  '*/5 * * * *',
  $$select oblicua_private.enqueue_appointment_reminders(); select oblicua_private.request_task_notifications();$$
);

-- Los que quedaron en la bandeja sin enviar no salen.
update public.task_notifications
set status = 'skipped', last_error = 'Avisos de vencimiento desactivados', locked_until = null
where kind = 'due_soon' and status in ('pending', 'failed', 'sending');

commit;
