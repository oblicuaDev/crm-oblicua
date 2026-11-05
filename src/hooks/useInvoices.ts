import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { useCrm } from '../context/CrmContext'
import { invoicePointsOfSale, listInvoiceIds, loadInvoicesByIds, salesByOwner, type InvoiceQuery, type OwnerSales } from '../lib/invoiceRepository'
import type { Invoice } from '../types'

/**
 * Una página de la lista de facturas resuelta en la base (búsqueda, filtros,
 * orden y total) con sus facturas. Se recarga al crear, editar o eliminar facturas.
 */
export function useInvoiceList(query: InvoiceQuery, offset: number, limit: number, enabled = true) {
  const { invoiceVersion } = useCrm()
  const signature = JSON.stringify(query)
  const key = JSON.stringify([signature, offset, limit, invoiceVersion])
  const [state, setState] = useState<{ invoices: Invoice[]; total: number; error: string; signature: string; key: string }>({
    invoices: [], total: 0, error: '', signature: '', key: '',
  })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void (async () => {
      try {
        const page = await listInvoiceIds(JSON.parse(signature) as InvoiceQuery, offset, limit)
        const loaded = new Map((await loadInvoicesByIds(page.ids)).map((invoice) => [invoice.id, invoice]))
        const invoices = page.ids.map((id) => loaded.get(id)).filter((invoice): invoice is Invoice => Boolean(invoice))
        if (!cancelled) setState({ invoices, total: page.total, error: '', signature, key })
      } catch {
        if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudieron cargar las facturas. Revisa la conexión.', key }))
      }
    })()
    return () => { cancelled = true }
  }, [signature, offset, limit, key, enabled])
  return { ...state, loading: enabled && state.key !== key }
}

/** Una factura con sus líneas (ficha y edición). `missing` si no existe o fue eliminada. */
export function useInvoice(id: string | undefined) {
  const { invoiceVersion } = useCrm()
  const key = `${id}:${invoiceVersion}`
  const [state, setState] = useState<{ invoice?: Invoice; missing: boolean; key: string }>({ missing: false, key: '' })
  useEffect(() => {
    if (!id) return
    let cancelled = false
    loadInvoicesByIds([id])
      .then(([invoice]) => { if (!cancelled) setState({ invoice, missing: !invoice, key }) })
      .catch(() => { if (!cancelled) setState({ missing: true, key }) })
    return () => { cancelled = true }
  }, [id, key])
  return { invoice: state.invoice?.id === id ? state.invoice : undefined, missing: state.missing && state.key === key, loading: Boolean(id) && state.key !== key }
}

/** Ventas por asesor entre dos fechas de emisión (informe calculado en la base). */
export function useSalesByOwner(from: string, to: string) {
  const { invoiceVersion } = useCrm()
  const [state, setState] = useState<{ rows: OwnerSales[]; error: string }>({ rows: [], error: '' })
  useEffect(() => {
    let cancelled = false
    salesByOwner(from, to)
      .then((rows) => { if (!cancelled) setState({ rows, error: '' }) })
      .catch(() => { if (!cancelled) setState({ rows: [], error: 'No se pudo cargar el informe.' }) })
    return () => { cancelled = true }
  }, [from, to, invoiceVersion])
  return state
}

/** Puntos de venta ya usados en la cuenta (filtros y sugerencias al facturar). */
export function usePointsOfSale() {
  const { invoiceVersion } = useCrm()
  const [points, setPoints] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    invoicePointsOfSale().then((rows) => { if (!cancelled) setPoints(rows) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [invoiceVersion])
  return points
}

/**
 * ¿Tiene el permiso «Gestionar facturas»? Editar, anular y registrar o revertir
 * el pago de facturas ya creadas. Administradores siempre; los demás según su
 * permiso (individual o del rol). Lo exige la RLS.
 */
export function useCanManageInvoices() {
  const { profile } = useAuth()
  const { effectivePermissions } = useCrm()
  return profile?.role === 'superadmin' || profile?.role === 'admin' || effectivePermissions.canManageInvoices
}

/**
 * Quién puede editar la factura (lo exige la RLS): quien gestiona facturas o,
 * mientras es borrador, quien la registró y su asesor. Sin factura: crear una nueva.
 */
export function useCanEditInvoice() {
  const { currentUser } = useCrm()
  const canManage = useCanManageInvoices()
  return (invoice?: Pick<Invoice, 'ownerId' | 'createdBy' | 'status'>) => !invoice || canManage
    || (invoice.status === 'draft' && (invoice.ownerId === currentUser.id || invoice.createdBy === currentUser.id))
}
