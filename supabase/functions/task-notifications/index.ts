// Envía los avisos de tareas que esperan en public.task_notifications
// (migración 20261108090000_task_notifications.sql):
//   assigned  te asignaron una tarea (lo encola el trigger de task_assignees)
//   due_soon  una tarea tuya vence pronto (lo encola pg_cron cada 5 minutos)
//   day_before  mañana tienes una cita: recordatorio un día antes (pg_cron; migración 20261202120000)
//
// La llama la base (trigger y pg_cron vía pg_net) sin sesión de usuario: se
// despliega con verify_jwt = false y exige el secreto TASK_NOTIFICATIONS_SECRET
// en el encabezado x-notifications-secret. Cada aviso se reserva con SKIP LOCKED
// (claim_task_notifications), se comprueba que siga aplicando y se envía con la
// plantilla base de correos; si falla, la base lo reintenta en una pasada posterior.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import type { EmailContent } from '../_shared/emailTemplate.ts'
import { sendTemplatedEmail } from '../_shared/mailer.ts'
import { sameSecret } from '../_shared/webhook.ts'

type Notification = {
  id: string
  task_id: string
  user_id: string
  kind: 'assigned' | 'due_soon' | 'day_before'
  actor_id: string | null
  due_at: string | null
  recipient_email: string
}
type TaskRow = { id: string; title: string; description: string | null; due_at: string | null; status: 'todo' | 'done'; deleted_at: string | null; task_type_id: string }
type AssigneeRow = { task_id: string; user_id: string; is_completed: boolean }
type ProfileRow = { id: string; first_name: string; last_name: string; deleted_at: string | null }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

/** Dirección del CRM para el botón «Ver tarea» (APP_URL o el primer origen de APP_ORIGINS). */
const appUrl = () => (Deno.env.get('APP_URL') ?? env('APP_ORIGINS').split(',')[0]).trim().replace(/\/$/, '')

/** Fecha y hora en la zona de la cuenta (por defecto Colombia). */
function formatWhen(iso: string) {
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'full', timeStyle: 'short', timeZone: Deno.env.get('APP_TIME_ZONE') ?? 'America/Bogota',
  }).format(new Date(iso))
}

/** «en 45 minutos», «en 1 hora». */
function untilLabel(iso: string) {
  const minutes = Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60000))
  if (minutes < 60) return `en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`
  const hours = Math.round(minutes / 60)
  return `en ${hours} ${hours === 1 ? 'hora' : 'horas'}`
}

const fullName = (profile?: ProfileRow) => (profile ? `${profile.first_name} ${profile.last_name}`.trim() : 'Un compañero')

function emailFor(notification: Notification, task: TaskRow, recipient: ProfileRow, actor: ProfileRow | undefined, typeName: string | undefined) {
  const url = `${appUrl()}/tasks?task=${task.id}`
  const details = [
    { label: 'Tarea', value: task.title },
    ...(typeName ? [{ label: 'Tipo', value: typeName }] : []),
    { label: 'Vence', value: task.due_at ? formatWhen(task.due_at) : 'Sin fecha de vencimiento' },
  ]
  const description = task.description?.trim() ? [task.description.trim().slice(0, 1000)] : []
  if (notification.kind === 'assigned') {
    const subject = `Nueva tarea asignada: ${task.title}`.slice(0, 200)
    const content: EmailContent = {
      title: 'Te asignaron una tarea',
      preheader: `${fullName(actor)} te asignó «${task.title}».`.slice(0, 200),
      paragraphs: [`Hola ${recipient.first_name},`, `${fullName(actor)} te asignó la tarea «${task.title}».`, ...description,
        'Cuando termines tu parte, márcala como completada en el CRM.'],
      details,
      action: { label: 'Ver tarea', url },
    }
    return { subject, content }
  }
  if (notification.kind === 'day_before') {
    const subject = `Recordatorio: cita mañana · ${task.title}`.slice(0, 200)
    const content: EmailContent = {
      title: 'Tienes una cita mañana',
      preheader: `«${task.title}» es el ${formatWhen(task.due_at!)}.`.slice(0, 200),
      paragraphs: [`Hola ${recipient.first_name},`, `Mañana tienes la cita «${task.title}» (${formatWhen(task.due_at!)}).`, ...description,
        'Es un buen momento para contactar al cliente y confirmar o recordarle su asistencia.'],
      details,
      action: { label: 'Ver tarea', url },
    }
    return { subject, content }
  }
  const subject = `Tarea por vencer: ${task.title}`.slice(0, 200)
  const content: EmailContent = {
    title: 'Una tarea está por vencer',
    preheader: `«${task.title}» vence ${untilLabel(task.due_at!)}.`.slice(0, 200),
    paragraphs: [`Hola ${recipient.first_name},`, `La tarea «${task.title}» vence ${untilLabel(task.due_at!)} y tu parte sigue pendiente.`, ...description,
      'Si ya la terminaste, márcala como completada en el CRM para que no te lleguen más avisos.'],
    details,
    action: { label: 'Ver tarea', url },
  }
  return { subject, content }
}

