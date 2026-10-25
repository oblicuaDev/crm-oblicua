import { supabase } from './supabase'
import type { Activity } from '../types'

type ActivityRow = {
  id: string; activity_type: Activity['type']; contact_id: string | null; company_id: string | null; deal_id: string | null
  body_html: string; created_at: string; created_by: string
  related_type: Activity['relatedType'] | null; related_id: string | null
}

/** Registro al que pertenece una actividad («Para»). */
export type ActivityTarget = { objectType: 'contact' | 'company' | 'deal'; id: string }

const COLUMNS = 'id,activity_type,contact_id,company_id,deal_id,body_html,created_at,created_by,related_type,related_id'

function activityFromRow(row: ActivityRow): Activity {
  return {
    id: row.id, type: row.activity_type,
    objectType: row.deal_id ? 'deal' : row.company_id ? 'company' : 'contact', objectId: (row.deal_id ?? row.company_id ?? row.contact_id)!,
    authorId: row.created_by, createdAt: row.created_at, body: row.body_html, html: true,
    relatedType: row.related_type ?? undefined, relatedId: row.related_id ?? undefined,
  }
}

export async function loadActivities(organizationId: string) {
  const { data, error } = await supabase.from('activities').select(COLUMNS)
    .eq('organization_id', organizationId).is('deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as ActivityRow[]).map(activityFromRow)
}

export async function createNote(organizationId: string, userId: string, target: ActivityTarget, bodyHtml: string) {
  const { data, error } = await supabase.from('activities').insert({
    organization_id: organizationId, created_by: userId, activity_type: 'note',
    [`${target.objectType}_id`]: target.id, body_html: bodyHtml,
  }).select(COLUMNS).single()
  if (error) throw error
  return activityFromRow(data as ActivityRow)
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
