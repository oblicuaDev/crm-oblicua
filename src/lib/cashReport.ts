import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { supabase } from './supabase'
import { collectReportPages } from '../../supabase/functions/_shared/salesReport.ts'

/**
 * Informe de caja por sede (get_location_cash_movements):
 *  · sale: facturas emitidas o pagadas, por fecha de emisión (lo facturado);
 *  · income: facturas pagadas, por fecha de pago (lo que entró);
 *  · outflow: egresos no anulados, por su fecha (lo que salió).
 */
export * from './cashReportSummary.ts'
import type { CashMovement, CashMovementKind } from './cashReportSummary.ts'

type Numeric = number | string
type CashMovementRow = {
  kind: CashMovementKind; id: string; movement_date: string; reference: string; status: string | null
  location_id: string | null; location_name: string; client_name: string | null
  payment_method_id: string | null; payment_method_name: string | null
  subtotal: Numeric; discount_total: Numeric; tax_total: Numeric; total: Numeric
  recorded_by_name: string | null; total_rows: Numeric
}

const movementFromRow = (row: CashMovementRow): CashMovement => ({
  kind: row.kind, id: row.id, date: row.movement_date, reference: row.reference,
  locationId: row.location_id, locationName: row.location_name, clientName: row.client_name,
  paymentMethodName: row.payment_method_name, subtotal: Number(row.subtotal), discountTotal: Number(row.discount_total),
  taxTotal: Number(row.tax_total), total: Number(row.total), recordedByName: row.recorded_by_name,
})

export type CashReportFilter = { from: string; to: string; locationId: string }

export async function fetchCashMovements(organizationId: string, filter: CashReportFilter) {
  const rows = await collectReportPages<CashMovementRow>((offset, limit) => supabase.rpc('get_location_cash_movements', {
    p_organization_id: organizationId, p_start_date: filter.from, p_end_date: filter.to,
    p_location_id: filter.locationId || null, p_offset: offset, p_limit: limit,
  }))
  return rows.map(movementFromRow)
}

/** Movimientos del filtro; se recargan al cambiar facturas (`version`) o egresos. */
export function useCashMovements(filter: CashReportFilter, version: string) {
  const { organization } = useAuth()
  const organizationId = organization?.id ?? ''
  const enabled = Boolean(organizationId && filter.from && filter.to && filter.from <= filter.to)
  const key = JSON.stringify([organizationId, filter.from, filter.to, filter.locationId, version])
  const [state, setState] = useState<{ data: CashMovement[]; error: string; key: string }>({ data: [], error: '', key: '' })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const [id, from, to, locationId] = JSON.parse(key) as [string, string, string, string]
    fetchCashMovements(id, { from, to, locationId })
      .then((data) => { if (!cancelled) setState({ data, error: '', key }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudo cargar. Revisa la conexión.', key })) })
    return () => { cancelled = true }
  }, [key, enabled])
  return { data: state.data, error: state.error, loading: enabled && state.key !== key }
}
