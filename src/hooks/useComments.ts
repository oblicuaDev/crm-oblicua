import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { useCrm } from '../context/CrmContext'
import { createComment, deleteComment, loadComments, updateComment } from '../lib/commentRepository'
import type { Comment } from '../types'

/**
 * Comentarios de las actividades visibles de una cronología, en una sola consulta
 * (no una por actividad). Al cargar más actividades se piden de nuevo.
 */
export function useActivityComments(activityIds: string[]) {
  const { organization } = useAuth()
  const { currentUser } = useCrm()
  const signature = activityIds.join(',')
  const [state, setState] = useState<{ signature: string; comments: Comment[] }>({ signature: '', comments: [] })
  useEffect(() => {
    if (!signature) return
    let cancelled = false
    loadComments(signature.split(','))
      .then((comments) => { if (!cancelled) setState({ signature, comments }) })
      .catch(() => { if (!cancelled) setState({ signature, comments: [] }) })
    return () => { cancelled = true }
  }, [signature])

  const commentsFor = useCallback((activityId: string) => state.comments.filter((comment) => comment.activityId === activityId), [state.comments])

  const add = useCallback(async (activityId: string, body: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createComment(organization.id, activityId, body)
    setState((prev) => ({ ...prev, comments: [...prev.comments, created] }))
  }, [organization])

  const edit = useCallback(async (id: string, body: string) => {
    await updateComment(id, body)
    setState((prev) => ({ ...prev, comments: prev.comments.map((comment) => (comment.id === id ? { ...comment, body: body.trim() } : comment)) }))
  }, [])

  const remove = useCallback(async (id: string) => {
    await deleteComment(id, currentUser.id)
    setState((prev) => ({ ...prev, comments: prev.comments.filter((comment) => comment.id !== id) }))
  }, [currentUser.id])

  return { commentsFor, add, edit, remove }
}
