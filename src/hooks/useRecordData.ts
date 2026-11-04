import { useCallback, useEffect, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { loadTimelinePage } from '../lib/activityRepository'
import { loadDealsLinks, loadDealsTaskLinks, loadRecordLinks, type AssociableType, type LinkableType } from '../lib/associationRepository'
import { loadAttachmentsFor, loadRecordAttachments, type Attachment } from '../lib/attachments'
import { dealStageSummary, findCompanyByDomain, listRecordIds, type ListQuery, type RecordOf } from '../lib/recordQueries'
import type { Activity } from '../types'

export const TIMELINE_PAGE_SIZE = 20

/**
 * Cronología de un registro cargada de a 20, de la más reciente a la más
 * antigua. Se recarga cuando el registro cambia (nota, asociación, adjunto)
 * o cuando cambia uno de `dealIds`: la cronología de un contacto incluye las
 * actividades de sus negocios.
 */
export function useRecordTimeline(type: AssociableType, id: string, dealIds: string[] = []) {
  const { revisionOf } = useCrm()
  // Suma de las revisiones de los negocios: no cambia cuando llegan sus ids (todas en 0), solo cuando uno cambia.
  const dealsRevision = dealIds.reduce((sum, dealId) => sum + revisionOf('deal', dealId), 0)
  const revision = `${revisionOf(type, id)}:${dealsRevision}`
  const [items, setItems] = useState<Activity[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [pages, setPages] = useState(1)

  // Trae los adjuntos que muestran las notas de la página.
  const attachmentsOf = (activities: Activity[]) => loadAttachmentsFor(activities.filter((a) => a.type === 'note').map((a) => a.id), [])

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

/** Registros (o tareas) asociados a uno, por tipo, consultados solo para ese registro. */
export function useRecordLinks(type: LinkableType, id: string) {
  const { revisionOf } = useCrm()
  const revision = revisionOf(type, id)
  // Carga en curso mientras lo cargado no corresponda al registro y la revisión actuales.
  const key = `${type}:${id}:${revision}`
  const [state, setState] = useState<{ key: string; links: { type: LinkableType; id: string }[]; error: string }>({ key: '', links: [], error: '' })
  useEffect(() => {
    let cancelled = false
    loadRecordLinks(type, id)
      .then((loaded) => { if (!cancelled) setState({ key, links: loaded, error: '' }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ key, links: prev.links, error: 'No se pudieron cargar las asociaciones.' })) })
    return () => { cancelled = true }
  }, [type, id, key])
  const { links, error } = state
  const loading = state.key !== key
  const idsOf = useCallback((target: LinkableType) => links.filter((l) => l.type === target).map((l) => l.id), [links])
  return { links, idsOf, loading, error }
}

/** Adjuntos de un registro, consultados solo para ese registro. */
export function useRecordAttachments(type: AssociableType, id: string) {
  const { revisionOf } = useCrm()
  const revision = revisionOf(type, id)
  // Carga en curso mientras lo cargado no corresponda al registro y la revisión actuales.
  const key = `${type}:${id}:${revision}`
  const [state, setState] = useState<{ key: string; items: Attachment[]; error: string }>({ key: '', items: [], error: '' })
  useEffect(() => {
    let cancelled = false
    loadRecordAttachments(type, id)
      .then((loaded) => { if (!cancelled) setState({ key, items: loaded, error: '' }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ key, items: prev.items, error: 'No se pudieron cargar los adjuntos.' })) })
    return () => { cancelled = true }
  }, [type, id, key])
  const { items, error } = state
  const loading = state.key !== key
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

