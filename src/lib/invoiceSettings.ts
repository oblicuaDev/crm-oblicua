import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { supabase } from './supabase'
import type { DocumentField, Invoice } from '../types'

export const DOCUMENT_FIELDS: { key: DocumentField; label: string; sample: string }[] = [
  { key: 'client_document', label: 'Cédula Cliente', sample: '1020304050' },
  { key: 'client_contact_info', label: 'Correo y teléfono del cliente', sample: 'cliente@correo.com 3001234567' },
  { key: 'seller_name', label: 'Vendedor', sample: 'Laura Gómez' },
  { key: 'point_of_sale', label: 'Punto de Venta', sample: 'Bogotá Norte' },
  { key: 'owner', label: 'Asesor', sample: 'Andrés Pérez' },
  { key: 'deal', label: 'Negocio', sample: 'Visa de turismo' },
]

/**
 * Campos del contacto con su documento de identidad. «numero_de_cedula» es el
 * campo viejo de HubSpot (pasaportes y otros), unificado en «documento_de_identidad»
 * por la migración 20261202100000; se mantiene como respaldo mientras exista.
 */
export const CONTACT_DOCUMENT_KEYS = ['documento_de_identidad', 'numero_de_cedula'] as const

/** Documento de identidad de un contacto según sus campos personalizados ('' si no tiene). */
export function contactDocument(values: Record<string, string>) {
  return CONTACT_DOCUMENT_KEYS.map((key) => values[key]?.trim()).find(Boolean) ?? ''
}

/** Hasta cuántos datos van en el documento (como en HubSpot). */
export const MAX_DOCUMENT_FIELDS = 4

export const DEFAULT_PRESET_NAME = 'Ajuste preestablecido predeterminado'

export type TaxId = { type: string; number: string }

/** Lo que define un ajuste preestablecido: el documento y los valores de cada factura nueva. */
export type InvoiceSettings = {
  /** Sin título propio el documento dice «Factura». */
  documentTitle: string | null
  documentFields: DocumentField[]
  allowFieldChanges: boolean
  companyName: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  country: string
  /** Días de pago neto; «Vence al recibirse» (0) siempre está. */
  paymentTerms: number[]
  defaultPaymentTerm: number
  defaultComments: string
  taxIds: TaxId[]
  showTaxNotice: boolean
}

/** Ajuste preestablecido de facturas. Sin `id` es el predeterminado aún no guardado. */
export type InvoicePreset = InvoiceSettings & { id: string | null; name: string; isDefault: boolean }

type PresetRow = {
  id: string; name: string; is_default: boolean
  document_title: string | null; document_fields: DocumentField[]; allow_field_changes: boolean
  company_name: string | null; address_line1: string | null; address_line2: string | null; city: string | null
  state: string | null; postal_code: string | null; country: string | null
  payment_terms: number[]; default_payment_term: number; default_comments: string | null; tax_ids: TaxId[]; show_tax_notice: boolean
}

/** Predeterminados de una cuenta sin ajustes guardados (réplica de los de invoice_presets). */
export function defaultInvoicePreset(companyName = ''): InvoicePreset {
  return {
    id: null, name: DEFAULT_PRESET_NAME, isDefault: true,
    documentTitle: null, documentFields: [], allowFieldChanges: false,
    companyName, addressLine1: '', addressLine2: '', city: '', state: '', postalCode: '', country: 'Colombia',
    paymentTerms: [7, 10, 15, 30, 60, 90], defaultPaymentTerm: 0, defaultComments: '', taxIds: [], showTaxNotice: true,
  }
}

const COLUMNS = 'id,name,is_default,document_title,document_fields,allow_field_changes,company_name,address_line1,address_line2,'
  + 'city,state,postal_code,country,payment_terms,default_payment_term,default_comments,tax_ids,show_tax_notice'

function presetFromRow(row: PresetRow): InvoicePreset {
  return {
    id: row.id, name: row.name, isDefault: row.is_default,
    documentTitle: row.document_title, documentFields: row.document_fields, allowFieldChanges: row.allow_field_changes,
    companyName: row.company_name ?? '', addressLine1: row.address_line1 ?? '', addressLine2: row.address_line2 ?? '',
    city: row.city ?? '', state: row.state ?? '', postalCode: row.postal_code ?? '', country: row.country ?? '',
    paymentTerms: row.payment_terms, defaultPaymentTerm: row.default_payment_term, defaultComments: row.default_comments ?? '',
    taxIds: row.tax_ids, showTaxNotice: row.show_tax_notice,
  }
}

