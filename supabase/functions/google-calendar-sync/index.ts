// Lleva una tarea al Google Calendar de cada responsable con la cuenta conectada.
// La llama la base (pg_net) tras crear o editar una tarea y al asignar
// responsables (migración 20261105090000_google_calendar_sync.sql); no hay
// sesión de usuario, así que se despliega con verify_jwt = false y exige el
// secreto compartido GOOGLE_CALENDAR_SYNC_SECRET en el encabezado x-sync-secret.
//
// Payload: { type, table: 'tasks', record: { id, title, description, due_at, updated_at, deleted_at } }
// El evento dura una hora desde due_at.
//
// Concurrencia: varias peticiones de la misma tarea pueden llegar a la vez
// (pg_net no espera ni ordena). Por cada responsable se toma un bloqueo en
// task_calendar_events (claim_task_calendar_event): si otra ejecución lo tiene,
// esta solo deja la marca `dirty` y termina, y la que tiene el bloqueo repite
// con la tarea leída de la base (siempre la versión más reciente). En Google, el
// evento se busca por la propiedad privada oblicuaTaskId: se conserva uno solo,
// se actualiza (PATCH) o se crea (POST), y cualquier duplicado se borra.
import {
  GoogleCalendarNotConnectedError, allowedOrigins, env, getValidAccessToken, json, serviceClient,
} from '../_shared/googleOAuth.ts'
import { sameSecret } from '../_shared/webhook.ts'

type TaskRecord = {
  id?: string
  title?: string
  description?: string | null
  due_at?: string | null
  updated_at?: string
  deleted_at?: string | null
}

const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const EVENT_DURATION_MS = 60 * 60 * 1000

/** Llamada a la API de Calendar con el token del usuario. */
function google(token: string, method: string, url: string, body?: unknown) {
  return fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

type FreshTask = { title: string; description: string | null; due_at: string | null; updated_at: string; deleted_at: string | null }
type Claim = { id: string | null; google_event_id: string | null; synced_task_updated_at: string | null; acquired: boolean }
type Admin = ReturnType<typeof serviceClient>

/** Rondas máximas si siguen llegando cambios mientras se sincroniza. */
const MAX_ROUNDS = 3

function eventFor(taskId: string, task: FreshTask) {
  const start = new Date(task.due_at!)
  return {
    summary: task.title,
    description: task.description ?? '',
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + EVENT_DURATION_MS).toISOString() },
    // Enlace de vuelta a la ficha de la tarea en el CRM.
    source: { title: 'Oblicua CRM', url: `${allowedOrigins()[0]}/tasks?task=${taskId}` },
    // Llave para encontrar el evento en Google aunque su id no se haya guardado.
    extendedProperties: { private: { oblicuaTaskId: taskId } },
  }
}

/**
 * Deja exactamente un evento de la tarea en el calendario del usuario con el
 * contenido actual: conserva el conocido (o el primero que encuentre), borra
 * los demás, lo actualiza y, si no hay ninguno, lo crea.
 */
async function upsertEvent(token: string, taskId: string, knownId: string | null, event: ReturnType<typeof eventFor>) {
  const search = new URLSearchParams({ privateExtendedProperty: `oblicuaTaskId=${taskId}`, showDeleted: 'false', maxResults: '50', fields: 'items(id)' })
  const found = await google(token, 'GET', `${EVENTS_URL}?${search}`)
  if (!found.ok) throw new Error(`GET ${found.status}`)
  const ids = ((await found.json()) as { items?: { id: string }[] }).items?.map((item) => item.id) ?? []
  const keep = knownId && ids.includes(knownId) ? knownId : ids[0]
  for (const duplicate of ids.filter((eventId) => eventId !== keep)) {
    const removed = await google(token, 'DELETE', `${EVENTS_URL}/${encodeURIComponent(duplicate)}`)
    if (!removed.ok && removed.status !== 404 && removed.status !== 410) console.error('google-calendar-sync: no se borró un duplicado', removed.status)
  }
  if (keep) {
    const patched = await google(token, 'PATCH', `${EVENTS_URL}/${encodeURIComponent(keep)}`, event)
    if (patched.ok) return { eventId: keep, created: false }
    // Borrado en Google entre la búsqueda y el PATCH: se crea de nuevo.
    if (patched.status !== 404 && patched.status !== 410) throw new Error(`PATCH ${patched.status}`)
  }
  const created = await google(token, 'POST', EVENTS_URL, event)
  if (!created.ok) throw new Error(`POST ${created.status}`)
  return { eventId: ((await created.json()) as { id: string }).id, created: true }
}

