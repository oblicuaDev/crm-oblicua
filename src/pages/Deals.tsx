import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import NewDealDrawer from '../components/NewDealDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import DealPreviewDrawer from '../components/DealPreviewDrawer'
import PipelineRequiredModal from '../components/PipelineRequiredModal'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { dealErrorMessage } from '../lib/dealRepository'
import { dealImportConfig } from '../lib/recordExcel'
import { companyInitials } from '../lib/initials'
import { Avatar, Select, cop, formatDateTime } from '../components/ui'
import type { Deal } from '../types'

type View = 'board' | 'list'

function readView(): View {
  try { return localStorage.getItem('crm-deals-view') === 'list' ? 'list' : 'board' } catch { return 'board' }
}

export default function Deals() {
  const { deals, users, pipelines, stages, stagesFor, stageById, pipelineById, dealLoading, dealError, importDeals, moveDeal, currentUser } = useCrm()
  const toast = useToast()
  const [view, setView] = useState<View>(readView)
  // Vacío = todos los pipelines (solo en lista); el tablero siempre muestra uno.
  const [pipelineFilter, setPipelineFilter] = useState('')
  const [dragging, setDragging] = useState<string | null>(null)
  const boardPipeline = pipelines.some((p) => p.id === pipelineFilter) ? pipelineFilter : pipelines[0]?.id ?? ''
  const activePipeline = view === 'board' ? boardPipeline : pipelineFilter

  function changeView(next: View) {
    setView(next)
    try { localStorage.setItem('crm-deals-view', next) } catch { /* sin almacenamiento */ }
  }

  const records = activePipeline ? deals.filter((deal) => deal.pipelineId === activePipeline) : deals

  const columns: ListColumn<Deal>[] = [
    {
      key: 'name', label: 'Nombre del negocio', sortValue: (d) => d.name,
      render: (d, { openPreview }) => <NameCell to={`/deals/${d.id}`} label={d.name} onPreview={openPreview}
        avatar={<Avatar initials={companyInitials(d.name)} size="md" />} />,
    },
    // Cero a la izquierda para que el orden alfabético sea numérico.
    { key: 'amount', label: 'Valor del negocio', sortValue: (d) => String(d.amount).padStart(16, '0'), render: (d) => cop.format(d.amount) },
    { key: 'pipeline', label: 'Pipeline', sortValue: (d) => pipelineById(d.pipelineId)?.name ?? '', render: (d) => pipelineById(d.pipelineId)?.name ?? '—' },
    { key: 'stage', label: 'Etapa del negocio', sortValue: (d) => String(stageById(d.stageId)?.position ?? 0).padStart(4, '0'), render: (d) => stageById(d.stageId)?.name ?? '—' },
    {
      key: 'owner', label: 'Propietario', className: 'py-2 px-4',
      sortValue: (d) => users.find((user) => user.id === d.ownerId)?.name ?? '',
      render: (d) => <RecordOwnerSelect objectType="deal" recordId={d.id} />,
    },
    {
      key: 'lastActivityAt', label: 'Fecha de última actividad', className: 'py-3 px-4 text-navy-500',
      sortValue: (d) => d.lastActivityAt ?? '', render: (d) => (d.lastActivityAt ? formatDateTime(d.lastActivityAt) : '—'),
    },
    { key: 'createdAt', label: 'Fecha de creación', className: 'py-3 px-4 text-navy-500', render: (d) => formatDateTime(d.createdAt) },
  ]

  async function drop(stageId: string) {
    const dealId = dragging
    setDragging(null)
    const deal = deals.find((d) => d.id === dealId)
    if (!deal || deal.stageId === stageId) return
    try {
      await moveDeal(deal.id, stageId)
      toast.success('Negocio movido', { description: `${deal.name} → ${stageById(stageId)?.name}` })
    } catch (cause) {
      toast.error('No se pudo mover el negocio', { description: dealErrorMessage(cause) })
    }
  }

  const toolbar = <>
    {pipelines.length > 0 && <Select value={activePipeline} onChange={setPipelineFilter} aria-label="Pipeline"
      options={[...(view === 'list' ? [{ value: '', label: 'Todos los pipelines' }] : []), ...pipelines.map((p) => ({ value: p.id, label: p.name }))]} />}
    <div className="flex border border-border-light rounded-full overflow-hidden" role="group" aria-label="Vista">
      {(['board', 'list'] as View[]).map((option) => <button key={option} type="button" onClick={() => changeView(option)} aria-pressed={view === option}
        className={`px-3 py-1.5 text-sm ${view === option ? 'bg-navy-700 text-white' : 'bg-white text-navy-700 hover:bg-canvas'}`}>
        {option === 'board' ? 'Panel' : 'Lista'}
      </button>)}
    </div>
  </>

  return <RecordListPage<Deal>
    objectType="deal" title="Negocios" subtitle="Oportunidades de venta y la etapa en la que avanzan." plural="negocios"
    addLabel="Agregar negocios" ownerLabel="Propietario del negocio"
    records={records} loading={dealLoading} error={dealError}
    searchPlaceholder="Buscar por nombre del negocio"
    searchText={(d) => d.name}
    columns={columns}
    emptyMessage={pipelines.length ? 'Aún no hay negocios. Agrega el primero para comenzar.' : 'Configura un pipeline para empezar a crear negocios.'}
    toolbarExtra={toolbar}
    alternateView={view === 'board' ? (filtered, openPreview) => {
      const boardStages = stagesFor(boardPipeline)
      if (!boardStages.length) return <p className="rounded-lg border border-border-light p-8 text-center text-sm text-navy-500">{pipelines.length ? 'Este pipeline no tiene etapas.' : 'Aún no hay pipelines configurados.'}</p>
      return <div className="overflow-x-auto pb-2">
        <div className="flex gap-3 min-w-max items-start">
          {boardStages.map((stage) => {
            const stageDeals = filtered.filter((d) => d.stageId === stage.id)
            const total = stageDeals.reduce((sum, d) => sum + d.amount, 0)
            return <section key={stage.id} aria-label={stage.name}
              onDragOver={(event) => event.preventDefault()} onDrop={() => { void drop(stage.id) }}
              className={`w-72 shrink-0 rounded-lg border p-2 transition-colors ${dragging ? 'border-teal-500/40 bg-canvas' : 'border-border-light bg-canvas/60'}`}>
              <header className="px-2 pt-1 pb-2">
                <p className="text-sm font-semibold text-navy-700">{stage.name} <span className="font-normal text-navy-500">{stageDeals.length}</span></p>
                <p className="text-xs text-navy-500">{cop.format(total)}{stage.outcome !== 'open' && ` · ${stage.outcome === 'won' ? 'Ganado' : 'Perdido'}`}</p>
              </header>
              <div className="space-y-2 min-h-16">
                {stageDeals.map((deal) => <article key={deal.id} draggable onDragStart={() => setDragging(deal.id)} onDragEnd={() => setDragging(null)}
                  className={`group rounded-lg border border-border-light bg-white p-3 cursor-grab active:cursor-grabbing hover:border-border ${dragging === deal.id ? 'opacity-50' : ''}`}>
                  <button type="button" onClick={() => openPreview(deal.id)} className="block text-left text-sm font-medium text-teal-600 hover:underline leading-snug">{deal.name}</button>
                  <p className="text-xs text-navy-700 mt-1">{cop.format(deal.amount)}</p>
                  <p className="text-xs text-navy-500 mt-1">{users.find((u) => u.id === deal.ownerId)?.name ?? '—'}</p>
                </article>)}
              </div>
            </section>
          })}
        </div>
      </div>
    } : undefined}
    renderCreate={(open, onClose) => <NewDealDrawer key={String(open)} open={open} onClose={onClose} defaultPipelineId={activePipeline || undefined} />}
    renderImport={(open, onClose) => !pipelines.length
      ? <PipelineRequiredModal open={open} onClose={onClose} />
      : <ImportRecordsModal open={open} onClose={onClose} objectType="deal" config={dealImportConfig(pipelines, stages)}
          onImport={(rows, onProgress) => importDeals(rows.map(({ base, values }) => ({
            name: base.name, amount: Number(base.amount) || 0, pipelineId: base.pipeline, stageId: base.stage, ownerId: currentUser.id, values,
          })), onProgress)} />}
    renderPreview={(id, onClose) => <DealPreviewDrawer dealId={id} onClose={onClose} />}
  />
}