/** Motivo para no enviar un aviso que ya no aplica (o null si sigue vigente). */
function staleReason(notification: Notification, task: TaskRow | undefined, assignee: AssigneeRow | undefined, recipient: ProfileRow | undefined) {
  if (!task || task.deleted_at) return 'La tarea fue eliminada'
  if (!assignee) return 'El usuario ya no es responsable'
  if (!recipient || recipient.deleted_at) return 'El usuario ya no está activo'
  if (notification.kind === 'due_soon' || notification.kind === 'day_before') {
    if (task.status === 'done' || assignee.is_completed) return 'La parte ya está completada'
    if (!task.due_at || new Date(task.due_at).getTime() !== new Date(notification.due_at!).getTime()) return 'La tarea se reprogramó'
    if (new Date(task.due_at).getTime() < Date.now()) return 'La tarea ya venció'
  }
  return null
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })
  if (!sameSecret(request.headers.get('x-notifications-secret') ?? '', env('TASK_NOTIFICATIONS_SECRET'))) {
    return json(401, { error: 'No autorizado' })
  }

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const result = { sent: 0, skipped: 0, failed: 0 }
  // Por tandas hasta vaciar la bandeja (con un tope por ejecución).
  for (let batch = 0; batch < 5; batch++) {
    const { data: claimed, error } = await admin.rpc('claim_task_notifications', { p_limit: 20 })
    if (error) {
      console.error('task-notifications: reservar', error.message)
      return json(500, { error: 'No se pudieron leer los avisos' })
    }
    const notifications = (claimed ?? []) as Notification[]
    if (!notifications.length) break

    // Todo lo que necesitan los correos de la tanda, en cuatro consultas.
    const taskIds = [...new Set(notifications.map((n) => n.task_id))]
    const userIds = [...new Set(notifications.flatMap((n) => [n.user_id, ...(n.actor_id ? [n.actor_id] : [])]))]
    const [tasks, assignees, profiles] = await Promise.all([
      admin.from('tasks').select('id,title,description,due_at,status,deleted_at,task_type_id').in('id', taskIds),
      admin.from('task_assignees').select('task_id,user_id,is_completed').in('task_id', taskIds).is('deleted_at', null),
      admin.from('profiles').select('id,first_name,last_name,deleted_at').in('id', userIds),
    ])
    const loadError = tasks.error ?? assignees.error ?? profiles.error
    if (loadError) {
      // Se sueltan como fallidos para reintentarlos en la próxima pasada.
      for (const n of notifications) await admin.rpc('complete_task_notification', { p_id: n.id, p_status: 'failed', p_error: loadError.message })
      return json(500, { error: 'No se pudieron leer las tareas' })
    }
    const taskById = new Map((tasks.data as TaskRow[]).map((t) => [t.id, t]))
    const profileById = new Map((profiles.data as ProfileRow[]).map((p) => [p.id, p]))
    const typeIds = [...new Set((tasks.data as TaskRow[]).map((t) => t.task_type_id))]
    const { data: types } = await admin.from('task_types').select('id,name').in('id', typeIds)
    const typeName = new Map(((types ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]))

    for (const notification of notifications) {
      const task = taskById.get(notification.task_id)
      const assignee = (assignees.data as AssigneeRow[]).find((a) => a.task_id === notification.task_id && a.user_id === notification.user_id)
      const recipient = profileById.get(notification.user_id)
      const reason = staleReason(notification, task, assignee, recipient)
      if (reason) {
        await admin.rpc('complete_task_notification', { p_id: notification.id, p_status: 'skipped', p_error: reason })
        result.skipped++
        continue
      }
      try {
        const { subject, content } = emailFor(notification, task!, recipient!, notification.actor_id ? profileById.get(notification.actor_id) : undefined, typeName.get(task!.task_type_id))
        await sendTemplatedEmail({ to: [notification.recipient_email], subject, content })
        await admin.rpc('complete_task_notification', { p_id: notification.id, p_status: 'sent' })
        result.sent++
      } catch (cause) {
        // Solo el motivo técnico, nunca credenciales.
        const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Error SMTP'
        await admin.rpc('complete_task_notification', { p_id: notification.id, p_status: 'failed', p_error: message })
        result.failed++
      }
    }
  }
  return json(200, result)
})
