import type { ReactNode } from 'react'
import { itemAmounts } from '../../lib/invoiceRepository'
import type { InvoiceSettings } from '../../lib/invoiceSettings'
import type { Invoice } from '../../types'
import OrganizationLogo from '../OrganizationLogo'
import { cop } from '../../lib/format'

export type InvoiceDocumentData = Pick<Invoice, 'number' | 'issueDate' | 'dueDate' | 'items' | 'subtotal' | 'discountTotal' | 'taxTotal' | 'total' | 'notes'> & {
  /** Facturar a: empresa, contacto y su correo. */
  billTo: string[]
  /** Datos elegidos en la configuración (o en la factura), ya resueltos. */
  fields: { label: string; value: string }[]
}

/** Fecha AAAA-MM-DD larga, como en el documento de HubSpot: «1 de enero de 2026». */
function longDay(day?: string) {
  if (!day) return ''
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return <>
    <dt className="font-semibold text-right">{label}</dt>
    <dd className="break-words">{children}</dd>
  </>
}

/**
 * Documento de la factura como lo muestra HubSpot (vista previa, impresión y PDF).
 * Es papel: blanco y negro en cualquier tema.
 */
export default function InvoiceDocument({ settings, data }: { settings: InvoiceSettings; data: InvoiceDocumentData }) {
  const address = [
    settings.addressLine1, settings.addressLine2,
    [settings.city, settings.state, settings.postalCode].filter(Boolean).join(', '),
    settings.country,
  ].filter(Boolean)
  return <article className="bg-white text-neutral-900 text-[13px] leading-relaxed px-8 sm:px-14 py-12 font-sans">
    <header className="flex items-start justify-between gap-6">
      <OrganizationLogo className="max-h-16 max-w-48 object-contain" />
      <h1 className="ml-auto text-3xl font-bold text-right break-words min-w-0">{settings.documentTitle?.trim() || 'Factura'}</h1>
    </header>

    <div className="mt-6">
      {settings.companyName && <p className="font-semibold">{settings.companyName}</p>}
      {address.map((line, index) => <p key={index}>{line}</p>)}
      {settings.taxIds.map((tax, index) => <p key={index}>{tax.type ? `${tax.type} ` : ''}{tax.number}</p>)}
    </div>

    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
      <div>
        <p className="font-semibold">Facturar a</p>
        {data.billTo.map((line, index) => <p key={index} className="break-words">{line}</p>)}
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 self-start">
        <MetaRow label="Número de factura">{data.number}</MetaRow>
        <MetaRow label="Fecha de la factura">{longDay(data.issueDate)}</MetaRow>
        <MetaRow label="Fecha de vencimiento">{longDay(data.dueDate)}</MetaRow>
        {data.fields.map((field) => <MetaRow key={field.label} label={field.label}>{field.value}</MetaRow>)}
      </dl>
    </div>

    <div className="mt-6 sm:w-1/2 flex justify-between gap-4 border-b border-neutral-900 pb-1 font-semibold">
      <span>Total</span><span>{cop.format(data.total)}</span>
    </div>

    <table className="mt-8 w-full border border-neutral-900 border-collapse">
      <thead><tr className="bg-neutral-100 text-left uppercase text-xs">
        <th className="py-3.5 px-3.5 font-normal">Productos y servicios</th>
        <th className="py-3.5 px-3.5 font-normal text-right">Cant.</th>
        <th className="py-3.5 px-3.5 font-normal text-right">Precio unitario</th>
        <th className="py-3.5 px-3.5 font-normal text-right">Importe</th>
      </tr></thead>
      <tbody>
        {data.items.length === 0 && <tr className="border-t border-neutral-900"><td colSpan={4} className="py-3.5 px-3.5 text-right">{cop.format(0)}</td></tr>}
        {data.items.map((item, index) => <tr key={index} className="border-t border-neutral-900 align-top">
          <td className="py-3.5 px-3.5">
            <p>{item.name}</p>
            {item.description && <p className="text-xs text-neutral-600">{item.description}</p>}
            {item.discountPct > 0 && <p className="text-xs text-neutral-600">Descuento {item.discountPct} %</p>}
          </td>
          <td className="py-3.5 px-3.5 text-right whitespace-nowrap">{item.quantity.toLocaleString('es-CO')}{item.unit ? ` ${item.unit}` : ''}</td>
          <td className="py-3.5 px-3.5 text-right whitespace-nowrap">{cop.format(item.unitPrice)}</td>
          <td className="py-3.5 px-3.5 text-right whitespace-nowrap">{cop.format(itemAmounts(item).net)}</td>
        </tr>)}
      </tbody>
    </table>

    <div className="mt-6 flex justify-end">
      <dl className="w-full sm:w-[55%] border border-neutral-900 divide-y divide-neutral-900">
        <div className="flex justify-between gap-4 py-3.5 px-3.5"><dt>Subtotal</dt><dd>{cop.format(data.subtotal + data.discountTotal)}</dd></div>
        {data.discountTotal > 0 && <div className="flex justify-between gap-4 py-3.5 px-3.5"><dt>Descuentos</dt><dd>− {cop.format(data.discountTotal)}</dd></div>}
        {data.taxTotal > 0 && <div className="flex justify-between gap-4 py-3.5 px-3.5"><dt>IVA</dt><dd>{cop.format(data.taxTotal)}</dd></div>}
        <div className="flex justify-between gap-4 py-3.5 px-3.5 font-semibold"><dt>Total</dt><dd>{cop.format(data.total)}</dd></div>
      </dl>
    </div>

    {data.notes && <section className="mt-8">
      <h2 className="font-semibold">Comentarios</h2>
      <p className="whitespace-pre-wrap">{data.notes}</p>
    </section>}

    {settings.showTaxNotice && <p className="mt-8 text-xs text-neutral-600">
      Todos los valores están en pesos colombianos (COP) y pueden estar sujetos a impuestos sobre las ventas.
    </p>}
  </article>
}