async function loadTask(admin: Admin, taskId: string) {
  const { data, error } = await admin.from('tasks').select('title,description,due_at,updated_at,deleted_at').eq('id', taskId).maybeSingle()
  if (error) throw error
  return data as FreshTask | null
}

/** Sincroniza el evento de un responsable mientras tiene el bloqueo; repite si llegaron cambios. */
async function syncForUser(admin: Admin, token: string, taskId: string, claim: Claim): Promise<'created' | 'updated' | 'skipped'> {
  let eventId = claim.google_event_id
  let synced = claim.synced_task_updated_at
  let outcome: 'created' | 'updated' | 'skipped' = 'skipped'
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const task = await loadTask(admin, taskId)
      // Sin fecha, archivada o ya sincronizada en esta versión: no hay nada que enviar.
      const current = Boolean(eventId && synced && task && new Date(synced) >= new Date(task.updated_at))
      if (task && task.due_at && !task.deleted_at && !current) {
        const result = await upsertEvent(token, taskId, eventId, eventFor(taskId, task))
        eventId = result.eventId
        synced = task.updated_at
        if (result.created || outcome === 'skipped') outcome = result.created ? 'created' : 'updated'
      }
      const { data: released, error } = await admin.rpc('release_task_calendar_event', {
        p_id: claim.id, p_google_event_id: eventId, p_synced_task_updated_at: synced,
      })
      if (error) throw error
      if (released) return outcome
      // Llegó otro cambio mientras se sincronizaba: otra ronda con la tarea actual.
    }
  } catch (cause) {
    await admin.rpc('abandon_task_calendar_event', { p_id: claim.id })
    throw cause
  }
  // Siguen llegando cambios: se suelta el bloqueo y la próxima petición continúa.
  await admin.rpc('abandon_task_calendar_event', { p_id: claim.id })
  return outcome
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })
  if (!sameSecret(request.headers.get('x-sync-secret') ?? '', env('GOOGLE_CALENDAR_SYNC_SECRET'))) {
    return json(401, { error: 'No autorizado' })
  }

  let record: TaskRecord
  try { record = ((await request.json()) as { record?: TaskRecord }).record ?? {} } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  // El payload decide si hay algo que agendar; el contenido del evento se lee de la base
  // al sincronizar, para no enviar una versión vieja si las peticiones llegan desordenadas.
  const { id, due_at: dueAt } = record
  if (!id) return json(400, { error: 'Falta el id de la tarea' })
  // Sin fecha no hay nada que agendar; una tarea archivada no se agenda.
  if (!dueAt) return json(200, { skipped: 'sin fecha de vencimiento' })
  if (record.deleted_at) return json(200, { skipped: 'tarea archivada' })
  if (Number.isNaN(new Date(dueAt).getTime())) return json(400, { error: 'Fecha de vencimiento inválida' })

  const admin = serviceClient()
  const { data: assignees, error } = await admin.from('task_assignees')
    .select('user_id').eq('task_id', id).is('deleted_at', null)
  if (error) {
    console.error('google-calendar-sync: responsables', error.message)
    return json(500, { error: 'No se pudieron leer los responsables' })
  }

  const result = { created: 0, updated: 0, skipped: 0, queued: 0, notConnected: 0, failed: 0 }
  for (const { user_id: userId } of assignees ?? []) {
    try {
      // Primero el token: sin Google conectado no se toma bloqueo ni se crea fila.
      const token = await getValidAccessToken(userId)
      const { data: claim, error: claimError } = await admin.rpc('claim_task_calendar_event', { p_task: id, p_user: userId }).single()
      if (claimError) throw claimError
      // Otra ejecución trabaja este evento: queda marcado y ella repetirá con los cambios.
      if (!(claim as Claim).acquired) { result.queued++; continue }
      result[await syncForUser(admin, token, id, claim as Claim)]++
    } catch (cause) {
      // Sin Google Calendar conectado: se ignora y se sigue con el siguiente responsable.
      if (cause instanceof GoogleCalendarNotConnectedError) { result.notConnected++; continue }
      // Solo el motivo técnico en los registros, nunca tokens.
      console.error('google-calendar-sync', id, userId, cause instanceof Error ? cause.message : cause)
      result.failed++
    }
  }
  return json(200, result)
})
