import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import RecordAssociations from '../../components/record/RecordAssociations'
import RecordAttachments from '../../components/record/RecordAttachments'
import RecordOwnerSelect from '../../components/RecordOwnerSelect'
import { AboutCard, ActivityTimeline, RecordActions, RecordGrid } from '../../components/record/RecordParts'
import { Avatar, Card, formatDate, formatDateTime } from '../../components/ui'
import { companyInitials } from '../../lib/initials'

export default function CompanyDetail() {
  const { id = '' } = useParams()
  const { companies, companyLoading, companyError } = useCrm()
  const company = companies.find((item) => item.id === id)
  const [noteOpen, setNoteOpen] = useState(false)
  if (companyLoading) return <p className="p-6 text-sm text-navy-500">Cargando empresa…</p>
  if (!company) return <div className="p-6 text-sm text-navy-500">{companyError || 'Empresa no encontrada.'} <Link to="/companies" className="text-teal-500">Volver a empresas</Link></div>


  return <>
    <RecordGrid
      back={<Link to="/companies" className="inline-block text-sm text-teal-500 hover:text-teal-600 mb-4">← Empresas</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={companyInitials(company.name)} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{company.name}</h1>
            <a href={`https://${company.domain}`} target="_blank" rel="noopener noreferrer" className="block text-sm text-teal-500 break-all mt-0.5">{company.domain} ↗</a>
          </div></div>
          <RecordActions onNote={() => setNoteOpen(true)} />
        </Card>
        <AboutCard>
          <div><p className="text-xs text-navy-500 mb-0.5">Propietario de la empresa</p><RecordOwnerSelect objectType="company" recordId={company.id} className="w-full" inline /></div>
          <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(company.createdAt)}</p></div>
          <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{company.lastActivityAt ? formatDateTime(company.lastActivityAt) : '—'}</p></div>
          <CustomFields objectType="company" objectId={company.id} hideEmpty />
        </AboutCard>
      </>}
      center={<ActivityTimeline objectType="company" objectId={company.id} description="Notas y actividades relacionadas con esta empresa." />}
      right={<>
        <RecordAssociations sourceType="company" sourceId={company.id} targets={['contact', 'deal']} />
        <RecordAttachments objectType="company" objectId={company.id} />
      </>}
    />
    {noteOpen && <NoteComposer target={{ objectType: 'company', id: company.id }} onClose={() => setNoteOpen(false)} />}
  </>
}
