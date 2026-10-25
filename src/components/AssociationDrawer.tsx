import { useMemo, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import type { AssociableType } from '../lib/associationRepository'
import { useRecordLinks } from '../hooks/useRecordData'
import { companyInitials } from '../lib/initials'
import NewCompanyDrawer from './NewCompanyDrawer'
import NewContactDrawer from './NewContactDrawer'
import NewDealDrawer from './NewDealDrawer'
import { Avatar, Button, Drawer, Input, cop } from './ui'

const labels: Record<AssociableType, { singular: string; plural: string }> = {
  contact: { singular: 'contacto', plural: 'contactos' },
  company: { singular: 'empresa', plural: 'empresas' },
  deal: { singular: 'negocio', plural: 'negocios' },
}

const normalize = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

type Option = { id: string; title: string; subtitle: string; initials: string }

/**
 * Asocia registros de cualquier tipo desde una ficha: buscar uno existente o
 * crearlo y dejarlo asociado en el mismo paso.
 */
export default function AssociationDrawer({ open, onClose, sourceType, sourceId, targetType }: {
  open: boolean
  onClose: () => void
  sourceType: AssociableType
  sourceId: string
  targetType: AssociableType
}) {
  const { contacts, companies, deals, stageById, associate } = useCrm()
  const { idsOf } = useRecordLinks(sourceType, sourceId)
  const toast = useToast()
  const [tab, setTab] = useState<'existing' | 'new'>('existing')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const label = labels[targetType]

  const options = useMemo<Option[]>(() => {
    const already = new Set(idsOf(targetType))
    // Ni los ya asociados ni el propio registro.
    const skip = (id: string) => already.has(id) || (sourceType === targetType && id === sourceId)
    if (targetType === 'contact') return contacts.filter((c) => !skip(c.id)).map((c) => ({
      id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, initials: `${c.firstName[0] ?? ''}${c.lastName[0] ?? ''}`,
    }))
    if (targetType === 'company') return companies.filter((c) => !skip(c.id)).map((c) => ({
      id: c.id, title: c.name, subtitle: c.domain, initials: companyInitials(c.name),
    }))
    return deals.filter((d) => !skip(d.id)).map((d) => ({
      id: d.id, title: d.name, subtitle: `${cop.format(d.amount)} · ${stageById(d.stageId)?.name ?? ''}`, initials: companyInitials(d.name),
    }))
  }, [contacts, companies, deals, stageById, idsOf, sourceType, sourceId, targetType])

  const results = useMemo(() => {
    const q = normalize(query.trim())
    return (q ? options.filter((o) => normalize(`${o.title} ${o.subtitle}`).includes(q)) : options).slice(0, 100)
  }, [options, query])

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
            className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === value ? 'border-orange-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>
            {text}
          </button>
        ))}
      </div>

      {tab === 'existing' ? <div className="space-y-3">
        <Input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Buscar ${label.plural}`} aria-label={`Buscar ${label.plural}`} />
        {results.length === 0 && <p className="py-6 text-center text-sm text-navy-500">
          {options.length === 0 ? `No hay ${label.plural} disponibles para asociar.` : `Ningún ${label.singular} coincide con «${query}».`}
          <button type="button" onClick={() => setTab('new')} className="block mx-auto mt-2 text-teal-600 hover:underline">Crear {label.singular} nuevo</button>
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
        {options.length > results.length && !query && <p className="text-xs text-navy-500">Mostrando los primeros 100. Usa el buscador para encontrar más.</p>}
      </div> : createForm}
    </Drawer>
  )
}
