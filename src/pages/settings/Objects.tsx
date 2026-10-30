import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  DOCUMENT_FIELDS, MAX_DOCUMENT_FIELDS, archiveInvoicePreset, paymentTermLabel, presetErrorMessage, presetFor, saveInvoicePreset,
  setDefaultInvoicePreset, useInvoicePresets, type InvoicePreset, type InvoiceSettings,
} from '../../lib/invoiceSettings'
import InvoiceDocument from '../../components/invoices/InvoiceDocument'
import { Button, Card, ConfirmDialog, Drawer, Input, Menu, MenuItem, Modal, Select, Textarea } from '../../components/ui'
import { ChevronDownIcon, ExternalLinkIcon, PlusIcon, TrashIcon } from '../../components/icons'
import { PageLoading } from '../../layouts/AppLayout'
import type { DocumentField } from '../../types'

const today = () => new Date().toLocaleDateString('en-CA')

/**
 * Configuración › Objetos, como en HubSpot. Por ahora el único objeto
 * personalizable es Facturas: el documento y los valores de cada factura nueva.
 */
export default function Objects() {
  const [version, setVersion] = useState(0)
  const { presets, loading } = useInvoicePresets(version)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const current = presets.find((preset) => preset.id && preset.id === selectedId) ?? presetFor(presets)

  return <div>
    <h2 className="text-2xl font-semibold text-navy-700 mb-5">Objetos</h2>

    <Card className="!rounded-xl px-5 sm:px-8 py-5 flex flex-wrap items-center gap-x-6 gap-y-3 mb-8">
      <label htmlFor="settings-object" className="text-base font-semibold text-navy-700">Seleccionar un objeto:</label>
      <Select id="settings-object" value="invoices" onChange={() => undefined} options={[{ value: 'invoices', label: 'Facturas' }]}
        className="w-full sm:w-80 !py-2.5 !border-navy-700" />
    </Card>

    <div className="flex flex-wrap items-end gap-3 border-b border-border">
      <div className="flex">
        <span className="-mb-px rounded-t-md border border-border border-b-card bg-card px-6 py-4 text-sm font-medium text-navy-700">Personalización</span>
        <div className="relative">
          <button type="button" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}
            className="-mb-px -ml-px flex items-center gap-1 rounded-t-md border border-border bg-canvas px-6 py-4 text-sm font-medium text-navy-700 hover:bg-card">
            Más <ChevronDownIcon className="w-3.5 h-3.5" />
          </button>
          <Menu open={moreOpen} onClose={() => setMoreOpen(false)} className="left-0 top-14 w-60">
            <Link to="/settings/products" role="menuitem" className="block px-3 py-2 text-sm text-navy-700 hover:bg-canvas focus:bg-canvas focus:outline-none">Biblioteca de productos</Link>
            <Link to="/settings/branding" role="menuitem" className="block px-3 py-2 text-sm text-navy-700 hover:bg-canvas focus:bg-canvas focus:outline-none">Marca de la cuenta</Link>
          </Menu>
        </div>
      </div>
      <Link to="/invoices" className="ml-auto mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-link-500 hover:text-link-600 hover:underline">
        Ver facturas <ExternalLinkIcon className="w-4 h-4" />
      </Link>
    </div>

    {loading ? <PageLoading /> : <InvoiceCustomization key={`${version}:${current.id}`} presets={presets} initial={current}
      onSelect={setSelectedId} onChanged={(id) => { if (id !== undefined) setSelectedId(id); setVersion((v) => v + 1) }} />}
  </div>
}

function Checkbox({ checked, onChange, label, help }: { checked: boolean; onChange: (checked: boolean) => void; label: string; help: string }) {
  return <label className="flex items-start gap-2.5 cursor-pointer">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-primary cursor-pointer" />
    <span>
      <span className="block text-sm text-navy-700">{label}</span>
      <span className="block text-sm text-navy-500">{help}</span>
    </span>
  </label>
}

