// Modelo y resúmenes del informe de caja por sede, sin dependencias (se prueba
// con node --test en tests/cash-report.test.ts).

export type CashMovementKind = 'sale' | 'income' | 'outflow'

export type CashMovement = {
  kind: CashMovementKind
  id: string
  date: string
  /** Número de factura o concepto del egreso. */
  reference: string
  locationId: string | null
  locationName: string
  clientName: string | null
  paymentMethodName: string | null
  subtotal: number
  discountTotal: number
  taxTotal: number
  total: number
  recordedByName: string | null
}

// ─── Resúmenes ──────────────────────────────────────────────────────────────

export type SalesTotals = { count: number; subtotal: number; discountTotal: number; taxTotal: number; total: number }
export type CashTotals = {
  sales: SalesTotals
  incomeCount: number
  income: number
  outflowCount: number
  outflows: number
  /** Lo que entró menos lo facturado (negativo: queda por cobrar). */
  incomeMinusSales: number
  /** Lo que debería haber en caja por los movimientos del periodo: ingresos − egresos. */
  cash: number
}

export function summarizeCash(movements: CashMovement[]): CashTotals {
  const sales: SalesTotals = { count: 0, subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0 }
  let income = 0, incomeCount = 0, outflows = 0, outflowCount = 0
  for (const row of movements) {
    if (row.kind === 'sale') {
      sales.count += 1
      sales.subtotal += row.subtotal
      sales.discountTotal += row.discountTotal
      sales.taxTotal += row.taxTotal
      sales.total += row.total
    } else if (row.kind === 'income') {
      incomeCount += 1
      income += row.total
    } else {
      outflowCount += 1
      outflows += row.total
    }
  }
  return { sales, incomeCount, income, outflowCount, outflows, incomeMinusSales: income - sales.total, cash: income - outflows }
}

export type LocationCashSummary = {
  /** location_id, o el nombre si la factura no tiene sede. */
  key: string
  locationId: string | null
  name: string
  sales: number
  income: number
  outflows: number
  cash: number
}

/** Una fila por sede, de mayor a menor venta. */
export function summarizeByLocation(movements: CashMovement[]) {
  const byKey = new Map<string, LocationCashSummary>()
  for (const row of movements) {
    const key = row.locationId ?? `name:${row.locationName}`
    let entry = byKey.get(key)
    if (!entry) {
      entry = { key, locationId: row.locationId, name: row.locationName, sales: 0, income: 0, outflows: 0, cash: 0 }
      byKey.set(key, entry)
    }
    if (row.kind === 'sale') entry.sales += row.total
    else if (row.kind === 'income') entry.income += row.total
    else entry.outflows += row.total
    entry.cash = entry.income - entry.outflows
  }
  return [...byKey.values()].sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name, 'es'))
}

export type PaymentMethodCashSummary = { name: string; income: number; outflows: number; net: number }

export const NO_METHOD = 'Sin método'

/** Entradas y salidas por medio de pago, de mayor a menor movimiento. */
export function summarizeByPaymentMethod(movements: CashMovement[]) {
  const byName = new Map<string, PaymentMethodCashSummary>()
  for (const row of movements) {
    if (row.kind === 'sale') continue
    const name = row.paymentMethodName ?? NO_METHOD
    const entry = byName.get(name) ?? { name, income: 0, outflows: 0, net: 0 }
    if (row.kind === 'income') entry.income += row.total
    else entry.outflows += row.total
    entry.net = entry.income - entry.outflows
    byName.set(name, entry)
  }
  return [...byName.values()].sort((a, b) => (b.income + b.outflows) - (a.income + a.outflows) || a.name.localeCompare(b.name, 'es'))
}
