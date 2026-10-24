import { useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import RecordLayout, { type Association } from '../../components/RecordLayout'
import { Badge, Field, cop, formatDate } from '../../components/ui'
import { quoteTotals } from '../../types'

function ContactDetail() {
  const { id = '' } = useParams()
  const { contacts, companies, deals, tasks, quotes, userById } = useCrm()
  const contact = contacts.find((c) => c.id === id)

  if (!contact) return <div className="p-6 text-navy-500">Contacto no encontrado.</div>

  const company = companies.find((co) => co.id === contact.companyId)
  const owner = userById(contact.ownerId)

  const relatedDeals: Association[] = deals
    .filter((d) => d.contactIds.includes(contact.id))
    .map((d) => ({
      type: 'deal' as const,
      id: d.id,
      title: d.name,
      subtitle: `${cop.format(d.amount)} · ${d.stage}`,
      to: `/deals/${d.id}`,
    }))

  const relatedCompany: Association[] = company
    ? [
        {
          type: 'company' as const,
          id: company.id,
          title: company.name,
          subtitle: `${company.industry} · ${company.city}`,
          to: `/companies/${company.id}`,
        },
      ]
    : []

  const relatedQuotes: Association[] = quotes
    .filter((q) => q.contactId === contact.id)
    .map((q) => ({
      type: 'deal' as const,
      id: q.id,
      title: q.title,
      subtitle: `${q.number} · ${cop.format(quoteTotals(q).total)} · ${q.status}`,
      to: `/quotes/${q.id}`,
    }))

  const relatedTasks: Association[] = tasks
    .filter((t) => t.objectType === 'contact' && t.objectId === contact.id)
    .map((t) => ({
      type: 'task' as const,
      id: t.id,
      title: t.title,
      subtitle: `Vence ${formatDate(t.dueDate)} · ${t.status}`,
      to: '/tasks',
    }))

  return (
    <RecordLayout
      objectType="contact"
      objectId={contact.id}
      title={`${contact.firstName} ${contact.lastName}`}
      subtitle={contact.jobTitle}
      initials={`${contact.firstName[0]}${contact.lastName[0]}`}
      backTo="/contacts"
      backLabel="Contactos"
      fields={
        <>
          <Field label="Correo" value={contact.email} />
          <Field label="Número de teléfono" value={contact.phone} />
          <Field label="Cargo" value={contact.jobTitle} />
          <Field label="Empresa" value={company?.name} />
          <Field label="Ciudad" value={contact.city} />
          <Field label="Propietario del contacto" value={owner?.name} />
          <Field
            label="Etapa del ciclo de vida"
            value={<Badge tone="info">{contact.lifecycleStage}</Badge>}
          />
          <Field label="Estado del lead" value={<Badge>{contact.leadStatus}</Badge>} />
          <Field label="Fecha de creación" value={formatDate(contact.createdAt)} />
          <Field
            label="Último contacto"
            value={contact.lastContacted ? formatDate(contact.lastContacted) : '—'}
          />
        </>
      }
      associations={[
        { heading: 'Empresa', items: relatedCompany },
        { heading: 'Negocios', items: relatedDeals },
        { heading: 'Cotizaciones', items: relatedQuotes },
        { heading: 'Tareas', items: relatedTasks },
      ]}
    />
  )
}

export default ContactDetail
