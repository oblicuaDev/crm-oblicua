import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import { richTextPlain, sanitizeRichText } from '../../lib/richText'
import ContactOwnerSelect from '../../components/ContactOwnerSelect'
import { Avatar, Card, ConfirmDialog, Input, cop, formatDate, formatDateTime } from '../../components/ui'
import type { Activity, Contact } from '../../types'

type Related = { id: string; title: string; subtitle?: string; to?: string }

function AssociationCard({ title, items, onAdd }: { title: string; items: Related[]; onAdd?: () => void }) {
  return <Card className="overflow-hidden"><details open className="group">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
      <span className="whitespace-nowrap">{title} <span className="font-normal text-navy-500">({items.length})</span></span>
      <button type="button" onClick={(event) => { event.preventDefault(); onAdd?.() }}
        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-teal-600 hover:bg-canvas">
        <span className="text-base leading-none">+</span> Agregar
      </button>
    </summary>
    <div className="px-3 pb-3 space-y-2">
      {items.length === 0 && <p className="text-xs text-navy-500 px-1">Sin registros asociados.</p>}
      {items.map((item) => <div key={item.id} className="rounded-md border border-border-light p-2.5 hover:bg-canvas">
        {item.to ? <Link to={item.to} className="text-sm font-medium text-teal-500">{item.title}</Link> : <span className="text-sm font-medium text-navy-700">{item.title}</span>}
        {item.subtitle && <p className="text-xs text-navy-500 mt-0.5">{item.subtitle}</p>}
      </div>)}
    </div>
  </details></Card>
}

// Las cinco primeras van en la fila; el resto se despliega desde «Más».
const actions = [
  { icon: '✎', label: 'Nota', title: 'Crear nota' },
  { icon: '☑', label: 'Tarea', title: 'Asignar tarea' },
  { icon: '💬', label: 'WhatsApp', title: 'Registrar mensaje de WhatsApp' },
  { icon: '✉', label: 'Correo', title: 'Registrar correo' },
  { icon: '➤', label: 'Enviar', title: 'Enviar correo' },
  { icon: '📞', label: 'Llamada', title: 'Registrar llamada' },
  { icon: '📅', label: 'Reunión', title: 'Registrar reunión' },
]
const VISIBLE_ACTIONS = 5

function ContactActions({ onNote }: { onNote: () => void }) {
  const [more, setMore] = useState(false)
  const visible = actions.slice(0, VISIBLE_ACTIONS)
  const extra = actions.slice(VISIBLE_ACTIONS)
  return <div className="flex items-start gap-0.5 -mx-2">
    {visible.map((action) => {
      // Por ahora solo «Nota» está habilitada; las demás llegan en próximas etapas.
      const enabled = action.title === 'Crear nota'
      return <div key={action.title} className="flex flex-1 min-w-0 flex-col items-center gap-1 text-center">
      <button type="button" disabled={!enabled} onClick={enabled ? onNote : undefined} aria-label={action.title} title={enabled ? action.title : `${action.title} · próximamente`}
        className={`w-8 h-8 rounded-full border border-border-light text-sm ${enabled ? 'bg-white text-navy-700 hover:bg-canvas hover:border-border' : 'bg-canvas text-navy-500 cursor-not-allowed'}`}>{action.icon}</button>
      <span className="text-[9px] leading-tight tracking-tight text-navy-500 w-full whitespace-nowrap">{action.label}</span>
    </div>
    })}
    {extra.length > 0 && <div className="relative flex flex-1 min-w-0 flex-col items-center gap-1 text-center">
      <button type="button" onClick={() => setMore((v) => !v)} aria-label="Más acciones" aria-haspopup="menu" aria-expanded={more}
        className="w-8 h-8 rounded-full border border-border-light bg-white text-navy-700 text-sm hover:bg-canvas">⋯</button>
      <span className="text-[10px] leading-tight text-navy-500">Más</span>
      {more && <>
        <div className="fixed inset-0 z-10" onClick={() => setMore(false)} />
        <div role="menu" className="absolute right-0 top-10 z-20 w-48 bg-white border border-border-light rounded-lg shadow-lg py-1 text-left">
          {extra.map((action) => <button key={action.title} role="menuitem" type="button" disabled title="Próximamente"
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-navy-500 cursor-not-allowed">
            <span>{action.icon}</span>{action.title}
          </button>)}
        </div>
      </>}
    </div>}
  </div>
}

