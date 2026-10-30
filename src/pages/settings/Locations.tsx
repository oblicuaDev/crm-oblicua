import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  type Location, type LocationInput,
  fetchLocations, createLocation, updateLocation, deleteLocation,
} from '../../lib/locationsRepository'
import { Button, Card, Drawer, Input } from '../../components/ui'

const EMPTY: LocationInput = { name: '', address: '', phone: '', email: '', active: true }

function LocationForm({
  value,
  onChange,
}: {
  value: LocationInput
  onChange: (v: LocationInput) => void
}) {
  return (
    <div className="space-y-4">
      <label className="block text-sm text-navy-700">
        Nombre *
        <Input
          className="mt-1"
          required
          maxLength={120}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          placeholder="Sede principal"
        />
      </label>
      <label className="block text-sm text-navy-700">
        Dirección
        <Input
          className="mt-1"
          maxLength={300}
          value={value.address ?? ''}
          onChange={(e) => onChange({ ...value, address: e.target.value || null })}
          placeholder="Calle 123 # 45-67, Bogotá"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm text-navy-700">
          Teléfono
          <Input
            className="mt-1"
            maxLength={30}
            value={value.phone ?? ''}
            onChange={(e) => onChange({ ...value, phone: e.target.value || null })}
            placeholder="+57 601 000 0000"
          />
        </label>
        <label className="block text-sm text-navy-700">
          Correo
          <Input
            className="mt-1"
            type="email"
            maxLength={200}
            value={value.email ?? ''}
            onChange={(e) => onChange({ ...value, email: e.target.value || null })}
            placeholder="sede@empresa.com"
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-navy-700 cursor-pointer">
        <input
          type="checkbox"
          checked={value.active}
          onChange={(e) => onChange({ ...value, active: e.target.checked })}
          className="h-4 w-4 rounded accent-link-500"
        />
        Sede activa
      </label>
    </div>
  )
}

export default function Locations() {
  const { organization, profile } = useAuth()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'

  const [locations, setLocations]   = useState<Location[]>([])
  const [loading,   setLoading]     = useState(true)
  const [loadError, setLoadError]   = useState('')

  const [drawerOpen,  setDrawerOpen]  = useState(false)
  const [editing,     setEditing]     = useState<Location | null>(null)
  const [form,        setForm]        = useState<LocationInput>(EMPTY)
  const [busy,        setBusy]        = useState(false)
  const [formError,   setFormError]   = useState('')
  const [deleteId,    setDeleteId]    = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try { setLocations(await fetchLocations()) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'No se pudieron cargar las sedes.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  function openCreate() {
    setEditing(null)
    setForm(EMPTY)
    setFormError('')
    setDrawerOpen(true)
  }

  function openEdit(loc: Location) {
    setEditing(loc)
    setForm({ name: loc.name, address: loc.address, phone: loc.phone, email: loc.email, active: loc.active })
    setFormError('')
    setDrawerOpen(true)
  }

  function closeDrawer() {
    setDrawerOpen(false)
    setEditing(null)
    setFormError('')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!organization) return
    setBusy(true)
    setFormError('')
    try {
      if (editing) {
        await updateLocation(editing.id, form)
      } else {
        await createLocation(organization.id, form)
      }
      closeDrawer()
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar la sede.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(id: string) {
    setBusy(true)
    try { await deleteLocation(id); setDeleteId(null); await load() }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'No se pudo eliminar la sede.') }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-navy-700">Sedes</h2>
          <p className="text-sm text-navy-500 mt-0.5">Sucursales u oficinas de la organización disponibles en el CRM.</p>
        </div>
        {isAdmin && (
          <Button variant="primary" onClick={openCreate}>+ Nueva sede</Button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-navy-500">Cargando sedes…</p>
      ) : loadError ? (
        <p role="alert" className="text-sm text-danger-500">{loadError}</p>
      ) : locations.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm text-navy-500">Aún no hay sedes. {isAdmin && 'Crea la primera con el botón de arriba.'}</p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border-light">
            {locations.map((loc) => (
              <li key={loc.id} className={`flex items-start gap-3 px-4 py-3 ${!loc.active ? 'opacity-50' : ''}`}>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-navy-700 flex items-center gap-2">
                    {loc.name}
                    {!loc.active && <span className="text-xs text-navy-400">(inactiva)</span>}
                  </p>
                  {loc.address && <p className="text-xs text-navy-500 mt-0.5">{loc.address}</p>}
                  <p className="text-xs text-navy-400 mt-0.5">
                    {[loc.phone, loc.email].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(loc)}
                      className="text-xs text-link-500 hover:text-link-700 border-0 bg-transparent focus:outline-none"
                    >
                      Editar
                    </button>
                    {deleteId === loc.id ? (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => { void handleDelete(loc.id) }}
                          className="text-xs text-danger-500 hover:text-danger-700 border-0 bg-transparent focus:outline-none"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteId(null)}
                          className="text-xs text-navy-400 hover:text-navy-600 border-0 bg-transparent focus:outline-none"
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteId(loc.id)}
                        className="text-xs text-danger-500 hover:text-danger-700 border-0 bg-transparent focus:outline-none"
                      >
                        Eliminar
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Drawer
        open={drawerOpen}
        title={editing ? 'Editar sede' : 'Nueva sede'}
        onClose={closeDrawer}
        footer={
          <div className="flex items-center justify-between gap-3">
            <Button variant="secondary" onClick={closeDrawer}>Cancelar</Button>
            <Button variant="primary" form="location-form" type="submit" disabled={busy}>
              {busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear sede'}
            </Button>
          </div>
        }
      >
        <form id="location-form" onSubmit={(e) => { void handleSubmit(e) }}>
          <LocationForm value={form} onChange={setForm} />
          {formError && <p role="alert" className="text-sm text-danger-500 mt-4">{formError}</p>}
        </form>
      </Drawer>
    </div>
  )
}
