import { supabase } from './supabase'
import type { Activity } from '../types'

type ActivityRow = {
  id: string; activity_type: Activity['type']; contact_id: string | null; company_id: string | null; deal_id: string | null
  body_html: string; created_at: string; created_by: string
  related_type: Activity['relatedType'] | null; related_id: string | null
  title: string | null; occurred_at: string | null; participant_contact_ids: string[]
  call_direction: Activity['callDirection'] | null
}

/** Registro al que pertenece una actividad («Para»). */
export type ActivityTarget = { objectType: 'contact' | 'company' | 'deal'; id: string }

const COLUMNS = 'id,activity_type,contact_id,company_id,deal_id,body_html,created_at,created_by,related_type,related_id,title,occurred_at,participant_contact_ids,call_direction'

function activityFromRow(row: ActivityRow): Activity {
  return {
    id: row.id, type: row.activity_type,
    objectType: row.deal_id ? 'deal' : row.company_id ? 'company' : 'contact', objectId: (row.deal_id ?? row.company_id ?? row.contact_id)!,
    authorId: row.created_by, createdAt: row.created_at, body: row.body_html, html: true,
    relatedType: row.related_type ?? undefined, relatedId: row.related_id ?? undefined,
    title: row.title ?? undefined, occurredAt: row.occurred_at ?? undefined, participantIds: row.participant_contact_ids ?? [],
    callDirection: row.call_direction ?? undefined,
  }
}

/**
 * Una página de la cronología de un registro, de la más reciente a la más
 * antigua: sus actividades y, para un contacto, las reuniones, llamadas y
 * mensajes de WhatsApp en los que participó, además de las actividades de sus
 * negocios asociados (como en HubSpot, una nota del negocio también es del
 * contacto). Sin las actividades que registra la base al asociar o adjuntar:
 * esos datos están en la columna derecha.
 * Pide una fila de más para saber si quedan otras por cargar.
 */
export async function loadTimelinePage(objectType: ActivityTarget['objectType'], objectId: string, offset: number, pageSize: number) {
  const dealIds = objectType === 'contact' ? await contactDealIds(objectId) : []
  const { data, error } = await supabase.from('activities').select(COLUMNS)
    .is('deleted_at', null)
    .not('activity_type', 'in', '(association,attachment)')
    .or([
      `${objectType}_id.eq.${objectId}`,
      ...(objectType === 'contact' ? [`and(activity_type.in.(meeting,call,whatsapp),participant_contact_ids.cs.{${objectId}})`] : []),
      ...(dealIds.length ? [`deal_id.in.(${dealIds.join(',')})`] : []),
    ].join(','))
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + pageSize)
  if (error) throw error
  const rows = (data as ActivityRow[]).map(activityFromRow)
  return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize }
}

/** Negocios asociados (vigentes) a un contacto. */
async function contactDealIds(contactId: string) {
  const { data, error } = await supabase.from('deal_contacts').select('deal_id').eq('contact_id', contactId).is('deleted_at', null)
  if (error) throw error
  return (data as { deal_id: string }[]).map((row) => row.deal_id)
}

/** Fecha de última actividad que calculó la base para un registro. */
export async function loadLastActivity(objectType: ActivityTarget['objectType'], objectId: string) {
  const table = { contact: 'contacts', company: 'companies', deal: 'deals' }[objectType]
  const { data, error } = await supabase.from(table).select('last_activity_at').eq('id', objectId).single()
  if (error) throw error
  return (data as { last_activity_at: string | null }).last_activity_at ?? undefined
}

export async function createNote(organizationId: string, userId: string, target: ActivityTarget, bodyHtml: string) {
  const { data, error } = await supabase.from('activities').insert({
    organization_id: organizationId, created_by: userId, activity_type: 'note',
    [`${target.objectType}_id`]: target.id, body_html: bodyHtml,
  }).select(COLUMNS).single()
  if (error) throw error
  return activityFromRow(data as ActivityRow)
}

export type MeetingInput = { title: string; occurredAt: string; participantIds: string[] }

export async function createMeeting(organizationId: string, userId: string, target: ActivityTarget, meeting: MeetingInput, bodyHtml: string) {
  const { data, error } = await supabase.from('activities').insert({
    organization_id: organizationId, created_by: userId, activity_type: 'meeting',
    [`${target.objectType}_id`]: target.id, body_html: bodyHtml,
    title: meeting.title.trim(), occurred_at: meeting.occurredAt, participant_contact_ids: meeting.participantIds,
  }).select(COLUMNS).single()
  if (error) throw error
  return activityFromRow(data as ActivityRow)
}

/** Llamada o mensaje de WhatsApp: los mismos campos, distinto tipo de actividad. */
export type CallInput = { channel: 'call' | 'whatsapp'; contactId: string; direction: 'inbound' | 'outbound'; occurredAt: string }

export async function createCall(organizationId: string, userId: string, target: ActivityTarget, call: CallInput, bodyHtml: string) {
  const { data, error } = await supabase.from('activities').insert({
    organization_id: organizationId, created_by: userId, activity_type: call.channel,
    [`${target.objectType}_id`]: target.id, body_html: bodyHtml,
    call_direction: call.direction, occurred_at: call.occurredAt, participant_contact_ids: [call.contactId],
  }).select(COLUMNS).single()
  if (error) throw error
  return activityFromRow(data as ActivityRow)
}

/** Cambia el texto de una actividad. Su autor o un administrador de la cuenta (RLS). */
export async function updateActivityBody(activityId: string, bodyHtml: string) {
  const { error, count } = await supabase.from('activities')
    .update({ body_html: bodyHtml }, { count: 'exact' })
    .eq('id', activityId)
  if (error) throw error
  if (!count) throw new Error('Solo el autor o un administrador puede editar esta actividad')
}

/** Borrado lógico: la actividad deja de verse pero queda auditada. Solo el autor puede hacerlo (RLS). */
export async function archiveActivity(activityId: string, userId: string) {
  // Sin RETURNING: la fila archivada ya no cumple la política de lectura.
  const { error, count } = await supabase.from('activities')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' })
    .eq('id', activityId)
  if (error) throw error
  if (!count) throw new Error('Solo el autor puede eliminar esta actividad')
}