/** Tareas de varios negocios (con el negocio de cada una), en una sola consulta. */
export function useDealsTaskLinks(dealIds: string[]) {
  const { revisionOf } = useCrm()
  const key = [...dealIds].sort().join(',')
  const revision = dealIds.map((dealId) => revisionOf('deal', dealId)).join(',')
  const [links, setLinks] = useState<{ dealId: string; taskId: string }[]>([])
  useEffect(() => {
    let cancelled = false
    loadDealsTaskLinks(key ? key.split(',') : [])
      .then((loaded) => { if (!cancelled) setLinks(loaded) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [key, revision])
  return links
}

/** Registros por id desde la caché; pide a la base los que falten. */
export function useRecordsById<T extends AssociableType>(type: T, ids: string[]) {
  const { recordOf, requestRecords, isMissing } = useCrm()
  const key = ids.join(',')
  useEffect(() => { if (key) requestRecords(type, key.split(',')) }, [type, key, requestRecords])
  const records = ids.map((id) => recordOf(type, id)).filter((record): record is RecordOf<T> => Boolean(record))
  const loading = ids.some((id) => !recordOf(type, id) && !isMissing(type, id))
  return { records, loading }
}

/** Un registro (ficha o vista previa): de la caché o consultado por id. */
export function useRecord<T extends AssociableType>(type: T, id: string | undefined) {
  const { records, loading } = useRecordsById(type, id ? [id] : [])
  return { record: records[0], loading }
}

/**
 * Una página de una vista de lista resuelta en la base: búsqueda, filtros,
 * orden y total. Trae los registros de la página y se recarga cuando cambian
 * los registros de ese tipo.
 */
export function useRecordList(type: AssociableType, query: ListQuery, offset: number, limit: number, enabled = true) {
  const { fetchRecords, listVersion } = useCrm()
  const version = listVersion(type)
  const signature = JSON.stringify(query)
  const [state, setState] = useState<{ ids: string[]; total: number; loading: boolean; error: string; signature: string }>({
    ids: [], total: 0, loading: true, error: '', signature: '',
  })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setState((prev) => ({ ...prev, loading: true }))
    void (async () => {
      try {
        const page = await listRecordIds(type, JSON.parse(signature) as ListQuery, offset, limit)
        await fetchRecords(type, page.ids)
        if (!cancelled) setState({ ...page, loading: false, error: '', signature })
      } catch {
        if (!cancelled) setState((prev) => ({ ...prev, loading: false, error: 'No se pudieron cargar los registros. Revisa la conexión.' }))
      }
    })()
    return () => { cancelled = true }
    // fetchRecords cambia con los campos; la versión ya cubre los cambios de registros.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, signature, offset, limit, version, enabled])
  return state
}

/** Cantidad y valor por etapa con los filtros de la lista de negocios. */
export function useDealStageSummary(query: ListQuery, enabled = true) {
  const { listVersion } = useCrm()
  const version = listVersion('deal')
  const signature = JSON.stringify(query)
  const [summary, setSummary] = useState<Map<string, { count: number; amount: number }>>(new Map())
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    dealStageSummary(JSON.parse(signature) as ListQuery)
      .then((loaded) => { if (!cancelled) setSummary(loaded) })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [signature, version, enabled])
  return { summary, loading }
}

/** Búsqueda en la base (selectores, «Para», buscador global), por relevancia. Sin texto: los primeros por nombre. */
export function useRecordSearch<T extends AssociableType>(type: T, text: string, limit = 20, enabled = true) {
  const { recordOf } = useCrm()
  const [debounced, setDebounced] = useState(text.trim())
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text.trim()), 250)
    return () => clearTimeout(timer)
  }, [text])
  // Mientras se escribe no se consulta, y solo se muestran los resultados del texto actual:
  // antes, al empezar a escribir, se veía la respuesta de una búsqueda vacía (todos los
  // registros por orden alfabético) o la de un texto anterior hasta que llegaba la nueva.
  const settled = debounced === text.trim()
  // Por relevancia: primero los nombres que empiezan por el texto, al final las coincidencias
  // solo por otros campos (p. ej. «Simón Bolívar» en la dirección). Ver 20261126090000_search_relevance.sql.
  const query = { search: debounced, sort: 'relevance' as const, desc: false }
  const list = useRecordList(type, query, 0, limit, enabled && settled)
  const current = settled && list.signature === JSON.stringify(query)
  const records = current ? list.ids.map((id) => recordOf(type, id)).filter((record): record is RecordOf<T> => Boolean(record)) : []
  return { records, total: current ? list.total : 0, loading: !current || list.loading }
}

/** Empresa activa con ese dominio, consultada al dejar de escribir (avisa de duplicados). */
export function useCompanyByDomain(domain: string) {
  const { listVersion } = useCrm()
  const version = listVersion('company')
  const [found, setFound] = useState<{ domain: string; company?: RecordOf<'company'> }>({ domain: '' })
  useEffect(() => {
    if (!domain) return
    let cancelled = false
    const timer = setTimeout(() => {
      findCompanyByDomain(domain).then((company) => { if (!cancelled) setFound({ domain, company }) }).catch(() => undefined)
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [domain, version])
  return domain && found.domain === domain ? found.company : undefined
}

export type RecordHit = { objectType: AssociableType; id: string; title: string; subtitle: string; to: string }

const PATHS: Record<AssociableType, string> = { contact: '/contacts', company: '/companies', deal: '/deals' }

/** Nombre y dato secundario de un registro para buscadores y selectores. */
export function recordHit(type: AssociableType, record: RecordOf<AssociableType>): RecordHit {
  const to = `${PATHS[type]}/${record.id}`
  if (type === 'contact') { const c = record as RecordOf<'contact'>; return { objectType: type, id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, to } }
  if (type === 'company') { const c = record as RecordOf<'company'>; return { objectType: type, id: c.id, title: c.name, subtitle: c.domain, to } }
  return { objectType: type, id: record.id, title: (record as RecordOf<'deal'>).name, subtitle: 'Negocio', to }
}

/** Contactos, empresas y negocios que coinciden con el texto, consultados en la base. */
export function useGlobalSearch(text: string, perType: number) {
  const enabled = Boolean(text.trim())
  const contacts = useRecordSearch('contact', text, perType, enabled)
  const companies = useRecordSearch('company', text, perType, enabled)
  const deals = useRecordSearch('deal', text, perType, enabled)
  if (!enabled) return { hits: [] as RecordHit[], loading: false }
  return {
    hits: [
      ...contacts.records.map((r) => recordHit('contact', r)),
      ...companies.records.map((r) => recordHit('company', r)),
      ...deals.records.map((r) => recordHit('deal', r)),
    ],
    loading: contacts.loading || companies.loading || deals.loading,
  }
}
