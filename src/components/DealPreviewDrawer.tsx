import { useState } from 'react'
import { Link } from 'react-router-dom'
import { companyInitials } from '../lib/initials'
import CustomFields from './CustomFields'
import DealFields from './DealFields'
import NoteComposer from './NoteComposer'
import TaskFormDrawer from './tasks/TaskFormDrawer'
import { RecordActions } from './record/RecordParts'
import { Avatar, Drawer } from './ui'
import { cop } from '../lib/format'
import { useRecord } from '../hooks/useRecordData'

export default function DealPreviewDrawer({ dealId, onClose }: { dealId: string | null; onClose: () => void }) {
  // Recuerda el último negocio para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(dealId)
  if (dealId && dealId !== lastId) setLastId(dealId)
  const deal = useRecord('deal', (dealId ?? lastId) ?? undefined).record
  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)

  return (<>
    <Drawer open={Boolean(dealId && deal)} title="Vista previa" onClose={onClose}>
      {deal && <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar initials={companyInitials(deal.name)} size="lg" />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <Link to={`/deals/${deal.id}`} className="font-semibold text-navy-700 hover:text-link-600 truncate">{deal.name}</Link>
              <Link to={`/deals/${deal.id}`} className="shrink-0 text-xs font-medium text-link-600 hover:underline">Ver negocio completo →</Link>
            </div>
            <p className="text-sm text-navy-700">{cop.format(deal.amount)}</p>
          </div>
        </div>
        <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Acerca de este negocio</p>
          <DealFields deal={deal} />
          <CustomFields objectType="deal" objectId={deal.id} hideEmpty />
        </div>
      </div>}
    </Drawer>
    {/* Fuera del panel: su transformación rompería la posición fija de la ventana. */}
    {noteOpen && deal && <NoteComposer kind={noteOpen} target={{ objectType: 'deal', id: deal.id }} onClose={() => setNoteOpen(false)} />}
    {taskOpen && deal && <TaskFormDrawer open links={[{ type: 'deal', id: deal.id }]} onClose={() => setTaskOpen(false)} />}
  </>)
}