function Accordion({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return <section className="border-b border-border">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
      className="w-full flex items-center gap-3 px-4 py-4 text-left text-sm font-semibold text-navy-700 hover:bg-canvas">
      <ChevronDownIcon className={`w-4 h-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
      {title}
    </button>
    {open && <div className="px-4 sm:px-11 pb-6 pt-2">{children}</div>}
  </section>
}

const COMPANY_FIELDS: { key: 'companyName' | 'addressLine1' | 'addressLine2' | 'city' | 'state' | 'postalCode' | 'country'; label: string; maxLength: number }[] = [
  { key: 'companyName', label: 'Nombre de la empresa', maxLength: 200 },
  { key: 'addressLine1', label: 'Dirección de facturación de la empresa', maxLength: 200 },
  { key: 'addressLine2', label: 'Dirección de facturación de la empresa 2', maxLength: 200 },
  { key: 'city', label: 'Ciudad', maxLength: 100 },
  { key: 'state', label: 'Departamento', maxLength: 100 },
  { key: 'postalCode', label: 'Código postal', maxLength: 20 },
  { key: 'country', label: 'País', maxLength: 100 },
]

const validTerm = (days: number) => Number.isInteger(days) && days >= 1 && days <= 365

function InvoiceCustomization({ presets, initial, onSelect, onChanged }: {
  presets: InvoicePreset[]
  initial: InvoicePreset
  onSelect: (id: string) => void
  /** Tras guardar: recarga los ajustes y, si se indica, muestra ese. */
  onChanged: (id?: string) => void
}) {
  const { organization, currentUser } = useAuth()
  const toast = useToast()
  const [draft, setDraft] = useState(initial)
  const [view, setView] = useState<'content' | 'preview'>('content')
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const set = (patch: Partial<InvoiceSettings>) => setDraft((prev) => ({ ...prev, ...patch }))
  const [actionsOpen, setActionsOpen] = useState(false)
  const [naming, setNaming] = useState<'create' | 'rename' | null>(null)
  const [name, setName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const validTerms = draft.paymentTerms.filter(validTerm)
  const problems = [
    draft.documentTitle !== null && !draft.documentTitle.trim() && 'escribe el título del documento',
    (validTerms.length !== draft.paymentTerms.length || new Set(validTerms).size !== validTerms.length)
      && 'los días de pago neto deben ser enteros entre 1 y 365, sin repetir',
  ].filter(Boolean) as string[]

  function setTerm(index: number, value: string) {
    set({ paymentTerms: draft.paymentTerms.map((days, i) => (i === index ? (value === '' ? NaN : Number(value)) : days)) })
  }
  function removeTerm(index: number) {
    const removed = draft.paymentTerms[index]
    set({ paymentTerms: draft.paymentTerms.filter((_, i) => i !== index), defaultPaymentTerm: draft.defaultPaymentTerm === removed ? 0 : draft.defaultPaymentTerm })
  }

  async function run(action: (organizationId: string) => Promise<string | undefined>, success: string) {
    if (!organization || busy) return
    setBusy(true)
    try {
      const id = await action(organization.id)
      toast.success(success)
      setNaming(null)
      setConfirmDelete(false)
      onChanged(id)
    } catch (cause) {
      toast.error('No se pudo guardar', { description: presetErrorMessage(cause) })
      setBusy(false)
    }
  }
  const save = () => {
    if (!problems.length) void run((org) => saveInvoicePreset(org, draft), `«${draft.name}» guardado`)
  }
  // El nuevo parte de lo que se ve en pantalla. Si el predeterminado aún no se había guardado, se guarda antes.
  const create = (presetName: string) => run(async (org) => {
    if (!initial.id) await saveInvoicePreset(org, initial)
    return saveInvoicePreset(org, { ...draft, id: null, name: presetName, isDefault: false })
  }, `«${presetName}» creado`)
  const rename = (presetName: string) => run((org) => saveInvoicePreset(org, { ...initial, name: presetName }), 'Nombre actualizado')
  const makeDefault = (id: string) => run(async () => { await setDefaultInvoicePreset(id); return id }, `«${initial.name}» es el predeterminado`)
  const remove = (id: string) => run(async () => { await archiveInvoicePreset(id, currentUser!.id); return undefined }, 'Ajuste preestablecido eliminado')

  const [year, month, day] = today().split('-').map(Number)
  const sampleDue = new Date(year, month - 1, day + draft.defaultPaymentTerm).toLocaleDateString('en-CA')

  return <div className="px-1 sm:px-6 pt-6 pb-6">
    <p className="text-sm text-navy-700 leading-relaxed">
      Configura qué información aparecerá en tus facturas y define los valores predeterminados. Cada factura usa un ajuste
      preestablecido: lo que cambies en el documento se ve en todas las que lo usan, y los valores predeterminados se aplican a
      las facturas nuevas. Para personalizar el logotipo y los colores
      de tu empresa, <Link to="/settings/branding" className="font-semibold text-link-500 hover:text-link-600 hover:underline">ve a la marca de la cuenta</Link>.
    </p>
    <hr className="my-8 border-border" />

    <h3 className="text-lg font-semibold text-navy-700 mb-4">Personalización</h3>
    <div className="rounded-xl border border-border px-5 py-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <label htmlFor="invoice-preset" className="text-sm font-semibold text-navy-700">Vista actual:</label>
      <Select id="invoice-preset" value={initial.id ?? ''} onChange={onSelect} disabled={dirty || busy || presets.length < 2}
        title={dirty ? 'Guarda o descarta los cambios para cambiar de vista' : undefined} className="w-full sm:w-72 !py-2.5"
        options={presets.map((preset) => ({ value: preset.id ?? '', label: preset.isDefault ? `${preset.name} (predeterminado)` : preset.name }))} />
      <div className="relative">
        <button type="button" aria-haspopup="menu" aria-expanded={actionsOpen} onClick={() => setActionsOpen(true)} disabled={dirty || busy}
          className="inline-flex items-center gap-1 text-sm font-semibold text-link-500 hover:text-link-600 disabled:text-navy-300">
          Acciones <ChevronDownIcon className="w-3.5 h-3.5" />
        </button>
        <Menu open={actionsOpen} onClose={() => setActionsOpen(false)} className="left-0 top-7 w-64">
          <MenuItem onClick={() => { setActionsOpen(false); setName(initial.name); setNaming('rename') }}>Cambiar nombre</MenuItem>
          {initial.id && !initial.isDefault && <MenuItem onClick={() => { setActionsOpen(false); void makeDefault(initial.id!) }}>Establecer como predeterminado</MenuItem>}
          {initial.id && !initial.isDefault && <MenuItem tone="danger" onClick={() => { setActionsOpen(false); setConfirmDelete(true) }}>Eliminar</MenuItem>}
        </Menu>
      </div>
      <span className="text-sm text-navy-500 sm:ml-auto">Solo estás modificando esta vista</span>
      <Button onClick={() => { setName(''); setNaming('create') }} disabled={busy}>Crear ajuste preestablecido</Button>
    </div>

    <div role="tablist" className="mt-8 flex border-b border-border">
      {([['content', 'Contenido'], ['preview', 'Vista previa']] as const).map(([value, label]) =>
        <button key={value} type="button" role="tab" aria-selected={view === value} onClick={() => setView(value)}
          className={`px-6 sm:px-10 py-3 text-sm -mb-px border-b-4 transition-colors ${view === value ? 'border-navy-700 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>
          {label}
        </button>)}
    </div>

    {view === 'preview' ? <div className="mt-6 rounded-lg border border-navy-700 overflow-hidden">
      <div className="border-b border-navy-700 px-4 py-1.5 text-lg leading-none tracking-widest text-navy-700" aria-hidden="true">•••</div>
      <div className="max-h-[75vh] overflow-y-auto bg-white px-2 sm:px-10 py-6">
        <div className="mx-auto max-w-[720px] border border-[#99afc4]">
          <InvoiceDocument settings={draft} data={{
            number: 'FV-1001', issueDate: today(), dueDate: sampleDue, items: [], subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0,
            notes: draft.defaultComments, billTo: [],
            fields: draft.documentFields.map((key) => DOCUMENT_FIELDS.find((field) => field.key === key)!).map((field) => ({ label: field.label, value: field.sample })),
          }} />
        </div>
      </div>
    </div> : <div className="mt-8 space-y-10 sm:px-5">
      <section>
        <h4 className="text-base font-semibold text-navy-700 mb-3">Título del documento</h4>
        <Checkbox checked={draft.documentTitle !== null} onChange={(checked) => set({ documentTitle: checked ? '' : null })}
          label="Usar título de documento personalizado" help="Cambia el título del encabezado de las facturas. El título predeterminado es «Factura»." />
        {draft.documentTitle !== null && <Input className="mt-3 ml-6.5 !w-80 max-w-[calc(100%-1.625rem)]" maxLength={60} autoFocus
          value={draft.documentTitle} placeholder="Ej. Cuenta de cobro" aria-label="Título del documento"
          onChange={(e) => set({ documentTitle: e.target.value })} />}
      </section>

      <section>
        <h4 className="text-base font-semibold text-navy-700 mb-3">Campos personalizados</h4>
        <div className="flex items-start gap-5">
          <DocumentThumbnail />
          <div className="min-w-0">
            <button type="button" onClick={() => setFieldsOpen(true)} className="text-sm font-semibold text-link-500 hover:text-link-600 hover:underline text-left">
              Definir campos personalizados predeterminados
            </button>
            <p className="text-sm text-navy-500">Elige qué campos personalizados se incluirán en la factura de forma predeterminada</p>
            <p className="text-xs text-navy-500 mt-1">
              {draft.documentFields.length
                ? `Ahora: ${draft.documentFields.map((key) => DOCUMENT_FIELDS.find((field) => field.key === key)!.label).join(', ')}`
                : 'Ahora: ninguno'}
            </p>
          </div>
        </div>
        <div className="mt-4">
          <Checkbox checked={draft.allowFieldChanges} onChange={(allowFieldChanges) => set({ allowFieldChanges })}
            label="Permitir que los usuarios cambien los campos personalizados predeterminados."
            help="En cada factura, quien la edita puede agregar o quitar campos personalizados." />
        </div>
      </section>

      <section>
        <h4 className="text-base font-semibold text-navy-700 mb-3">Facturas predeterminadas</h4>
        <div className="border-t border-border">
          <Accordion title="La información de tu empresa">
            <div className="space-y-5 max-w-64">
              {COMPANY_FIELDS.map((field) => <label key={field.key} className="block">
                <span className="block text-sm font-semibold text-navy-700 mb-1.5">{field.label}</span>
                <Input value={draft[field.key]} maxLength={field.maxLength} onChange={(e) => set({ [field.key]: e.target.value })} />
              </label>)}
            </div>
          </Accordion>
          <Accordion title="Términos de pago neto">
            <p className="text-sm text-navy-500 mb-4">Gestiona la cantidad de días disponibles para las condiciones de pago neto de las facturas.</p>
            <div className="space-y-3">
              <p className="w-52 rounded-md border border-border-light px-4 py-2 text-sm text-navy-700">Vence al recibirse</p>
              {draft.paymentTerms.map((days, index) => <div key={index} className="flex items-center gap-3">
                <Input type="number" min={1} max={365} step={1} className="!w-52" aria-label={`Días del término ${index + 1}`}
                  value={Number.isNaN(days) ? '' : days} onChange={(e) => setTerm(index, e.target.value)}
                  aria-invalid={!validTerm(days)} />
                <button type="button" onClick={() => removeTerm(index)} aria-label={`Quitar ${Number.isNaN(days) ? 'término' : paymentTermLabel(days)}`}
                  className="p-1 rounded text-navy-500 hover:text-danger-500"><TrashIcon /></button>
              </div>)}
            </div>
            {draft.paymentTerms.length < 12 && <button type="button" onClick={() => set({ paymentTerms: [...draft.paymentTerms, NaN] })}
              className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-link-500 hover:text-link-600">
              <PlusIcon /> Agregar otra cantidad neta
            </button>}
            <label className="block mt-6">
              <span className="block text-sm font-semibold text-navy-700 mb-1.5">Término de pago neto predeterminado</span>
              <Select value={String(draft.defaultPaymentTerm)} onChange={(value) => set({ defaultPaymentTerm: Number(value) })} className="w-64 !py-2.5"
                options={[0, ...new Set(validTerms)].map((day) => ({ value: String(day), label: paymentTermLabel(day) }))} />
              <span className="block text-sm text-navy-500 mt-1">Qué opción se utiliza cuando se crean las facturas.</span>
            </label>
          </Accordion>
        </div>
      </section>

      <section className="max-w-lg">
        <h4 className="text-sm font-semibold text-navy-700">Comentarios</h4>
        <p className="text-sm text-navy-500 mb-2">Este será el mensaje predeterminado en la sección de comentarios de cada nueva factura.</p>
        <Textarea rows={4} maxLength={4000} value={draft.defaultComments} onChange={(e) => set({ defaultComments: e.target.value })}
          placeholder="Introduce notas adicionales que te gustaría que aparecieran en tus facturas." />
      </section>

      <section>
        <h4 className="text-base font-semibold text-navy-700 mb-3">ID fiscal</h4>
        {draft.taxIds.length > 0 && <div className="space-y-3 mb-4">
          {draft.taxIds.map((tax, index) => <div key={index} className="flex flex-wrap items-center gap-3">
            <Input className="!w-28" maxLength={20} value={tax.type} aria-label="Tipo de ID fiscal" placeholder="NIT"
              onChange={(e) => set({ taxIds: draft.taxIds.map((item, i) => (i === index ? { ...item, type: e.target.value } : item)) })} />
            <Input className="!w-56" maxLength={40} value={tax.number} aria-label="Número del ID fiscal" placeholder="900123456-7"
              onChange={(e) => set({ taxIds: draft.taxIds.map((item, i) => (i === index ? { ...item, number: e.target.value } : item)) })} />
            <button type="button" onClick={() => set({ taxIds: draft.taxIds.filter((_, i) => i !== index) })} aria-label="Quitar ID fiscal"
              className="p-1 rounded text-navy-500 hover:text-danger-500"><TrashIcon /></button>
          </div>)}
        </div>}
        {draft.taxIds.length < 5 && <Button className="inline-flex items-center gap-2"
          onClick={() => set({ taxIds: [...draft.taxIds, draft.taxIds.length ? { type: '', number: '' } : { type: 'NIT', number: organization?.nit ?? '' }] })}>
          <PlusIcon /> Agregar un ID fiscal
        </Button>}
        <div className="mt-5">
          <Checkbox checked={draft.showTaxNotice} onChange={(showTaxNotice) => set({ showTaxNotice })}
            label="Incluir el aviso de divisa de la factura y de impuesto sobre las ventas"
            help="Las facturas indicarán que todos los valores están en pesos colombianos (COP) y que pueden estar sujetos a impuestos sobre las ventas." />
        </div>
      </section>
    </div>}

    {dirty && <div className="sticky bottom-0 z-30 mt-10 -mx-1 sm:-mx-6 border-t border-border bg-card px-4 sm:px-6 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={save} disabled={busy || problems.length > 0}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        <Button onClick={() => setDraft(initial)} disabled={busy}>Descartar</Button>
        {problems.length > 0 && <p role="alert" className="text-sm text-danger-500">Para guardar, {problems.join('; ')}.</p>}
      </div>
    </div>}

    <Modal open={naming !== null} title={naming === 'create' ? 'Crear ajuste preestablecido' : 'Cambiar nombre'} onClose={() => setNaming(null)}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) void (naming === 'create' ? create(name.trim()) : rename(name.trim()))
      }}>
        <label className="block">
          <span className="block text-sm font-semibold text-navy-700 mb-1.5">Nombre</span>
          <Input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Punto de venta Medellín" />
        </label>
        {naming === 'create' && <p className="text-sm text-navy-500">
          Parte de lo que ves ahora en «{initial.name}»{dirty ? ', con tus cambios sin guardar' : ''}. Luego lo puedes cambiar sin afectar a los demás.
        </p>}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => setNaming(null)} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : naming === 'create' ? 'Crear' : 'Guardar'}</Button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog open={confirmDelete} busy={busy} title="Eliminar ajuste preestablecido" confirmLabel="Eliminar"
      message={<>¿Eliminar <strong>{initial.name}</strong>? Las facturas que lo usan pasarán a «{presetFor(presets).name}».</>}
      onCancel={() => setConfirmDelete(false)} onConfirm={() => { void remove(initial.id!) }} />

    <DocumentFieldsDrawer open={fieldsOpen} value={draft.documentFields} onClose={() => setFieldsOpen(false)}
      onSave={(documentFields) => { set({ documentFields }); setFieldsOpen(false) }} />
  </div>
}

