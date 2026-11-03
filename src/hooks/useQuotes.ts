import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { useCrm } from '../context/CrmContext'
import { listQuoteIds, loadQuotesByIds, openQuotesSummary, type QuoteQuery } from '../lib/quoteRepository'
import type { Quote } from '../types'

/** Una página de la lista de cotizaciones resuelta en la base. Se recarga al guardar, cambiar de estado o eliminar. */
export function useQuoteList(query: QuoteQuery, offset: number, limit: number, enabled = true) {
  const { quoteVersion } = useCrm()
  const signature = JSON.stringify(query)
  const key = JSON.stringify([signature, offset, limit, quoteVersion])
  const [state, setState] = useState<{ quotes: Quote[]; total: number; error: string; signature: string; key: string }>({
    quotes: [], total: 0, error: '', signature: '', key: '',
  })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void (async () => {
      try {
        const page = await listQuoteIds(JSON.parse(signature) as QuoteQuery, offset, limit)
        const loaded = new Map((await loadQuotesByIds(page.ids)).map((quote) => [quote.id, quote]))
        const quotes = page.ids.map((id) => loaded.get(id)).filter((quote): quote is Quote => Boolean(quote))
        if (!cancelled) setState({ quotes, total: page.total, error: '', signature, key })
      } catch {
        if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudieron cargar las cotizaciones. Revisa la conexión.', key }))
      }
    })()
    return () => { cancelled = true }
  }, [signature, offset, limit, key, enabled])
  return { ...state, loading: enabled && state.key !== key }
}

/** Una cotización con sus líneas (ficha y edición). `missing` si no existe o fue eliminada. */
export function useQuote(id: string | undefined) {
  const { quoteVersion } = useCrm()
  const key = `${id}:${quoteVersion}`
  const [state, setState] = useState<{ quote?: Quote; missing: boolean; key: string }>({ missing: false, key: '' })
  useEffect(() => {
    if (!id) return
    let cancelled = false
    loadQuotesByIds([id])
      .then(([quote]) => { if (!cancelled) setState({ quote, missing: !quote, key }) })
      .catch(() => { if (!cancelled) setState({ missing: true, key }) })
    return () => { cancelled = true }
  }, [id, key])
  return { quote: state.quote?.id === id ? state.quote : undefined, missing: state.missing && state.key === key, loading: Boolean(id) && state.key !== key }
}

/** Cotizaciones abiertas (borrador o enviada): cuántas y por cuánto. */
export function useOpenQuotes(ownerId?: string) {
  const { quoteVersion } = useCrm()
  const [summary, setSummary] = useState({ count: 0, total: 0 })
  useEffect(() => {
    let cancelled = false
    openQuotesSummary(ownerId).then((value) => { if (!cancelled) setSummary(value) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [ownerId, quoteVersion])
  return summary
}

/** Quién puede editarla (lo exige la RLS): su asesor, quien la registró o un superadministrador, administrador o gerente. */
export function useCanEditQuote() {
  const { profile } = useAuth()
  const { currentUser } = useCrm()
  return (quote?: Pick<Quote, 'ownerId' | 'createdBy'>) => !quote || quote.ownerId === currentUser.id || quote.createdBy === currentUser.id
    || profile?.role === 'superadmin' || profile?.role === 'admin' || profile?.role === 'manager'
}
