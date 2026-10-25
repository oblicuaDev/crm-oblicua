import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import CustomFields from '../../components/CustomFields'
import { Avatar, Badge, Card, cop, formatDate, formatDateTime } from '../../components/ui'
import type { Activity, Contact } from '../../types'

type Related = { id: string; title: string; subtitle?: string; to?: string }

function AssociationCard({ title, items }: { title: string; items: Related[] }) {
  return <Card className="overflow-hidden"><details open>
    <summary className="cursor-pointer list-none flex items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-navy-700">
      <span>{title} <span className="font-normal text-navy-500">({items.length})</span></span><span className="text-navy-500">⌄</span>
    </summary>
    <div className="border-t border-border-light p-3 space-y-2">
      {items.length === 0 && <p className="text-xs text-navy-500 px-1">Sin registros asociados.</p>}
      {items.map((item) => <div key={item.id} className="rounded-md border border-border-light p-2.5 hover:bg-canvas">
        {item.to ? <Link to={item.to} className="text-sm font-medium text-teal-500">{item.title}</Link> : <span className="text-sm font-medium text-navy-700">{item.title}</span>}
        {item.subtitle && <p className="text-xs text-navy-500 mt-0.5">{item.subtitle}</p>}
      </div>)}
    </div>
  </details></Card>
}

const actions = [
  { icon: '✎', label: 'Crear nota' },
  { icon: '☑', label: 'Asignar tarea' },
  { icon: '💬', label: 'Registrar mensaje de WhatsApp' },
  { icon: '✉', label: 'Registrar correo' },
  { icon: '➤', label: 'Enviar correo' },
]

function ContactTimeline({ contact, activities }: { contact: Contact; activities: Activity[] }) {
  const entries = activities.filter((activity) => activity.objectType === 'contact' && activity.objectId === contact.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return <Card className="p-5 min-h-[350px]">
    <div className="border-b border-border-light pb-4 mb-5"><h2 className="font-semibold text-navy-700">Cronología</h2>
      <p className="text-xs text-navy-500 mt-1">Notas y actividades relacionadas con este contacto.</p></div>
    {entries.length === 0 ? <div className="py-16 text-center"><div className="text-3xl text-navy-300 mb-3">◷</div><p className="text-sm text-navy-500">Todavía no hay notas ni actividades.</p></div>
      : <ol className="border-l border-border-light ml-2 space-y-5">{entries.map((entry) => <li key={entry.id} className="relative pl-5">
        <span className="absolute -left-1.5 top-1.5 w-3 h-3 rounded-full bg-teal-500 border-2 border-white" />
        <div className="rounded-lg border border-border-light p-4"><div className="flex items-center gap-2 mb-2"><Badge tone="info">{entry.type === 'note' ? 'Nota' : entry.type === 'whatsapp' ? 'WhatsApp' : entry.type === 'email' ? 'Correo' : entry.type === 'call' ? 'Llamada' : 'Reunión'}</Badge><time className="ml-auto text-xs text-navy-500">{formatDateTime(entry.createdAt)}</time></div>
          {entry.subject && <p className="text-sm font-medium text-navy-700 mb-1">{entry.subject}</p>}<p className="text-sm text-navy-700 whitespace-pre-wrap">{entry.body}</p></div>
      </li>)}</ol>}
  </Card>
}

export default function ContactDetail() {
  const { id = '' } = useParams()
  const { contacts, contactLoading, contactError, companies, deals, activities } = useCrm()
  const contact = contacts.find((item) => item.id === id)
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
        <Card className="p-5"><div className="flex items-center gap-3 mb-4"><Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" /><div><h1 className="font-semibold text-navy-700 leading-tight">{contact.firstName} {contact.lastName}</h1><p className="text-xs text-navy-500 mt-1">Creado el {formatDate(contact.createdAt)}</p></div></div>
          <div className="border-t border-border-light pt-4 space-y-3">
            <div><p className="text-xs text-navy-500">Correo electrónico</p><a href={`mailto:${contact.email}`} className="text-sm text-teal-500 break-all">{contact.email}</a></div>
            <div><p className="text-xs text-navy-500">Número telefónico</p><a href={`tel:${contact.phone}`} className="text-sm text-navy-700">{contact.phone}</a></div>
          </div>
        </Card>
        <Card className="p-4"><h2 className="text-sm font-semibold text-navy-700 mb-3">Acciones</h2><div className="grid grid-cols-3 gap-3">
          {actions.map((action) => <div key={action.label} className="flex flex-col items-center gap-1.5 text-center">
            <button type="button" disabled aria-label={action.label} title="Próximamente" className="w-10 h-10 rounded-full border border-border-light bg-canvas text-navy-500 text-lg cursor-not-allowed">{action.icon}</button>
            <span className="text-[10px] leading-tight text-navy-500">{action.label}</span>
          </div>)}
        </div></Card>
        <Card className="p-4"><h2 className="text-sm font-semibold text-navy-700 mb-3">Campos personalizados</h2><CustomFields objectType="contact" objectId={contact.id} /></Card>
      </aside>
      <main><ContactTimeline contact={contact} activities={activities} /></main>
      <aside className="space-y-4 lg:col-span-2 xl:col-span-1">
        <AssociationCard title="Negocios asociados" items={relatedDeals} />
        <AssociationCard title="Contactos asociados" items={relatedContacts} />
        <AssociationCard title="Archivos adjuntos" items={[]} />
        <AssociationCard title="Empresas asociadas" items={relatedCompanies} />
      </aside>
    </div>
  </div>
}
