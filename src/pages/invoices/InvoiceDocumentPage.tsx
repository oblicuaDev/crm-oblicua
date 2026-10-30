import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useInvoice } from '../../hooks/useInvoices'
import { recordHit, useRecord } from '../../hooks/useRecordData'
import { DOCUMENT_FIELDS, documentFieldsFor, presetFor, useInvoicePresets, type InvoiceSettings } from '../../lib/invoiceSettings'
import InvoiceDocument, { type InvoiceDocumentData } from '../../components/invoices/InvoiceDocument'
import { InvoiceStatusBadge } from '../../components/invoices/InvoiceParts'
import { Button } from '../../components/ui'
import type { DocumentField, Invoice } from '../../types'

/** Documento de una factura con sus datos de cliente y los campos elegidos, ya resueltos. */
function useDocumentData(invoice: Invoice, settings: InvoiceSettings): InvoiceDocumentData {
  const { userById } = useCrm()
  const { record: contact } = useRecord('contact', invoice.contactId)
  const { record: company } = useRecord('company', invoice.companyId)
  const { record: deal } = useRecord('deal', invoice.dealId)
  const values: Record<DocumentField, string | undefined> = {
    client_document: invoice.clientDocument,
    client_contact_info: invoice.clientContactInfo,
    seller_name: invoice.sellerName,
    point_of_sale: invoice.pointOfSale,
    owner: userById(invoice.ownerId)?.name,
    deal: deal && recordHit('deal', deal).title,
  }
  const contactHit = contact && recordHit('contact', contact)
  return {
    ...invoice,
    billTo: [company && recordHit('company', company).title, contactHit?.title, contactHit?.subtitle].filter((line): line is string => Boolean(line)),
    fields: documentFieldsFor(invoice, settings).map((key) => ({ label: DOCUMENT_FIELDS.find((field) => field.key === key)!.label, value: values[key] ?? '' })),
  }
}

/** Documento de la factura para ver, imprimir o guardar en PDF. */
export default function InvoiceDocumentPage() {
  const { id } = useParams()
  const { invoice, loading, missing } = useInvoice(id)
  const { presets, loading: presetsLoading } = useInvoicePresets()
  if ((loading && !invoice) || presetsLoading) return <p className="p-6 text-sm text-navy-500">Cargando factura…</p>
  if (missing || !invoice) return <p className="p-6 text-sm text-navy-500">La factura no existe o fue eliminada. <Link to="/invoices" className="text-link-500">Volver a facturas</Link></p>
  return <DocumentView invoice={invoice} settings={presetFor(presets, invoice.presetId)} />
}

function DocumentView({ invoice, settings }: { invoice: Invoice; settings: InvoiceSettings }) {
  const data = useDocumentData(invoice, settings)
  return <div className="min-h-dvh bg-surface print:bg-white">
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-sidebar px-4 sm:px-6 py-3 text-sidebar-text print:hidden">
      <Link to={`/invoices/${invoice.id}`} className="text-sm font-medium hover:underline">← Volver a la factura</Link>
      <span className="hidden sm:inline text-sm text-sidebar-text/80">{invoice.number}</span>
      <span className="hidden sm:inline rounded-full bg-card px-2.5 py-0.5"><InvoiceStatusBadge invoice={invoice} /></span>
      <Button variant="primary" className="ml-auto" onClick={() => window.print()}>Descargar</Button>
    </div>
    <div className="px-2 sm:px-6 py-6 print:p-0">
      <div className="mx-auto max-w-[816px] border border-border shadow-sm print:max-w-none print:border-0 print:shadow-none">
        <InvoiceDocument settings={settings} data={data} />
      </div>
      <p className="mt-3 text-center text-xs text-navy-500 print:hidden">«Descargar» abre la impresión del navegador: elige «Guardar como PDF».</p>
    </div>
  </div>
}
