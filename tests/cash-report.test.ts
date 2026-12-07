import assert from 'node:assert/strict'
import test from 'node:test'
import { NO_METHOD, summarizeByLocation, summarizeByPaymentMethod, summarizeCash, type CashMovement } from '../src/lib/cashReportSummary.ts'

const row = (kind: CashMovement['kind'], total: number, extra: Partial<CashMovement> = {}): CashMovement => ({
  kind, id: `${kind}-${total}`, date: '2026-11-10', reference: 'X', locationId: 'norte', locationName: 'Norte', clientName: null,
  paymentMethodName: 'Efectivo', subtotal: total, discountTotal: 0, taxTotal: 0, total, recordedByName: null, ...extra,
})

const movements = [
  row('sale', 119000, { subtotal: 100000, taxTotal: 19000 }),
  row('sale', 50000, { locationId: 'sur', locationName: 'Sur', subtotal: 60000, discountTotal: 10000 }),
  row('sale', 30000, { locationId: null, locationName: 'Vieja' }),
  row('income', 119000),
  row('income', 50000, { locationId: 'sur', locationName: 'Sur', paymentMethodName: 'Transferencia' }),
  row('outflow', 20000),
  row('outflow', 5000, { locationId: 'sur', locationName: 'Sur', paymentMethodName: null }),
]

test('totales finales como en Gema', () => {
  const totals = summarizeCash(movements)
  assert.deepEqual(totals.sales, { count: 3, subtotal: 190000, discountTotal: 10000, taxTotal: 19000, total: 199000 })
  assert.equal(totals.income, 169000)
  assert.equal(totals.outflows, 25000)
  assert.equal(totals.incomeMinusSales, -30000)
  assert.equal(totals.cash, 144000)
})

test('resumen por sede: facturas sin sede agrupadas por su nombre', () => {
  assert.deepEqual(summarizeByLocation(movements).map((l) => [l.name, l.sales, l.income, l.outflows, l.cash]), [
    ['Norte', 119000, 119000, 20000, 99000],
    ['Sur', 50000, 50000, 5000, 45000],
    ['Vieja', 30000, 0, 0, 0],
  ])
})

test('entradas y salidas por medio de pago, sin contar las ventas', () => {
  assert.deepEqual(summarizeByPaymentMethod(movements).map((m) => [m.name, m.income, m.outflows, m.net]), [
    ['Efectivo', 119000, 20000, 99000],
    ['Transferencia', 50000, 0, 50000],
    [NO_METHOD, 0, 5000, -5000],
  ])
})

test('sin movimientos todo queda en cero', () => {
  const totals = summarizeCash([])
  assert.equal(totals.cash, 0)
  assert.deepEqual(summarizeByLocation([]), [])
})
