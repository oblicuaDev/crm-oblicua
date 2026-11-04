import { supabase } from './supabase'
import type { AssociableType } from './associationRepository'

/** Notificación dentro del CRM (hoy solo menciones con @ en actividades). */
export type CrmNotification = {
  id: string
  kind: 'mention'
  actorId: string | null
  activityId: string | null
  objectType: AssociableType | null
  objectId: string | null
  excerpt: string
  createdAt: string
  readAt: string | null
}

type Row = {
  id: string; kind: 'mention'; actor_id: string | null; activity_id: string | null
  object_type: AssociableType | null; object_id: string | null; excerpt: string; created_at: string; read_at: string | null
}

/** Las más recientes de quien inició sesión (la RLS solo deja ver las propias). */
export async function loadNotifications(limit = 30): Promise<CrmNotification[]> {
  const { data, error } = await supabase.from('notifications')
    .select('id,kind,actor_id,activity_id,object_type,object_id,excerpt,created_at,read_at')
    .order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data as Row[]).map((row) => ({
    id: row.id, kind: row.kind, actorId: row.actor_id, activityId: row.activity_id, objectType: row.object_type,
    objectId: row.object_id, excerpt: row.excerpt, createdAt: row.created_at, readAt: row.read_at,
  }))
}

export async function countUnreadNotifications(): Promise<number> {
  const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
  if (error) throw error
  return count ?? 0
}

/** Marca como leídas las indicadas, o todas si no se indican. */
export async function markNotificationsRead(ids?: string[]) {
  let query = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  if (ids) query = query.in('id', ids)
  const { error } = await query
  if (error) throw error
}