function ActivityActions({ activity }: { activity: Activity }) {
  const { currentUser, deleteActivity } = useCrm()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const isAuthor = activity.authorId === currentUser.id
  const label = activityLabels[activity.type].toLowerCase()

  async function remove() {
    setBusy(true)
    try {
      await deleteActivity(activity.id)
      toast.success(`${activityLabels[activity.type]} eliminada`)
      setConfirming(false)
    } catch {
      toast.error(`No se pudo eliminar la ${label}`, { description: isAuthor ? 'Revisa la conexión e inténtalo de nuevo.' : 'Solo su autor puede eliminarla.' })
    } finally { setBusy(false) }
  }

  return <div className="relative flex justify-end -mt-1 mb-1">
    <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
      className="text-xs font-medium text-teal-600 hover:underline">Acciones ▾</button>
    {open && <>
      <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
      <div role="menu" className="absolute right-0 top-6 z-20 w-40 bg-white border border-border-light rounded-lg shadow-lg py-1">
        <button role="menuitem" type="button" disabled={!isAuthor} title={isAuthor ? undefined : 'Solo el autor puede eliminarla'}
          onClick={() => { setOpen(false); setConfirming(true) }}
          className="w-full text-left px-3 py-2 text-sm text-[#d93f3f] hover:bg-canvas disabled:text-navy-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">Eliminar</button>
      </div>
    </>}
    <ConfirmDialog open={confirming} busy={busy} title={`Eliminar ${label}`}
      message={<>¿Seguro que quieres eliminar esta {label}? Dejará de verse en la cronología.</>}
      onConfirm={() => { void remove() }} onCancel={() => setConfirming(false)} />
  </div>
}

const normalizeText = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const activityLabels: Record<Activity['type'], string> = {
  note: 'Nota', call: 'Llamada', meeting: 'Reunión', email: 'Correo', whatsapp: 'WhatsApp',
}

