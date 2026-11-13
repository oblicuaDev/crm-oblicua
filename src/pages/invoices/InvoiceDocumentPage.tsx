import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useInvoice } from '../../hooks/useInvoices'
import { downloadInvoicePdf } from '../../lib/invoiceRepository'
import { recordHit, useRecord } from '../../hooks/useRecordData'
import { contactDocument, DOCUMENT_FIELDS, documentFieldsFor, presetFor, useInvoicePresets, type InvoiceSettings } from '../../lib/invoiceSettings'
import { COMPANY_FIELDS, hasCompanyInfo, useLocations } from '../../lib/locations'
import { usePaymentMethods } from '../../lib/paymentMethods'
import { useToast } from '../../context/ToastContext'
import InvoiceDocument, { type InvoiceDocumentData } from '../../components/invoices/InvoiceDocument'
import { InvoiceStatusBadge } from '../../components/invoices/InvoiceParts'
import { Button } from '../../components/ui'
import type { DocumentField, Invoice } from '../../types'

/** Documento de una factura con sus datos de cliente y los campos elegidos, ya resueltos. */
function useDocumentData(invoice: Invoice, settings: InvoiceSettings): InvoiceDocumentData {
  const { userById, valuesFor } = useCrm()
  const { record: contact } = useRecord('contact', invoice.contactId)
  const { record: company } = useRecord('company', invoice.companyId)
  const { record: deal } = useRecord('deal', invoice.dealId)
  const { methods } = usePaymentMethods()
  const method = methods.find((item) => item.id === invoice.paymentMethodId)
  // Cédula del cliente: la de la factura o, si no tiene, la del contacto asociado.
  const clientDocument = invoice.clientDocument?.trim() || (contact ? contactDocument(valuesFor('contact', contact.id)) : '')
  const values: Record<DocumentField, string | undefined> = {
    client_document: clientDocument,
    client_contact_info: invoice.clientContactInfo,
    seller_name: invoice.sellerName,
    point_of_sale: invoice.pointOfSale,
    owner: userById(invoice.ownerId)?.name,
    deal: deal && recordHit('deal', deal).title,
  }
  const contactHit = contact && recordHit('contact', contact)
  return {
    ...invoice,
    // Identificación del cliente siempre visible: nombre y cédula, luego empresa y correo.
    billTo: [contactHit?.title, clientDocument && `Cédula: ${clientDocument}`, company && recordHit('company', company).title, contactHit?.subtitle]
      .filter((line): line is string => Boolean(line)),
    fields: [
      ...(method ? [{ label: 'Método de pago', value: method.name }] : []),
      // La cédula ya va en «Facturar a»: no se repite entre los datos.
      ...documentFieldsFor(invoice, settings).filter((key) => key !== 'client_document' || !clientDocument)
        .map((key) => ({ label: DOCUMENT_FIELDS.find((field) => field.key === key)!.label, value: values[key] ?? '' })),
    ],
  }
}

/** Documento de la factura para ver, imprimir o guardar en PDF. */
export default function InvoiceDocumentPage() {
  const { id } = useParams()
  const { invoice, loading, missing } = useInvoice(id)
  const { presets, loading: presetsLoading } = useInvoicePresets()
  const { locations, loading: locationsLoading } = useLocations()
  if ((loading && !invoice) || presetsLoading || locationsLoading) return <p className="p-6 text-sm text-navy-500">Cargando factura…</p>
  if (missing || !invoice) return <p className="p-6 text-sm text-navy-500">La factura no existe o fue eliminada. <Link to="/invoices" className="text-link-500">Volver a facturas</Link></p>
  // Los datos de empresa de la sede, si los tiene, reemplazan los del ajuste (igual que el PDF).
  const preset = presetFor(presets, invoice.presetId)
  const place = locations.find((item) => item.id === invoice.locationId)
  const settings = place && hasCompanyInfo(place)
    ? { ...preset, ...Object.fromEntries(COMPANY_FIELDS.map((field) => [field.key, place[field.key]])), companyName: place.companyName || preset.companyName }
    : preset
  return <DocumentView invoice={invoice} settings={settings} />
}

function DocumentView({ invoice, settings }: { invoice: Invoice; settings: InvoiceSettings }) {
  const data = useDocumentData(invoice, settings)
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function download() {
    setBusy(true)
    try {
      await downloadInvoicePdf(invoice.id, invoice.number)
    } catch (cause) {
      toast.error('No se pudo generar el PDF', { description: cause instanceof Error ? cause.message : undefined })
    } finally { setBusy(false) }
  }
  return <div className="min-h-dvh bg-surface print:bg-white">
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-sidebar px-4 sm:px-6 py-3 text-sidebar-text print:hidden">
      <Link to={`/invoices/${invoice.id}`} className="text-sm font-medium hover:underline">← Volver a la factura</Link>
      <span className="hidden sm:inline text-sm text-sidebar-text/80">{invoice.number}</span>
      <span className="hidden sm:inline rounded-full bg-card px-2.5 py-0.5"><InvoiceStatusBadge invoice={invoice} /></span>
      <Button className="ml-auto !bg-transparent !text-sidebar-text !border-sidebar-text/40 hover:!bg-sidebar-hover" onClick={() => window.print()}>Imprimir</Button>
      <Button variant="primary" onClick={() => { void download() }} disabled={busy}>{busy ? 'Generando…' : 'Descargar PDF'}</Button>
    </div>
    <div className="px-2 sm:px-6 py-6 print:p-0">
      <div className="mx-auto max-w-[816px] border border-border shadow-sm print:max-w-none print:border-0 print:shadow-none">
        <InvoiceDocument settings={settings} data={data} />
      </div>
    </div>
  </div>
}
