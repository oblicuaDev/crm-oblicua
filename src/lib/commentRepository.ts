import { supabase } from './supabase'
import type { Comment } from '../types'

// Comentarios del equipo sobre una actividad de la cronología (tabla
// activity_comments). Se ven si se ve la actividad; edita y elimina solo el autor.

type CommentRow = { id: string; activity_id: string; body: string; created_by: string; created_at: string }
const COLUMNS = 'id,activity_id,body,created_by,created_at'

const fromRow = (row: CommentRow): Comment => ({
  id: row.id, activityId: row.activity_id, authorId: row.created_by, body: row.body, createdAt: row.created_at,
})

/** Comentarios activos de varias actividades, del más antiguo al más reciente. */
export async function loadComments(activityIds: string[]) {
  const comments: Comment[] = []
  for (let start = 0; start < activityIds.length; start += 100) {
    const { data, error } = await supabase.from('activity_comments').select(COLUMNS)
      .in('activity_id', activityIds.slice(start, start + 100)).is('deleted_at', null).order('created_at')
    if (error) throw error
    comments.push(...(data as CommentRow[]).map(fromRow))
  }
  return comments
}

export async function createComment(organizationId: string, activityId: string, body: string) {
  const { data, error } = await supabase.from('activity_comments')
    .insert({ organization_id: organizationId, activity_id: activityId, body: body.trim() }).select(COLUMNS).single()
  if (error) throw error
  return fromRow(data as CommentRow)
}

export async function updateComment(id: string, body: string) {
  const { data, error } = await supabase.from('activity_comments').update({ body: body.trim() }).eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo editar el comentario')
}

export async function deleteComment(id: string, userId: string) {
  const { error, count } = await supabase.from('activity_comments')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', id)
  if (error) throw error
  if (!count) throw new Error('No se pudo eliminar el comentario')
}
