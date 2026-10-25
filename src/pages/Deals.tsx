import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useDealsLinks } from '../hooks/useRecordData'
import { useToast } from '../context/ToastContext'
import NewDealDrawer from '../components/NewDealDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import DealPreviewDrawer from '../components/DealPreviewDrawer'
import PipelineRequiredModal from '../components/PipelineRequiredModal'
import NoteComposer from '../components/NoteComposer'
import { ENABLED_ACTIONS, RECORD_ACTIONS } from '../components/record/actions'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { dealErrorMessage } from '../lib/dealRepository'
import { dealImportConfig } from '../lib/recordExcel'
import { companyInitials } from '../lib/initials'
import { Avatar, Select, Tooltip, cop, formatDateTime } from '../components/ui'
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
  // Negocio para el que se escribe una nota desde la tarjeta.
  const [noteDealId, setNoteDealId] = useState<string | null>(null)
  const boardPipeline = pipelines.some((p) => p.id === pipelineFilter) ? pipelineFilter : pipelines[0]?.id ?? ''
  const activePipeline = view === 'board' ? boardPipeline : pipelineFilter

  function changeView(next: View) {
    setView(next)
    try { localStorage.setItem('crm-deals-view', next) } catch { /* sin almacenamiento */ }
  }

  const records = activePipeline ? deals.filter((deal) => deal.pipelineId === activePipeline) : deals
  // Asociaciones de los negocios del tablero en una sola consulta (no las de toda la cuenta).
  const boardLinks = useDealsLinks(view === 'board' ? records.map((deal) => deal.id) : [])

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

  return <>
  <RecordListPage<Deal>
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
            // Media del valor de los negocios de la etapa (redondeada a peso entero).
            const average = stageDeals.length ? Math.round(total / stageDeals.length) : 0
            return <section key={stage.id} aria-label={stage.name}
              onDragOver={(event) => event.preventDefault()} onDrop={() => { void drop(stage.id) }}
              className={`w-72 shrink-0 rounded-lg border p-2 transition-colors ${dragging ? 'border-teal-500/40 bg-canvas' : 'border-border-light bg-canvas/60'}`}>
              <header className="px-2 pt-1 pb-2">
                <p className="text-sm font-semibold text-navy-700">{stage.name} <span className="font-normal text-navy-500">{stageDeals.length}</span></p>
                {stage.outcome !== 'open' && <p className="text-xs text-navy-500">{stage.outcome === 'won' ? 'Cierre ganado' : 'Cierre perdido'}</p>}
                <dl className="mt-1 space-y-0.5 text-xs">
                  <div className="flex justify-between gap-2"><dt className="text-navy-500">Cantidad total</dt><dd className="font-medium text-navy-700">{cop.format(total)}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-navy-500">Cantidad promedio</dt><dd className="font-medium text-navy-700">{cop.format(average)}</dd></div>
                </dl>
              </header>
              <div className="space-y-2 min-h-16">
                {/* Clic en la tarjeta: vista previa. Clic en el título: ficha completa. */}
                {stageDeals.map((deal) => <article key={deal.id} draggable onDragStart={() => setDragging(deal.id)} onDragEnd={() => setDragging(null)}
                  role="button" tabIndex={0} aria-label={`Vista previa de ${deal.name}`}
                  onClick={() => openPreview(deal.id)}
                  onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openPreview(deal.id) } }}
                  className={`group rounded-lg border border-border-light bg-white p-3 cursor-pointer active:cursor-grabbing hover:border-border hover:shadow-sm focus:outline-none focus-visible:border-teal-500 ${dragging === deal.id ? 'opacity-50' : ''}`}>
                  <Link to={`/deals/${deal.id}`} onClick={(event) => event.stopPropagation()} draggable={false}
                    className="block text-sm font-medium text-teal-600 hover:underline leading-snug">{deal.name}</Link>
                  <p className="text-xs text-navy-700 mt-1">{cop.format(deal.amount)}</p>
                  <p className="text-xs text-navy-500 mt-1">{users.find((u) => u.id === deal.ownerId)?.name ?? '—'}</p>
                  <DealCardAssociations dealId={deal.id} links={boardLinks} />
                  <DealCardActions dealName={deal.name} onNote={() => setNoteDealId(deal.id)} />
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
  {noteDealId && <NoteComposer key={noteDealId} target={{ objectType: 'deal', id: noteDealId }} onClose={() => setNoteDealId(null)} />}
  </>
}

/** Contactos y empresas asociados, bajo una línea divisoria; cada nombre lleva a su ficha. */
function DealCardAssociations({ dealId, links }: { dealId: string; links: ReturnType<typeof useDealsLinks> }) {
  const { contacts, companies } = useCrm()
  const companyIds = new Set(links.companies.filter((l) => l.dealId === dealId).map((l) => l.id))
  const contactIds = new Set(links.contacts.filter((l) => l.dealId === dealId).map((l) => l.id))
  const items = [
    ...companies.filter((c) => companyIds.has(c.id)).map((c) => ({ key: `co-${c.id}`, icon: '🏢', label: c.name, to: `/companies/${c.id}` })),
    ...contacts.filter((c) => contactIds.has(c.id)).map((c) => ({ key: `c-${c.id}`, icon: '👤', label: `${c.firstName} ${c.lastName}`, to: `/contacts/${c.id}` })),
  ]
  if (!items.length) return null
  return <ul className="mt-2 pt-2 border-t border-border-light space-y-1">
    {items.map((item) => <li key={item.key} className="flex items-center gap-1.5 text-xs min-w-0">
      <span aria-hidden="true">{item.icon}</span>
      <Link to={item.to} onClick={(event) => event.stopPropagation()} draggable={false}
        className="truncate text-teal-600 hover:underline">{item.label}</Link>
    </li>)}
  </ul>
}

/** Acciones rápidas al pie de la tarjeta: solo el ícono, alineadas a la derecha. */
function DealCardActions({ dealName, onNote }: { dealName: string; onNote: () => void }) {
  return <div className="mt-2 flex items-center justify-end gap-0.5 -mr-1" onClick={(event) => event.stopPropagation()}>
    {RECORD_ACTIONS.slice(0, 5).map((action) => {
      const enabled = ENABLED_ACTIONS.has(action.key)
      return <Tooltip key={action.key} label={enabled ? action.title : `${action.title} · próximamente`}>
        <button type="button" disabled={!enabled} draggable={false}
          onClick={enabled && action.key === 'note' ? onNote : undefined}
          aria-label={`${action.title} en ${dealName}`}
          className="w-6 h-6 rounded text-xs leading-none text-navy-500 transition-colors hover:bg-canvas hover:text-navy-700 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-navy-500">
          {action.icon}
        </button>
      </Tooltip>
    })}
  </div>
}
