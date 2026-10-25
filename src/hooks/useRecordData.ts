import { useCallback, useEffect, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { loadTimelinePage } from '../lib/activityRepository'
import { loadDealsLinks, loadRecordLinks, type AssociableType } from '../lib/associationRepository'
import { loadAttachmentsFor, loadRecordAttachments, type Attachment } from '../lib/attachments'
import type { Activity } from '../types'

export const TIMELINE_PAGE_SIZE = 20

/**
 * Cronología de un registro cargada de a 20, de la más reciente a la más
 * antigua. Se recarga cuando el registro cambia (nota, asociación, adjunto).
 */
export function useRecordTimeline(type: AssociableType, id: string) {
  const { revisionOf } = useCrm()
  const revision = revisionOf(type, id)
  const [items, setItems] = useState<Activity[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [pages, setPages] = useState(1)

  // Trae los adjuntos que muestran las notas y las actividades de adjunto de la página.
  const attachmentsOf = (activities: Activity[]) => loadAttachmentsFor(
    activities.filter((a) => a.type === 'note').map((a) => a.id),
    activities.filter((a) => a.type === 'attachment' && a.relatedId).map((a) => a.relatedId!),
  )

  // Primera carga y recargas: conserva las páginas que el usuario ya abrió.
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const page = await loadTimelinePage(type, id, 0, TIMELINE_PAGE_SIZE * pages)
        const files = await attachmentsOf(page.items)
        if (cancelled) return
        setItems(page.items)
        setAttachments(files)
        setHasMore(page.hasMore)
        setError('')
      } catch {
        if (!cancelled) setError('No se pudo cargar la cronología.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
    // `pages` no se incluye: «Ver más» agrega su página sin recargar las anteriores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, id, revision])

  const loadMore = useCallback(async () => {
    setLoadingMore(true)
    try {
      const page = await loadTimelinePage(type, id, items.length, TIMELINE_PAGE_SIZE)
      const files = await attachmentsOf(page.items)
      setItems((prev) => [...prev, ...page.items.filter((a) => !prev.some((p) => p.id === a.id))])
      setAttachments((prev) => [...prev, ...files])
      setHasMore(page.hasMore)
      setPages((n) => n + 1)
    } catch {
      setError('No se pudieron cargar más actividades.')
    } finally { setLoadingMore(false) }
  }, [type, id, items.length])

  return { items, attachments, hasMore, loading, loadingMore, error, loadMore }
}

/** Registros asociados a uno (por tipo), consultados solo para ese registro. */
export function useRecordLinks(type: AssociableType, id: string) {
  const { revisionOf } = useCrm()
  const revision = revisionOf(type, id)
  const [links, setLinks] = useState<{ type: AssociableType; id: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadRecordLinks(type, id)
      .then((loaded) => { if (!cancelled) { setLinks(loaded); setError('') } })
      .catch(() => { if (!cancelled) setError('No se pudieron cargar las asociaciones.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [type, id, revision])
  const idsOf = useCallback((target: AssociableType) => links.filter((l) => l.type === target).map((l) => l.id), [links])
  return { links, idsOf, loading, error }
}

/** Adjuntos de un registro, consultados solo para ese registro. */
export function useRecordAttachments(type: AssociableType, id: string) {
  const { revisionOf } = useCrm()
  const revision = revisionOf(type, id)
  const [items, setItems] = useState<Attachment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadRecordAttachments(type, id)
      .then((loaded) => { if (!cancelled) { setItems(loaded); setError('') } })
      .catch(() => { if (!cancelled) setError('No se pudieron cargar los adjuntos.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [type, id, revision])
  return { items, loading, error }
}

/** Contactos y empresas de los negocios visibles en el tablero, en una sola consulta. */
export function useDealsLinks(dealIds: string[]) {
  const key = [...dealIds].sort().join(',')
  const [links, setLinks] = useState<{ contacts: { dealId: string; id: string }[]; companies: { dealId: string; id: string }[] }>({ contacts: [], companies: [] })
  useEffect(() => {
    let cancelled = false
    loadDealsLinks(key ? key.split(',') : [])
      .then((loaded) => { if (!cancelled) setLinks(loaded) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [key])
  return links
}