function ContactTimeline({ contact, activities }: { contact: Contact; activities: Activity[] }) {
  const { userById } = useCrm()
  const [query, setQuery] = useState('')
  const all = activities.filter((activity) => activity.objectType === 'contact' && activity.objectId === contact.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const q = normalizeText(query.trim())
  // Busca en el texto visible, el asunto, el tipo y el autor de cada actividad.
  const entries = q ? all.filter((activity) => normalizeText([
    activity.html ? richTextPlain(activity.body) : activity.body,
    activity.subject ?? '',
    activityLabels[activity.type],
    userById(activity.authorId)?.name ?? '',
  ].join(' ')).includes(q)) : all
  return <section className="min-h-[350px]">
    <div className="border-b border-border-light pb-4 mb-4"><h2 className="text-lg font-semibold text-navy-700">Cronología</h2>
      <p className="text-xs text-navy-500 mt-1">Notas y actividades relacionadas con este contacto.</p></div>
    {all.length > 0 && <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
      placeholder="Buscar actividades" aria-label="Buscar actividades" className="mb-3" />}
    {all.length > 0 && entries.length === 0 && <p className="py-8 text-center text-sm text-navy-500">Ninguna actividad coincide con «{query}».</p>}
    {all.length === 0 ? <div className="py-16 text-center"><div className="text-3xl text-navy-300 mb-3">◷</div><p className="text-sm text-navy-500">Todavía no hay notas ni actividades.</p></div>
      : entries.length > 0 && <ol className="space-y-3">{entries.map((entry) => <li key={entry.id}>
        <details open className="group rounded-lg border border-border-light">
          <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3">
            <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
            <span className="text-sm font-semibold text-navy-700">{activityLabels[entry.type]} de {userById(entry.authorId)?.name ?? 'usuario no disponible'}</span>
            <time className="ml-auto text-xs text-navy-500">{formatDateTime(entry.createdAt)}</time>
          </summary>
          <div className="px-4 pb-4">
            <ActivityActions activity={entry} />
            {entry.subject && <p className="text-sm font-medium text-navy-700 mb-1">{entry.subject}</p>}
            {entry.html
              ? <div className="text-sm text-navy-700 [&_a]:text-teal-600 [&_a]:underline [&_p]:mb-1" dangerouslySetInnerHTML={{ __html: sanitizeRichText(entry.body) }} />
              : <p className="text-sm text-navy-700 whitespace-pre-wrap">{entry.body}</p>}
          </div>
        </details>
      </li>)}</ol>}
  </section>
}

export default function ContactDetail() {
  const { id = '' } = useParams()
  const { contacts, contactLoading, contactError, companies, deals, activities } = useCrm()
  const contact = contacts.find((item) => item.id === id)
  const [noteOpen, setNoteOpen] = useState(false)
  if (contactLoading) return <p className="p-6 text-sm text-navy-500">Cargando contacto…</p>
  if (!contact) return <div className="p-6 text-sm text-navy-500">{contactError || 'Contacto no encontrado.'} <Link to="/contacts" className="text-teal-500">Volver a contactos</Link></div>

  const company = companies.find((item) => item.id === contact.companyId)
  const relatedDeals: Related[] = deals.filter((deal) => deal.contactIds.includes(contact.id)).map((deal) => ({
    id: deal.id, title: deal.name, subtitle: `${cop.format(deal.amount)} · ${deal.stage}`, to: `/deals/${deal.id}`,
  }))
  const relatedContacts: Related[] = contact.companyId ? contacts.filter((item) => item.id !== contact.id && item.companyId === contact.companyId)
    .map((item) => ({ id: item.id, title: `${item.firstName} ${item.lastName}`, subtitle: item.email, to: `/contacts/${item.id}` })) : []
  const relatedCompanies: Related[] = company ? [{ id: company.id, title: company.name, to: `/companies/${company.id}` }] : []

  return <div className="p-6 max-w-[1600px] mx-auto">
    <Link to="/contacts" className="inline-block text-sm text-teal-500 hover:text-teal-600 mb-4">← Contactos</Link>
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_280px] gap-5 items-start">
      <aside className="space-y-4">
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{contact.firstName} {contact.lastName}</h1>
            <a href={`mailto:${contact.email}`} className="block text-sm text-teal-500 break-all mt-0.5">{contact.email}</a>
          </div></div>
          <ContactActions onNote={() => setNoteOpen(true)} />
        </Card>
        <Card className="overflow-hidden"><details open className="group">
          <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
            <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span><span>Acerca de</span>
          </summary>
          <div className="px-4 pb-4 space-y-3">
            <div><p className="text-xs text-navy-500">Número telefónico</p><a href={`tel:${contact.phone}`} className="text-sm text-navy-700">{contact.phone}</a></div>
            <div><p className="text-xs text-navy-500 mb-0.5">Propietario del contacto</p><ContactOwnerSelect contactId={contact.id} className="w-full" /></div>
            <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(contact.createdAt)}</p></div>
            <CustomFields objectType="contact" objectId={contact.id} hideEmpty />
          </div>
        </details></Card>
      </aside>
      <main><ContactTimeline contact={contact} activities={activities} /></main>
      {noteOpen && <NoteComposer contactId={contact.id} onClose={() => setNoteOpen(false)} />}
      <aside className="space-y-4 lg:col-span-2 xl:col-span-1">
        <AssociationCard title="Negocios" items={relatedDeals} />
        <AssociationCard title="Contactos" items={relatedContacts} />
        <AssociationCard title="Archivos adjuntos" items={[]} />
        <AssociationCard title="Empresas" items={relatedCompanies} />
      </aside>
    </div>
  </div>
}
