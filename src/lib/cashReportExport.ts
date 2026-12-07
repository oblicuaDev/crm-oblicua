import { zipSync } from 'fflate'
import { buildXlsx, XLSX_MIME, type XlsxSheet } from '../../supabase/functions/_shared/xlsx.ts'
import { summarizeByLocation, summarizeByPaymentMethod, summarizeCash, type CashMovement } from './cashReportSummary.ts'

const sum = (rows: CashMovement[]) => rows.reduce((total, row) => total + row.total, 0)

/** Hojas del informe de caja: resumen, por sede, facturas, ingresos, egresos y medios de pago. */
export function buildCashReportSheets(movements: CashMovement[], meta: { from: string; to: string; locationLabel: string }): XlsxSheet[] {
  const totals = summarizeCash(movements)
  const sales = movements.filter((row) => row.kind === 'sale')
  const income = movements.filter((row) => row.kind === 'income')
  const outflows = movements.filter((row) => row.kind === 'outflow')
  const byLocation = summarizeByLocation(movements)
  const byMethod = summarizeByPaymentMethod(movements)
  return [
    {
      name: 'Resumen',
      columns: [{ header: 'Concepto', width: 44 }, { header: 'Valor', type: 'money', width: 20 }],
      rows: [
        ['Periodo', `${meta.from} a ${meta.to}`],
        ['Sede', meta.locationLabel],
        ['Facturas', totals.sales.count],
        ['Subtotal facturado', totals.sales.subtotal],
        ['Descuentos', totals.sales.discountTotal],
        ['IVA', totals.sales.taxTotal],
        ['Total neto ventas', totals.sales.total],
        ['Total ingresos (pagos recibidos)', totals.income],
        ['Total egresos (salidas de caja)', totals.outflows],
        ['Total ingresos menos facturado', totals.incomeMinusSales],
      ],
      totals: ['Total en caja (ingresos menos egresos)', totals.cash],
    },
    {
      name: 'Por sede',
      columns: [{ header: 'Sede', width: 28 }, { header: 'Ventas', type: 'money' }, { header: 'Ingresos', type: 'money' },
        { header: 'Egresos', type: 'money' }, { header: 'Total en caja', type: 'money' }],
      rows: byLocation.map((row) => [row.name, row.sales, row.income, row.outflows, row.cash]),
      totals: ['Totales', totals.sales.total, totals.income, totals.outflows, totals.cash],
    },
    {
      name: 'Facturas',
      columns: [{ header: 'Documento' }, { header: 'Fecha de emisión', type: 'date' }, { header: 'Sede', width: 24 }, { header: 'Cliente', width: 32 },
        { header: 'Subtotal', type: 'money' }, { header: 'Descuento', type: 'money' }, { header: 'IVA', type: 'money' }, { header: 'Total', type: 'money' }],
      rows: sales.map((row) => [row.reference, row.date, row.locationName, row.clientName, row.subtotal, row.discountTotal, row.taxTotal, row.total]),
      totals: ['Totales', null, null, null, totals.sales.subtotal, totals.sales.discountTotal, totals.sales.taxTotal, totals.sales.total],
    },
    {
      name: 'Ingresos',
      columns: [{ header: 'Fecha de pago', type: 'date' }, { header: 'Factura' }, { header: 'Sede', width: 24 }, { header: 'Cliente', width: 32 },
        { header: 'Método de pago', width: 22 }, { header: 'Valor', type: 'money' }],
      rows: income.map((row) => [row.date, row.reference, row.locationName, row.clientName, row.paymentMethodName, row.total]),
      totals: ['Total ingresos', null, null, null, null, sum(income)],
    },
    {
      name: 'Egresos',
      columns: [{ header: 'Fecha', type: 'date' }, { header: 'Concepto', width: 36 }, { header: 'Sede', width: 24 },
        { header: 'Método de pago', width: 22 }, { header: 'Registró', width: 24 }, { header: 'Valor', type: 'money' }],
      rows: outflows.map((row) => [row.date, row.reference, row.locationName, row.paymentMethodName, row.recordedByName, row.total]),
      totals: ['Total egresos', null, null, null, null, sum(outflows)],
    },
    {
      name: 'Medios de pago',
      columns: [{ header: 'Método de pago', width: 26 }, { header: 'Entradas', type: 'money' }, { header: 'Salidas', type: 'money' }, { header: 'Neto', type: 'money' }],
      rows: byMethod.map((row) => [row.name, row.income, row.outflows, row.net]),
      totals: ['Totales', totals.income, totals.outflows, totals.cash],
    },
  ]
}

/** Descarga el .xlsx del informe de caja armado en el navegador. */
export function downloadCashReport(movements: CashMovement[], meta: { from: string; to: string; locationLabel: string }) {
  const bytes = buildXlsx(buildCashReportSheets(movements, meta), (files) => zipSync(files))
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }))
  const link = document.createElement('a')
  link.href = url
  link.download = `informe-caja-por-sede_${meta.from}_${meta.to}.xlsx`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
