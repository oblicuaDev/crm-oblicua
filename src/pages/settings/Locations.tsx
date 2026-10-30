import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import {
  COMPANY_FIELDS, archiveLocation, hasCompanyInfo, locationErrorMessage, saveLocation, setMemberLocation, useLocations, type Location,
} from '../../lib/locations'
import { useInvoicePresets } from '../../lib/invoiceSettings'
import { Badge, Button, Card, ConfirmDialog, Drawer, Input, Select } from '../../components/ui'
import { PageLoading } from '../../layouts/AppLayout'

type Draft = Omit<Location, 'id'> & { id: string | null }

const EMPTY: Draft = {
  id: null, name: '', presetId: null, isActive: true,
  companyName: '', addressLine1: '', addressLine2: '', city: '', state: '', postalCode: '', country: 'Colombia',
}

/**
 * Sedes de la cuenta: son los puntos de venta de las facturas. Cada una puede
 * llevar sus datos de empresa para el documento, el ajuste preestablecido con
 * que factura y los usuarios que facturan desde ella.
 */
export default function Locations() {
  const [version, setVersion] = useState(0)
  const { locations, memberLocations, loading } = useLocations(version)
  const { presets } = useInvoicePresets()
  const { users } = useCrm()
  const [editing, setEditing] = useState<Draft | null>(null)

  const presetName = (id: string | null) => (id ? presets.find((preset) => preset.id === id)?.name ?? '—' : 'El predeterminado')
  const membersOf = (locationId: string) => users.filter((user) => memberLocations.get(user.id) === locationId)

  return <div className="space-y-5 max-w-5xl">
    <div className="flex items-start gap-4">
      <div>
        <h2 className="font-semibold text-navy-700">Sedes</h2>
        <p className="text-sm text-navy-500 mt-1 max-w-2xl">
          Las sedes son los <strong>puntos de venta</strong> de las facturas. Cada sede puede tener sus datos de empresa para el
          documento, el ajuste preestablecido con que factura y los usuarios que facturan desde ella: sus facturas nuevas se abren con
          esa sede. Una sede <em>inactiva</em> deja de ofrecerse en facturas nuevas.
        </p>
      </div>
      <Button variant="primary" className="ml-auto shrink-0" onClick={() => setEditing(EMPTY)}>Crear sede</Button>
    </div>

    {loading ? <PageLoading /> : <Card className="overflow-x-auto">
      {locations.length === 0
        ? <p className="p-8 text-center text-sm text-navy-500">Todavía no hay sedes. Crea la primera para elegirla al facturar.</p>
        : <table className="w-full text-sm min-w-[720px]">
          <thead><tr className="border-b border-border-light text-left text-navy-500">
            <th className="py-2.5 px-4 font-medium">Nombre</th>
            <th className="py-2.5 px-4 font-medium">Ciudad</th>
            <th className="py-2.5 px-4 font-medium">Ajuste preestablecido</th>
            <th className="py-2.5 px-4 font-medium">Usuarios</th>
            <th className="py-2.5 px-4 font-medium">Estado</th>
          </tr></thead>
          <tbody>{locations.map((location) => {
            const members = membersOf(location.id)
            return <tr key={location.id} className="border-b border-border-light last:border-0">
              <td className="py-2.5 px-4">
                <button type="button" onClick={() => setEditing(location)} className="font-medium text-link-500 hover:text-link-600 hover:underline text-left">{location.name}</button>
                {!hasCompanyInfo(location) && <p className="text-xs text-navy-500">Usa los datos de empresa del ajuste</p>}
              </td>
              <td className="py-2.5 px-4 text-navy-700">{location.city || '—'}</td>
              <td className="py-2.5 px-4 text-navy-700">{presetName(location.presetId)}</td>
              <td className="py-2.5 px-4 text-navy-700">{members.length ? members.map((user) => user.name).join(', ') : '—'}</td>
              <td className="py-2.5 px-4">{location.isActive ? <Badge tone="success">Activa</Badge> : <Badge>Inactiva</Badge>}</td>
            </tr>
          })}</tbody>
        </table>}
    </Card>}

    <LocationDrawer draft={editing} memberLocations={memberLocations} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); setVersion((v) => v + 1) }} />
  </div>
}