/** Miniatura de un documento con su recuadro de datos, como la ilustración de HubSpot. */
function DocumentThumbnail() {
  return <div aria-hidden="true" className="w-36 h-24 shrink-0 rounded-md border-2 border-navy-500 bg-card p-2.5 flex flex-col gap-1.5 overflow-hidden">
    <div className="flex gap-1.5"><span className="h-1 w-8 rounded bg-navy-300" /><span className="ml-auto h-1 w-6 rounded bg-navy-300" /><span className="h-1 w-6 rounded bg-navy-300" /></div>
    <div className="flex gap-2">
      <div className="space-y-1 pt-1">{[10, 6, 8, 5].map((w, i) => <span key={i} className="block h-0.5 rounded bg-navy-300" style={{ width: `${w * 4}px` }} />)}</div>
      <div className="ml-auto w-14 rounded border border-link-500 bg-link-50 p-1 space-y-1">{[0, 1, 2].map((i) => <span key={i} className="block h-0.5 rounded bg-link-500" />)}</div>
    </div>
    <span className="mt-auto block h-1.5 rounded bg-border" />
  </div>
}

/** «Campos personalizados predeterminados»: hasta cuatro datos de la factura para el documento. */
function DocumentFieldsDrawer({ open, value, onClose, onSave }: {
  open: boolean; value: DocumentField[]; onClose: () => void; onSave: (fields: DocumentField[]) => void
}) {
  const [fields, setFields] = useState(value)
  const [lastOpen, setLastOpen] = useState(open)
  const [addOpen, setAddOpen] = useState(false)
  // Cada vez que se abre parte de lo que hay en la página.
  if (open !== lastOpen) { setLastOpen(open); if (open) setFields(value) }
  const label = (key: DocumentField) => DOCUMENT_FIELDS.find((field) => field.key === key)!
  const available = DOCUMENT_FIELDS.filter((field) => !fields.includes(field.key))

  return <Drawer open={open} title="Campos personalizados predeterminados" onClose={onClose}
    footer={<div className="flex gap-2">
      <Button variant="primary" onClick={() => onSave(fields)}>Guardar</Button>
      <Button onClick={onClose}>Cancelar</Button>
    </div>}>
    <p className="text-sm text-navy-700">
      Puedes incluir más información en tus facturas, como la cédula del cliente o el punto de venta. Elige qué campos
      personalizados quieres que aparezcan en cada factura.
    </p>
    <h3 className="mt-6 text-sm font-semibold text-navy-700">Vista previa</h3>
    <dl className="mt-4 mx-auto w-fit grid grid-cols-[auto_minmax(0,14rem)] gap-x-4 gap-y-1.5 text-sm text-navy-700">
      {[['Número de factura', 'FV-1001'], ['Fecha de la factura', '1 de enero de 2026'], ['Fecha de vencimiento', '1 de enero de 2026'],
        ...fields.map((key) => [label(key).label, label(key).sample])].map(([term, sample]) => <div key={term} className="contents">
        <dt className="font-semibold text-right">{term}</dt><dd className="break-words">{sample}</dd>
      </div>)}
    </dl>

    <h3 className="mt-8 text-sm font-semibold text-navy-700">Edita campos personalizados predeterminados</h3>
    <p className="mt-1 text-sm text-navy-700">
      Elige hasta cuatro datos de la factura para definirlos como los campos personalizados predeterminados. Van en el
      documento junto al número y las fechas.
    </p>
    <div className="mt-4 space-y-3">
      {fields.map((key, index) => <div key={key} className="flex items-center gap-3">
        <Select value={key} aria-label={`Campo ${index + 1}`} className="flex-1 !py-2.5"
          onChange={(next) => setFields(fields.map((field, i) => (i === index ? next as DocumentField : field)))}
          options={[label(key), ...available].map((field) => ({ value: field.key, label: field.label }))} />
        <button type="button" onClick={() => setFields(fields.filter((_, i) => i !== index))} aria-label={`Quitar ${label(key).label}`}
          className="p-1 rounded text-navy-500 hover:text-danger-500"><TrashIcon /></button>
      </div>)}
    </div>
    {fields.length < MAX_DOCUMENT_FIELDS && <div className="relative mt-4">
      <button type="button" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen(true)}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-700 hover:text-link-500">
        <PlusIcon /> Agregar campo personalizado <ChevronDownIcon className="w-3.5 h-3.5" />
      </button>
      <Menu open={addOpen} onClose={() => setAddOpen(false)} className="left-0 top-7 w-72">
        {available.map((field) => <MenuItem key={field.key} onClick={() => { setFields([...fields, field.key]); setAddOpen(false) }}>{field.label}</MenuItem>)}
      </Menu>
    </div>}
  </Drawer>
}