/** Ajustes activos de la cuenta, el predeterminado primero y luego por nombre. */
export async function loadInvoicePresets() {
  const { data, error } = await supabase.from('invoice_presets').select(COLUMNS).is('deleted_at', null)
    .order('is_default', { ascending: false }).order('name')
  if (error) throw error
  return (data as unknown as PresetRow[]).map(presetFromRow)
}

const text = (value: string) => value.trim() || null

function presetRow(preset: InvoicePreset) {
  const terms = [...new Set(preset.paymentTerms)].sort((a, b) => a - b)
  return {
    name: preset.name.trim(),
    document_title: preset.documentTitle === null ? null : text(preset.documentTitle),
    document_fields: preset.documentFields, allow_field_changes: preset.allowFieldChanges,
    company_name: text(preset.companyName), address_line1: text(preset.addressLine1), address_line2: text(preset.addressLine2),
    city: text(preset.city), state: text(preset.state), postal_code: text(preset.postalCode), country: text(preset.country),
    payment_terms: terms, default_payment_term: terms.includes(preset.defaultPaymentTerm) ? preset.defaultPaymentTerm : 0,
    default_comments: text(preset.defaultComments),
    tax_ids: preset.taxIds.map((tax) => ({ type: tax.type.trim(), number: tax.number.trim() })).filter((tax) => tax.number),
    show_tax_notice: preset.showTaxNotice,
  }
}

/** Guarda un ajuste (o crea el primero, que queda predeterminado) y devuelve su id. Solo administradores. */
export async function saveInvoicePreset(organizationId: string, preset: InvoicePreset) {
  if (preset.id) {
    const { error } = await supabase.from('invoice_presets').update(presetRow(preset)).eq('id', preset.id)
    if (error) throw error
    return preset.id
  }
  const { data, error } = await supabase.from('invoice_presets')
    .insert({ ...presetRow(preset), organization_id: organizationId, is_default: preset.isDefault }).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

/** Marca un ajuste como predeterminado de la cuenta (quita la marca al anterior). */
export async function setDefaultInvoicePreset(id: string) {
  const { error } = await supabase.rpc('set_default_invoice_preset', { p_id: id })
  if (error) throw error
}

/** Elimina un ajuste (borrado lógico); las facturas que lo usaban pasan al predeterminado. */
export async function archiveInvoicePreset(id: string, userId: string) {
  const { error } = await supabase.from('invoice_presets').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

/** Mensaje legible para los errores de la base en ajustes. */
export function presetErrorMessage(cause: unknown) {
  const error = cause as { code?: string; message?: string }
  if (error?.code === '23505') return 'Ya hay un ajuste preestablecido con ese nombre.'
  if (error?.code === '42501') return 'Solo un administrador cambia los ajustes preestablecidos.'
  return 'Revisa los datos y la conexión.'
}

/**
 * Ajustes preestablecidos de la cuenta; si no hay ninguno guardado (o no se
 * pueden leer), el predeterminado sin guardar, para facturar sin bloquear.
 */
export function useInvoicePresets(version = 0) {
  const { organization } = useAuth()
  const organizationId = organization?.id
  const key = `${organizationId}:${version}`
  const [state, setState] = useState<{ presets: InvoicePreset[]; key: string }>({ presets: [], key: '' })
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false
    loadInvoicePresets()
      .then((presets) => { if (!cancelled) setState({ presets, key }) })
      .catch(() => { if (!cancelled) setState({ presets: [], key }) })
    return () => { cancelled = true }
  }, [organizationId, key])
  const loaded = state.key === key ? state.presets : []
  return {
    presets: loaded.length ? loaded : [defaultInvoicePreset(organization?.name ?? '')],
    loading: Boolean(organizationId) && state.key !== key,
  }
}

/** Ajuste de una factura: el suyo si sigue activo, si no el predeterminado. */
export function presetFor(presets: InvoicePreset[], presetId?: string) {
  return presets.find((preset) => preset.id && preset.id === presetId) ?? presets.find((preset) => preset.isDefault) ?? presets[0]
}

/** Nombre de un término de pago: «Vence al recibirse» o «Neto 30». */
export const paymentTermLabel = (days: number) => (days === 0 ? 'Vence al recibirse' : `Neto ${days}`)

/** Datos que muestra el documento de una factura: los suyos si el ajuste permite cambiarlos, si no los del ajuste. */
export function documentFieldsFor(invoice: Pick<Invoice, 'documentFields'>, preset: InvoiceSettings) {
  return preset.allowFieldChanges && invoice.documentFields ? invoice.documentFields : preset.documentFields
}