function LocationDrawer({ draft, memberLocations, onClose, onSaved }: {
  draft: Draft | null
  memberLocations: Map<string, string>
  onClose: () => void
  onSaved: () => void
}) {
  const { organization, currentUser } = useAuth()
  const { users } = useCrm()
  const { presets } = useInvoicePresets()
  const toast = useToast()
  const [form, setForm] = useState<Draft>(EMPTY)
  const [members, setMembers] = useState<string[]>([])
  const [shown, setShown] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Cada vez que se abre parte de la sede elegida y sus usuarios.
  if (draft !== shown) {
    setShown(draft)
    if (draft) {
      setForm(draft)
      setMembers(draft.id ? users.filter((user) => memberLocations.get(user.id) === draft.id).map((user) => user.id) : [])
    }
  }
  const set = (patch: Partial<Draft>) => setForm((prev) => ({ ...prev, ...patch }))
  const activeUsers = users.filter((user) => user.active)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!organization || !form.name.trim() || busy) return
    setBusy(true)
    try {
      const id = await saveLocation(organization.id, form)
      // Solo cambian los usuarios que se marcaron o desmarcaron (asignar mueve al usuario de su sede anterior).
      const before = new Set(users.filter((user) => memberLocations.get(user.id) === id).map((user) => user.id))
      for (const userId of members) if (!before.has(userId)) await setMemberLocation(organization.id, userId, id)
      for (const userId of before) if (!members.includes(userId)) await setMemberLocation(organization.id, userId, null)
      toast.success(form.id ? 'Sede actualizada' : 'Sede creada', { description: form.name.trim() })
      onSaved()
    } catch (cause) {
      toast.error('No se pudo guardar la sede', { description: locationErrorMessage(cause) })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!form.id || !currentUser) return
    setBusy(true)
    try {
      for (const userId of members) await setMemberLocation(organization!.id, userId, null)
      await archiveLocation(form.id, currentUser.id)
      toast.success('Sede eliminada', { description: form.name })
      setConfirmDelete(false)
      onSaved()
    } catch (cause) {
      toast.error('No se pudo eliminar la sede', { description: locationErrorMessage(cause) })
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Drawer open={draft !== null} title={form.id ? form.name || 'Sede' : 'Crear sede'} onClose={onClose}
      footer={<div className="flex flex-wrap gap-2">
        <Button type="submit" form="location-form" variant="primary" disabled={busy || !form.name.trim()}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        <Button onClick={onClose} disabled={busy}>Cancelar</Button>
        {form.id && <Button className="ml-auto !text-danger-500" onClick={() => setConfirmDelete(true)} disabled={busy}>Eliminar</Button>}
      </div>}>
      <form id="location-form" onSubmit={(event) => { void save(event) }} className="space-y-5">
        <label className="block">
          <span className="block text-sm font-semibold text-navy-700 mb-1.5">Nombre *</span>
          <Input required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ej. Visa Fácil Principal" />
          <span className="block text-xs text-navy-500 mt-1">Es el punto de venta que se guarda en sus facturas.</span>
        </label>
        <label className="block">
          <span className="block text-sm font-semibold text-navy-700 mb-1.5">Ajuste preestablecido</span>
          <Select value={form.presetId ?? ''} onChange={(value) => set({ presetId: value || null })} className="w-full"
            options={[{ value: '', label: 'El predeterminado de la cuenta' },
              ...presets.filter((preset) => preset.id).map((preset) => ({ value: preset.id!, label: preset.name }))]} />
          <span className="block text-xs text-navy-500 mt-1">Las facturas de esta sede se abren con este ajuste.</span>
        </label>
        <label className="flex items-center gap-2.5 text-sm text-navy-700">
          <input type="checkbox" className="w-4 h-4 accent-primary" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
          Activa (se ofrece en facturas nuevas)
        </label>

        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-navy-700">La información de la sede</legend>
          <p className="text-xs text-navy-500 -mt-2">Sale en el documento de sus facturas. Si la dejas vacía se usan los datos de empresa del ajuste preestablecido.</p>
          {COMPANY_FIELDS.map((field) => <label key={field.key} className="block">
            <span className="block text-sm text-navy-700 mb-1">{field.label}</span>
            <Input value={form[field.key]} maxLength={field.maxLength} onChange={(e) => set({ [field.key]: e.target.value })} />
          </label>)}
        </fieldset>

        <fieldset>
          <legend className="text-sm font-semibold text-navy-700">Usuarios de la sede</legend>
          <p className="text-xs text-navy-500 mb-2">Sus facturas nuevas se abren con esta sede. Cada usuario tiene una sola sede.</p>
          <div className="space-y-1.5 max-h-64 overflow-y-auto">{activeUsers.map((user) => {
            const elsewhere = memberLocations.get(user.id) && memberLocations.get(user.id) !== form.id
            return <label key={user.id} className="flex items-center gap-2 text-sm text-navy-700">
              <input type="checkbox" className="w-4 h-4 accent-primary" checked={members.includes(user.id)}
                onChange={(e) => setMembers((prev) => e.target.checked ? [...prev, user.id] : prev.filter((id) => id !== user.id))} />
              {user.name}
              {elsewhere && !members.includes(user.id) && <span className="text-xs text-navy-500">(en otra sede)</span>}
            </label>
          })}</div>
        </fieldset>
      </form>
    </Drawer>
    <ConfirmDialog open={confirmDelete} busy={busy} title="Eliminar sede" confirmLabel="Eliminar"
      message={<>¿Eliminar <strong>{form.name}</strong>? Las facturas que la usan conservan su punto de venta y sus usuarios quedan sin sede.</>}
      onCancel={() => setConfirmDelete(false)} onConfirm={() => { void remove() }} />
  </>
}
