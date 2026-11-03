import { useState } from 'react'
import NoteComposer from './NoteComposer'
import TaskFormDrawer from './tasks/TaskFormDrawer'
import { RecordActions } from './record/RecordParts'
import { Link } from 'react-router-dom'
import { companyInitials } from '../lib/initials'
import CustomFields from './CustomFields'
import RecordOwnerSelect from './RecordOwnerSelect'
import { Avatar, Drawer, Field } from './ui'
import { formatDate, formatDateTime } from '../lib/format'
import { useRecord } from '../hooks/useRecordData'

export default function CompanyPreviewDrawer({ companyId, onClose }: { companyId: string | null; onClose: () => void }) {
  // Recuerda la última empresa para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(companyId)
  if (companyId && companyId !== lastId) setLastId(companyId)
  const company = useRecord('company', (companyId ?? lastId) ?? undefined).record

  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)

  return (<>
    <Drawer
      open={Boolean(companyId && company)}
      title="Vista previa"
      onClose={onClose}
    >
      {company && <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar initials={companyInitials(company.name)} size="lg" />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <Link to={`/companies/${company.id}`} className="font-semibold text-navy-700 hover:text-link-600 truncate">{company.name}</Link>
              <Link to={`/companies/${company.id}`} className="shrink-0 text-xs font-medium text-link-600 hover:underline">Ver empresa completa →</Link>
            </div>
            <a href={`https://${company.domain}`} target="_blank" rel="noopener noreferrer" className="block text-sm text-link-500 truncate">{company.domain} ↗</a>
          </div>
        </div>
        <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Acerca de esta empresa</p>
          <Field label="Dominio web" value={company.domain} />
          <Field label="Propietario de la empresa" value={<RecordOwnerSelect objectType="company" recordId={company.id} className="w-full" inline />} />
          <Field label="Creado" value={formatDate(company.createdAt)} />
          <Field label="Fecha de última actividad" value={company.lastActivityAt ? formatDateTime(company.lastActivityAt) : '—'} />
          <CustomFields objectType="company" objectId={company.id} hideEmpty />
        </div>
      </div>}
    </Drawer>
    {/* Fuera del panel: su transformación rompería la posición fija de la ventana. */}
    {noteOpen && company && <NoteComposer kind={noteOpen} target={{ objectType: 'company', id: company.id }} onClose={() => setNoteOpen(false)} />}
    {taskOpen && company && <TaskFormDrawer open links={[{ type: 'company', id: company.id }]} onClose={() => setTaskOpen(false)} />}
  </>)
}
