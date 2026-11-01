import { useMemo, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import type { AssociableType, LinkableType } from '../lib/associationRepository'
import { useRecordLinks, useRecordSearch } from '../hooks/useRecordData'
import { companyInitials } from '../lib/initials'
import NewCompanyDrawer from './NewCompanyDrawer'
import NewContactDrawer from './NewContactDrawer'
import NewDealDrawer from './NewDealDrawer'
import { Avatar, Button, Drawer, Input } from './ui'
import { cop } from '../lib/format'
import type { RecordOf } from '../lib/recordQueries'

const labels: Record<AssociableType, { singular: string; plural: string }> = {
  contact: { singular: 'contacto', plural: 'contactos' },
  company: { singular: 'empresa', plural: 'empresas' },
  deal: { singular: 'negocio', plural: 'negocios' },
}

type Option = { id: string; title: string; subtitle: string; initials: string }

/**
 * Asocia registros de cualquier tipo desde una ficha: buscar uno existente o
 * crearlo y dejarlo asociado en el mismo paso.
 */
export default function AssociationDrawer({ open, onClose, sourceType, sourceId, targetType }: {
  open: boolean
  onClose: () => void
  sourceType: LinkableType
  sourceId: string
  targetType: AssociableType
}) {
  const { stageById, associate } = useCrm()
  const { idsOf } = useRecordLinks(sourceType, sourceId)
  const toast = useToast()
  const [tab, setTab] = useState<'existing' | 'new'>('existing')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const label = labels[targetType]
  // Búsqueda en la base: sin texto, los primeros 100 por nombre.
  const search = useRecordSearch(targetType, query, 100)

  const results = useMemo<Option[]>(() => {
    const already = new Set(idsOf(targetType))
    // Ni los ya asociados ni el propio registro.
    const skip = (id: string) => already.has(id) || (sourceType === targetType && id === sourceId)
    const records = search.records.filter((record) => !skip(record.id))
    if (targetType === 'contact') return (records as RecordOf<'contact'>[]).map((c) => ({
      id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, initials: `${c.firstName[0] ?? ''}${c.lastName[0] ?? ''}`,
    }))
    if (targetType === 'company') return (records as RecordOf<'company'>[]).map((c) => ({
      id: c.id, title: c.name, subtitle: c.domain, initials: companyInitials(c.name),
    }))
    return (records as RecordOf<'deal'>[]).map((d) => ({
      id: d.id, title: d.name, subtitle: `${cop.format(d.amount)} · ${stageById(d.stageId)?.name ?? ''}`, initials: companyInitials(d.name),
    }))
  }, [search.records, stageById, idsOf, sourceType, sourceId, targetType])

  function close() {
    setQuery('')
    setSelected(new Set())
    setTab('existing')
    onClose()
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function associateSelected() {
    if (!selected.size) return
    setBusy(true)
    try {
      for (const id of selected) await associate(sourceType, sourceId, targetType, id)
      toast.success(selected.size === 1 ? 'Asociación creada' : `${selected.size} asociaciones creadas`)
      close()
    } catch {
      toast.error('No se pudo crear la asociación', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    } finally { setBusy(false) }
  }

  // Al crear desde la pestaña «Crear nuevo», el registro queda asociado de una vez.
  const onCreated = (id: string) => associate(sourceType, sourceId, targetType, id)
  const createForm = targetType === 'contact'
    ? <NewContactDrawer open embedded onClose={close} onCreated={onCreated} />
    : targetType === 'company'
      ? <NewCompanyDrawer open embedded onClose={close} onCreated={onCreated} />
      : <NewDealDrawer open embedded onClose={close} onCreated={onCreated} />

  return (
    <Drawer
      open={open}
      title={`Asociar ${label.plural}`}
      onClose={close}
      footer={tab === 'existing' && <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-navy-500">{selected.size ? `${selected.size} seleccionado${selected.size === 1 ? '' : 's'}` : ''}</span>
        <Button type="button" onClick={close}>Cancelar</Button>
        <Button type="button" variant="primary" disabled={!selected.size || busy} onClick={() => { void associateSelected() }}>
          {busy ? 'Asociando…' : 'Asociar'}
        </Button>
      </div>}
    >
      <div role="tablist" className="flex gap-1 border-b border-border-light -mt-1 mb-4">
        {([['existing', 'Agregar existente'], ['new', 'Crear nuevo']] as const).map(([value, text]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
            className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === value ? 'border-accent-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>
            {text}
          </button>
        ))}
      </div>

      {tab === 'existing' ? <div className="space-y-3">
        <Input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Buscar ${label.plural}`} aria-label={`Buscar ${label.plural}`} />
        {search.loading && results.length === 0 && <p className="py-6 text-center text-sm text-navy-500">Buscando…</p>}
        {!search.loading && results.length === 0 && <p className="py-6 text-center text-sm text-navy-500">
          {query.trim() ? `Ningún ${label.singular} coincide con «${query}».` : `No hay ${label.plural} disponibles para asociar.`}
          <button type="button" onClick={() => setTab('new')} className="block mx-auto mt-2 text-link-600 hover:underline">Crear {label.singular} nuevo</button>
        </p>}
        <ul className="divide-y divide-border-light rounded-lg border border-border-light">
          {results.map((option) => <li key={option.id}>
            <label className="flex items-center gap-3 px-3 py-2 hover:bg-canvas">
              <input type="checkbox" checked={selected.has(option.id)} onChange={() => toggle(option.id)} />
              <Avatar initials={option.initials} size="sm" />
              <span className="min-w-0">
                <span className="block text-sm text-navy-700 truncate">{option.title}</span>
                <span className="block text-xs text-navy-500 truncate">{option.subtitle}</span>
              </span>
            </label>
          </li>)}
        </ul>
        {search.total > search.records.length && <p className="text-xs text-navy-500">Mostrando {search.records.length} de {search.total}. Usa el buscador para encontrar más.</p>}
      </div> : createForm}
    </Drawer>
  )
}
