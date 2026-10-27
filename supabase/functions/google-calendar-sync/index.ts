// Lleva una tarea al Google Calendar de cada responsable con la cuenta conectada.
// La llama la base (pg_net) tras crear o editar una tarea y al asignar
// responsables (migración 20261105090000_google_calendar_sync.sql); no hay
// sesión de usuario, así que se despliega con verify_jwt = false y exige el
// secreto compartido GOOGLE_CALENDAR_SYNC_SECRET en el encabezado x-sync-secret.
//
// Payload: { type, table: 'tasks', record: { id, title, description, due_at, updated_at, deleted_at } }
// El evento dura una hora desde due_at. La primera vez se crea (POST) y después
// se actualiza (PATCH) el mismo evento, guardado en task_calendar_events.
import {
  GoogleCalendarNotConnectedError, allowedOrigins, env, getValidAccessToken, json, serviceClient,
} from '../_shared/googleOAuth.ts'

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

/** Comparación en tiempo constante del secreto compartido. */
function sameSecret(received: string, expected: string) {
  const a = new TextEncoder().encode(received)
  const b = new TextEncoder().encode(expected)
  let difference = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return difference === 0
}

/** Llamada a la API de Calendar con el token del usuario. */
function google(token: string, method: string, url: string, body?: unknown) {
  return fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })
  if (!sameSecret(request.headers.get('x-sync-secret') ?? '', env('GOOGLE_CALENDAR_SYNC_SECRET'))) {
    return json(401, { error: 'No autorizado' })
  }

  let record: TaskRecord
  try { record = ((await request.json()) as { record?: TaskRecord }).record ?? {} } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  const { id, title, description, due_at: dueAt } = record
  if (!id || !title) return json(400, { error: 'Falta el id o el título de la tarea' })
  // Sin fecha no hay nada que agendar; una tarea archivada no se agenda.
  if (!dueAt) return json(200, { skipped: 'sin fecha de vencimiento' })
  if (record.deleted_at) return json(200, { skipped: 'tarea archivada' })
  const start = new Date(dueAt)
  if (Number.isNaN(start.getTime())) return json(400, { error: 'Fecha de vencimiento inválida' })
  const updatedAt = record.updated_at ?? new Date().toISOString()

  const event = {
    summary: title,
    description: description ?? '',
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + EVENT_DURATION_MS).toISOString() },
    // Enlace de vuelta a la ficha de la tarea en el CRM.
    source: { title: 'Oblicua CRM', url: `${allowedOrigins()[0]}/tasks?task=${id}` },
    extendedProperties: { private: { oblicuaTaskId: id } },
  }

  const admin = serviceClient()
  const { data: assignees, error } = await admin.from('task_assignees')
    .select('user_id,organization_id').eq('task_id', id).is('deleted_at', null)
  if (error) {
    console.error('google-calendar-sync: responsables', error.message)
    return json(500, { error: 'No se pudieron leer los responsables' })
  }

  const result = { created: 0, updated: 0, skipped: 0, notConnected: 0, failed: 0 }
  for (const { user_id: userId, organization_id: organizationId } of assignees ?? []) {
    try {
      const token = await getValidAccessToken(userId)
      const { data: synced } = await admin.from('task_calendar_events')
        .select('id,google_event_id,synced_task_updated_at').eq('task_id', id).eq('user_id', userId).maybeSingle()
      // Un payload más viejo que la última sincronización (pg_net no garantiza el orden) no pisa el evento.
      if (synced && new Date(synced.synced_task_updated_at) >= new Date(updatedAt)) { result.skipped++; continue }

      if (synced) {
        const response = await google(token, 'PATCH', `${EVENTS_URL}/${encodeURIComponent(synced.google_event_id)}`, event)
        if (response.ok) {
          await admin.from('task_calendar_events').update({ synced_task_updated_at: updatedAt }).eq('id', synced.id)
          result.updated++
          continue
        }
        // El usuario borró el evento en Google: se crea de nuevo.
        if (response.status !== 404 && response.status !== 410) throw new Error(`PATCH ${response.status}`)
      }

      const response = await google(token, 'POST', EVENTS_URL, event)
      if (!response.ok) throw new Error(`POST ${response.status}`)
      const created = await response.json() as { id: string }
      const { error: saveError } = synced
        ? await admin.from('task_calendar_events').update({ google_event_id: created.id, synced_task_updated_at: updatedAt }).eq('id', synced.id)
        : await admin.from('task_calendar_events').insert({
          organization_id: organizationId, task_id: id, user_id: userId, google_event_id: created.id, synced_task_updated_at: updatedAt,
        })
      // Otra ejecución simultánea ya creó el evento de este usuario: se borra el duplicado.
      if (saveError?.code === '23505') {
        await google(token, 'DELETE', `${EVENTS_URL}/${encodeURIComponent(created.id)}`)
        result.skipped++
        continue
      }
      if (saveError) throw saveError
      result.created++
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
