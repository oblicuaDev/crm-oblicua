import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import RecordOwnerSelect from '../../components/RecordOwnerSelect'
import { AboutCard, ActivityTimeline, AssociationCard, RecordActions, RecordGrid, type Related } from '../../components/record/RecordParts'
import { Avatar, Card, cop, formatDate, formatDateTime } from '../../components/ui'

export default function ContactDetail() {
  const { id = '' } = useParams()
  const { contacts, contactLoading, contactError, dealsForContact, stageById, companiesForContact } = useCrm()
  const contact = contacts.find((item) => item.id === id)
  const [noteOpen, setNoteOpen] = useState(false)
  if (contactLoading) return <p className="p-6 text-sm text-navy-500">Cargando contacto…</p>
  if (!contact) return <div className="p-6 text-sm text-navy-500">{contactError || 'Contacto no encontrado.'} <Link to="/contacts" className="text-teal-500">Volver a contactos</Link></div>

  // Las asociaciones persistentes llegan con la acción «Agregar».
  const relatedDeals: Related[] = dealsForContact(contact.id).map((deal) => ({
    id: deal.id, title: deal.name, subtitle: `${cop.format(deal.amount)} · ${stageById(deal.stageId)?.name ?? ''}`, to: `/deals/${deal.id}`,
  }))

  const relatedCompanies: Related[] = companiesForContact(contact.id).map((company) => ({
    id: company.id, title: company.name, subtitle: company.domain, to: `/companies/${company.id}`,
  }))

  return <>
    <RecordGrid
      back={<Link to="/contacts" className="inline-block text-sm text-teal-500 hover:text-teal-600 mb-4">← Contactos</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{contact.firstName} {contact.lastName}</h1>
            <a href={`mailto:${contact.email}`} className="block text-sm text-teal-500 break-all mt-0.5">{contact.email}</a>
          </div></div>
          <RecordActions onNote={() => setNoteOpen(true)} />
        </Card>
        <AboutCard>
          <div><p className="text-xs text-navy-500">Número telefónico</p><a href={`tel:${contact.phone}`} className="text-sm text-navy-700">{contact.phone}</a></div>
          <div><p className="text-xs text-navy-500 mb-0.5">Propietario del contacto</p><RecordOwnerSelect objectType="contact" recordId={contact.id} className="w-full" inline /></div>
          <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(contact.createdAt)}</p></div>
          <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{contact.lastActivityAt ? formatDateTime(contact.lastActivityAt) : '—'}</p></div>
          <CustomFields objectType="contact" objectId={contact.id} hideEmpty />
        </AboutCard>
      </>}
      center={<ActivityTimeline objectType="contact" objectId={contact.id} description="Notas y actividades relacionadas con este contacto." />}
      right={<>
        <AssociationCard title="Negocios" items={relatedDeals} />
        <AssociationCard title="Contactos" items={[]} />
        <AssociationCard title="Archivos adjuntos" items={[]} />
        <AssociationCard title="Empresas" items={relatedCompanies} />
      </>}
    />
    {noteOpen && <NoteComposer target={{ objectType: 'contact', id: contact.id }} onClose={() => setNoteOpen(false)} />}
  </>
}
