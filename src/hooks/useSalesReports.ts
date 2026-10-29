import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCrm } from '../context/CrmContext'
import {
  fetchInvoiceReport, fetchProductSales, fetchSalesReport,
  type InvoiceReportRow, type ProductSales, type ReportRange, type SalesReportDeal,
} from '../lib/salesReportRepository'
import { fetchRolePermissions } from '../lib/permissionsRepository'
import type { InvoiceStatus } from '../types'

/** Ventas: facturas emitidas y pagadas (los borradores y las anuladas no cuentan). */
export const SALE_STATUSES: InvoiceStatus[] = ['issued', 'paid']

/** Filtros del panel: rango de días (ambos inclusive) y asesor ('' = todos). */
export type ReportFilterValue = { from: string; to: string; ownerId: string }

type ReportState<T> = { data: T; error: string; loading: boolean; enabled: boolean }

/**
 * Carga de un widget del panel de informes. Mientras recarga conserva los datos
 * anteriores (el widget los atenúa) y se recarga al cambiar negocios o facturas.
 */
function useReport<T>(load: (range: ReportRange) => Promise<T>, filters: ReportFilterValue, initial: T, version: string): ReportState<T> {
  const { organization } = useAuth()
  const organizationId = organization?.id ?? ''
  const enabled = Boolean(organizationId && filters.from && filters.to && filters.from <= filters.to)
  const key = JSON.stringify([organizationId, filters.from, filters.to, filters.ownerId, version])
  const [state, setState] = useState<{ data: T; error: string; key: string }>({ data: initial, error: '', key: '' })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const [id, from, to, ownerId] = JSON.parse(key) as [string, string, string, string]
    load({ organizationId: id, from, to, ownerId: ownerId || undefined })
      .then((data) => { if (!cancelled) setState({ data, error: '', key }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudo cargar. Revisa la conexión.', key })) })
    return () => { cancelled = true }
  }, [key, enabled, load])
  return { data: state.data, error: state.error, loading: enabled && state.key !== key, enabled }
}

const loadDeals = (range: ReportRange) => fetchSalesReport(range, 'created')
const loadInvoices = (range: ReportRange) => fetchInvoiceReport(range, 'issue', SALE_STATUSES)
const loadProducts = (range: ReportRange) => fetchProductSales(range, 'issue', SALE_STATUSES)

/** Negocios creados en el periodo (con su etapa actual). */
export function useDealReport(filters: ReportFilterValue) {
  const { listVersion, invoiceVersion } = useCrm()
  return useReport<SalesReportDeal[]>(loadDeals, filters, [], `${listVersion('deal')}:${invoiceVersion}`)
}

/** Facturas emitidas y pagadas con fecha de emisión en el periodo. */
export function useInvoiceReport(filters: ReportFilterValue) {
  const { invoiceVersion } = useCrm()
  return useReport<InvoiceReportRow[]>(loadInvoices, filters, [], String(invoiceVersion))
}

/** Líneas de esas mismas facturas agrupadas por producto o servicio. */
export function useProductSales(filters: ReportFilterValue) {
  const { invoiceVersion } = useCrm()
  return useReport<ProductSales[]>(loadProducts, filters, [], String(invoiceVersion))
}

/**
 * ¿El usuario puede exportar? El superadministrador siempre; los demás según
 * «Exportar» de su rol en Configuración → Permisos (export-reports lo vuelve a
 * comprobar). null mientras se consulta.
 */
export function useCanExport() {
  const { profile } = useAuth()
  const role = profile?.role
  const [byRole, setByRole] = useState<{ role: string; allowed: boolean } | null>(null)
  useEffect(() => {
    if (!role || role === 'superadmin') return
    let cancelled = false
    fetchRolePermissions()
      .then((permissions) => { if (!cancelled) setByRole({ role, allowed: permissions[role].canExport }) })
      .catch(() => { if (!cancelled) setByRole({ role, allowed: false }) })
    return () => { cancelled = true }
  }, [role])
  if (role === 'superadmin') return true
  return byRole && byRole.role === role ? byRole.allowed : null
}
