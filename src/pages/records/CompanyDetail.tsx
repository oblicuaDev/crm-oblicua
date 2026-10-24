import { useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import RecordLayout, { type Association } from '../../components/RecordLayout'
import { Badge, Field, cop, formatDate } from '../../components/ui'
import { quoteTotals } from '../../types'

function CompanyDetail() {
  const { id = '' } = useParams()
  const { companies, contacts, deals, tasks, quotes, userById } = useCrm()
  const company = companies.find((c) => c.id === id)

  if (!company) return <div className="p-6 text-navy-500">Empresa no encontrada.</div>

  const owner = userById(company.ownerId)

  const relatedContacts: Association[] = contacts
    .filter((c) => c.companyId === company.id)
    .map((c) => ({
      type: 'contact' as const,
      id: c.id,
      title: `${c.firstName} ${c.lastName}`,
      subtitle: c.jobTitle,
      to: `/contacts/${c.id}`,
    }))

  const relatedDeals: Association[] = deals
    .filter((d) => d.companyId === company.id)
    .map((d) => ({
      type: 'deal' as const,
      id: d.id,
      title: d.name,
      subtitle: `${cop.format(d.amount)} · ${d.stage}`,
      to: `/deals/${d.id}`,
    }))

  const relatedQuotes: Association[] = quotes
    .filter((q) => q.companyId === company.id)
    .map((q) => ({
      type: 'deal' as const,
      id: q.id,
      title: q.title,
      subtitle: `${q.number} · ${cop.format(quoteTotals(q).total)} · ${q.status}`,
      to: `/quotes/${q.id}`,
    }))

  const relatedTasks: Association[] = tasks
    .filter((t) => t.objectType === 'company' && t.objectId === company.id)
    .map((t) => ({
      type: 'task' as const,
      id: t.id,
      title: t.title,
      subtitle: `Vence ${formatDate(t.dueDate)} · ${t.status}`,
      to: '/tasks',
    }))

  return (
    <RecordLayout
      objectType="company"
      objectId={company.id}
      title={company.name}
      subtitle={company.domain}
      initials={company.name.slice(0, 2).toUpperCase()}
      backTo="/companies"
      backLabel="Empresas"
      fields={
        <>
          <Field label="Dominio" value={company.domain} />
          <Field label="Industria" value={company.industry} />
          <Field label="Teléfono" value={company.phone} />
          <Field label="Ciudad" value={company.city} />
          <Field label="Número de empleados" value={company.employees.toLocaleString('es-CO')} />
          <Field label="Propietario de la empresa" value={owner?.name} />
          <Field
            label="Etapa del ciclo de vida"
            value={<Badge tone="info">{company.lifecycleStage}</Badge>}
          />
          <Field label="Fecha de creación" value={formatDate(company.createdAt)} />
        </>
      }
      associations={[
        { heading: 'Contactos', items: relatedContacts },
        { heading: 'Negocios', items: relatedDeals },
        { heading: 'Cotizaciones', items: relatedQuotes },
        { heading: 'Tareas', items: relatedTasks },
      ]}
    />
  )
}

export default CompanyDetail
