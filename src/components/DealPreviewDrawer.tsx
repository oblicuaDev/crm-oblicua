import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { companyInitials } from '../lib/initials'
import CustomFields from './CustomFields'
import DealFields from './DealFields'
import NoteComposer from './NoteComposer'
import { RecordActions } from './record/RecordParts'
import { Avatar, Drawer, cop } from './ui'

export default function DealPreviewDrawer({ dealId, onClose }: { dealId: string | null; onClose: () => void }) {
  const { deals } = useCrm()
  // Recuerda el último negocio para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(dealId)
  if (dealId && dealId !== lastId) setLastId(dealId)
  const deal = deals.find((item) => item.id === (dealId ?? lastId))
  const [noteOpen, setNoteOpen] = useState(false)

  return (<>
    <Drawer open={Boolean(dealId && deal)} title="Vista previa" onClose={onClose}>
      {deal && <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar initials={companyInitials(deal.name)} size="lg" />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <Link to={`/deals/${deal.id}`} className="font-semibold text-navy-700 hover:text-teal-600 truncate">{deal.name}</Link>
              <Link to={`/deals/${deal.id}`} className="shrink-0 text-xs font-medium text-teal-600 hover:underline">Ver negocio completo →</Link>
            </div>
            <p className="text-sm text-navy-700">{cop.format(deal.amount)}</p>
          </div>
        </div>
        <RecordActions onNote={() => setNoteOpen(true)} />
        <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Acerca de este negocio</p>
          <DealFields deal={deal} />
          <CustomFields objectType="deal" objectId={deal.id} hideEmpty />
        </div>
      </div>}
    </Drawer>
    {/* Fuera del panel: su transformación rompería la posición fija de la ventana. */}
    {noteOpen && deal && <NoteComposer target={{ objectType: 'deal', id: deal.id }} onClose={() => setNoteOpen(false)} />}
  </>)
}
