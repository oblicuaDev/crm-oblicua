import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useDealStageSummary, useDealsLinks, useRecordList, useRecordsById } from '../hooks/useRecordData'
import { useToast } from '../context/ToastContext'
import NewDealDrawer from '../components/NewDealDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import DealPreviewDrawer from '../components/DealPreviewDrawer'
import PipelineRequiredModal from '../components/PipelineRequiredModal'
import NoteComposer from '../components/NoteComposer'
import TaskFormDrawer from '../components/tasks/TaskFormDrawer'
import { AVAILABLE_ACTIONS } from '../components/record/actions'
import { BuildingIcon, UserIcon } from '../components/icons'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { dealErrorMessage } from '../lib/dealRepository'
import { dealImportConfig } from '../lib/recordExcel'
import { companyInitials } from '../lib/initials'
import { Avatar, Select, Skeleton, Tooltip } from '../components/ui'
import { cop, formatDateTime } from '../lib/format'
import type { ListQuery } from '../lib/recordQueries'
import type { Deal, PipelineStage } from '../types'

type View = 'board' | 'list'
/** Acciones rápidas de las tarjetas del tablero. */
type CardAction = 'note' | 'call' | 'meeting' | 'whatsapp' | 'task'

function readView(): View {
  try { return localStorage.getItem('crm-deals-view') === 'list' ? 'list' : 'board' } catch { return 'board' }
}

export default function Deals() {
  const { pipelines, stages, stagesFor, stageById, pipelineById, configError, importDeals, currentUser } = useCrm()
  const [view, setView] = useState<View>(readView)
  // Vacío = todos los pipelines (solo en lista); el tablero siempre muestra uno.
  // `?pipeline=<id>` lo preselecciona (enlaces desde el inicio).
  const [params] = useSearchParams()
  const [pipelineFilter, setPipelineFilter] = useState(() => params.get('pipeline') ?? '')
  const boardPipeline = pipelines.some((p) => p.id === pipelineFilter) ? pipelineFilter : pipelines[0]?.id ?? ''
  const activePipeline = view === 'board' ? boardPipeline : pipelineFilter

  function changeView(next: View) {
    setView(next)
    try { localStorage.setItem('crm-deals-view', next) } catch { /* sin almacenamiento */ }
  }

  const columns: ListColumn<Deal>[] = [
    {
      key: 'name', label: 'Nombre del negocio', sortable: true,
      render: (d, { openPreview }) => <NameCell to={`/deals/${d.id}`} label={d.name} onPreview={openPreview}
        avatar={<Avatar initials={companyInitials(d.name)} size="md" />} />,
    },
    // Cero a la izquierda para que el orden alfabético sea numérico.
    { key: 'amount', label: 'Valor del negocio', sortable: true, render: (d) => cop.format(d.amount) },
    { key: 'pipeline', label: 'Pipeline', sortable: true, render: (d) => pipelineById(d.pipelineId)?.name ?? '—' },
    { key: 'stage', label: 'Etapa del negocio', sortable: true, render: (d) => stageById(d.stageId)?.name ?? '—' },
    {
      key: 'owner', label: 'Propietario', className: 'py-2 px-4',
      sortable: true,
      render: (d) => <RecordOwnerSelect objectType="deal" recordId={d.id} />,
    },
    {
      key: 'lastActivityAt', label: 'Fecha de última actividad', className: 'py-3 px-4 text-navy-500',
      sortable: true, render: (d) => (d.lastActivityAt ? formatDateTime(d.lastActivityAt) : '—'),
    },
    { key: 'createdAt', label: 'Fecha de creación', className: 'py-3 px-4 text-navy-500', render: (d) => formatDateTime(d.createdAt) },
  ]

  const toolbar = <>
    {pipelines.length > 0 && <Select value={activePipeline} onChange={setPipelineFilter} aria-label="Pipeline"
      options={[...(view === 'list' ? [{ value: '', label: 'Todos los pipelines' }] : []), ...pipelines.map((p) => ({ value: p.id, label: p.name }))]} />}
    <div className="flex border border-border-light rounded-full overflow-hidden" role="group" aria-label="Vista">
      {(['board', 'list'] as View[]).map((option) => <button key={option} type="button" onClick={() => changeView(option)} aria-pressed={view === option}
        className={`px-3 py-1.5 text-sm ${view === option ? 'bg-selected text-selected-text' : 'bg-card text-navy-700 hover:bg-canvas'}`}>
        {option === 'board' ? 'Panel' : 'Lista'}
      </button>)}
    </div>
  </>

  return <RecordListPage
    objectType="deal" title="Negocios" subtitle="Oportunidades de venta y la etapa en la que avanzan." plural="negocios" allLabel="Todos los negocios" mineLabel="Mis negocios"
    addLabel="Agregar negocios" ownerLabel="Propietario del negocio"
    baseQuery={{ pipelineId: activePipeline || undefined }} error={configError}
    searchPlaceholder="Buscar en todos los campos"
    columns={columns}
    emptyMessage={pipelines.length ? 'Aún no hay negocios. Agrega el primero para comenzar.' : 'Configura un pipeline para empezar a crear negocios.'}
    toolbarExtra={toolbar}
    alternateView={view === 'board' ? (query, openPreview) => {
      const boardStages = stagesFor(boardPipeline)
      if (!boardStages.length) return <p className="rounded-lg border border-border-light p-8 text-center text-sm text-navy-500">{pipelines.length ? 'Este pipeline no tiene etapas.' : 'Aún no hay pipelines configurados.'}</p>
      return <DealBoard stages={boardStages} query={query} openPreview={openPreview} />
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

const COLUMN_PAGE = 20

/** Tablero: totales por etapa calculados en la base y tarjetas de a 20 por columna. */
function DealBoard({ stages, query, openPreview }: { stages: PipelineStage[]; query: ListQuery; openPreview: (id: string) => void }) {
  const { moveDeal, recordOf, stageById } = useCrm()
  const toast = useToast()
  const { summary } = useDealStageSummary(query)
  const [dragging, setDragging] = useState<string | null>(null)
  // Negocio y acción (nota, llamada, reunión, WhatsApp o tarea) abiertos desde una tarjeta.
  const [composer, setComposer] = useState<{ dealId: string; kind: CardAction } | null>(null)

  async function drop(stageId: string) {
    const deal = dragging ? recordOf('deal', dragging) : undefined
    setDragging(null)
    if (!deal || deal.stageId === stageId) return
    try {
      await moveDeal(deal.id, stageId)
      toast.success('Negocio movido', { description: `${deal.name} → ${stageById(stageId)?.name}` })
    } catch (cause) {
      toast.error('No se pudo mover el negocio', { description: dealErrorMessage(cause) })
    }
  }

  return <div className="overflow-x-auto pb-2">
    <div className="flex gap-3 min-w-max items-start">
      {stages.map((stage) => <StageColumn key={stage.id} stage={stage} query={query} totals={summary.get(stage.id)}
        dragging={dragging} onDragStart={setDragging} onDrop={() => { void drop(stage.id) }}
        openPreview={openPreview} onAction={(dealId, kind) => setComposer({ dealId, kind })} />)}
    </div>
    {composer && composer.kind !== 'task' && <NoteComposer key={`${composer.kind}-${composer.dealId}`} kind={composer.kind} target={{ objectType: 'deal', id: composer.dealId }} onClose={() => setComposer(null)} />}
    {composer?.kind === 'task' && <TaskFormDrawer key={composer.dealId} open links={[{ type: 'deal', id: composer.dealId }]} onClose={() => setComposer(null)} />}
  </div>
}

function StageColumn({ stage, query, totals, dragging, onDragStart, onDrop, openPreview, onAction }: {
  stage: PipelineStage
  query: ListQuery
  totals?: { count: number; amount: number }
  dragging: string | null
  onDragStart: (id: string | null) => void
  onDrop: () => void
  openPreview: (id: string) => void
  onAction: (id: string, kind: CardAction) => void
}) {
  const { users, recordOf } = useCrm()
  const [pages, setPages] = useState(1)
  const list = useRecordList('deal', { ...query, stageId: stage.id }, 0, COLUMN_PAGE * pages)
  const stageDeals = list.ids.map((id) => recordOf('deal', id)).filter((deal): deal is Deal => Boolean(deal))
  // Asociaciones de las tarjetas visibles de la columna en una sola consulta.
  const links = useDealsLinks(list.ids)
  const count = totals?.count ?? 0
  const total = totals?.amount ?? 0
  // Media del valor de los negocios de la etapa (redondeada a peso entero).
  const average = count ? Math.round(total / count) : 0
  return <section aria-label={stage.name}
    onDragOver={(event) => event.preventDefault()} onDrop={onDrop}
    className={`w-72 shrink-0 rounded-lg border p-2 transition-colors ${dragging ? 'border-link-500/40 bg-card' : 'border-border-light bg-card'}`}>
    <header className="px-2 pt-1 pb-2">
      <p className="text-sm font-semibold text-navy-700">{stage.name} <span className="font-normal text-navy-500">{count}</span></p>
      {stage.outcome !== 'open' && <p className="text-xs text-navy-500">{stage.outcome === 'won' ? 'Cierre ganado' : 'Cierre perdido'}</p>}
      <dl className="mt-1 space-y-0.5 text-xs">
        <div className="flex justify-between gap-2"><dt className="text-navy-500">Total</dt><dd className="font-medium text-navy-700">{cop.format(total)}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-navy-500">Promedio</dt><dd className="font-medium text-navy-700">{cop.format(average)}</dd></div>
      </dl>
    </header>
    <div className="space-y-2 min-h-16">
      {list.loading && !stageDeals.length && <div role="status" aria-label={`Cargando ${stage.name}`} className="space-y-2">
        {[0, 1].map((i) => <div key={i} className="rounded-lg border border-border-light p-3 space-y-2"><Skeleton className="h-3.5 w-3/4" /><Skeleton className="h-3 w-1/3" /><Skeleton className="h-3 w-1/2" /></div>)}
      </div>}
      {/* Clic en la tarjeta: vista previa. Clic en el título: ficha completa. */}
      {stageDeals.map((deal) => <article key={deal.id} draggable onDragStart={() => onDragStart(deal.id)} onDragEnd={() => onDragStart(null)}
        role="button" tabIndex={0} aria-label={`Vista previa de ${deal.name}`}
        onClick={() => openPreview(deal.id)}
        onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openPreview(deal.id) } }}
        className={`group rounded-lg border border-border-light bg-card p-3 cursor-pointer active:cursor-grabbing hover:border-border focus-visible:border-link-500 ${dragging === deal.id ? 'opacity-50' : ''}`}>
        <Link to={`/deals/${deal.id}`} onClick={(event) => event.stopPropagation()} draggable={false}
          className="block text-sm font-medium text-link-600 hover:underline leading-snug">{deal.name}</Link>
        <p className="text-xs text-navy-700 mt-1">{cop.format(deal.amount)}</p>
        <p className="text-xs text-navy-500 mt-1">{users.find((u) => u.id === deal.ownerId)?.name ?? '—'}</p>
        <DealCardAssociations dealId={deal.id} links={links} />
        <DealCardActions dealName={deal.name} onAction={(kind) => onAction(deal.id, kind)} />
      </article>)}
      {list.total > stageDeals.length && <button type="button" onClick={() => setPages((n) => n + 1)} disabled={list.loading}
        className="w-full rounded-md py-1.5 text-xs font-medium text-link-600 hover:bg-card disabled:text-navy-300">
        {list.loading ? 'Cargando…' : `Ver más (${list.total - stageDeals.length})`}
      </button>}
    </div>
  </section>
}

/** Contactos y empresas asociados, bajo una línea divisoria; cada nombre lleva a su ficha. */
function DealCardAssociations({ dealId, links }: { dealId: string; links: ReturnType<typeof useDealsLinks> }) {
  const companies = useRecordsById('company', links.companies.filter((l) => l.dealId === dealId).map((l) => l.id)).records
  const contacts = useRecordsById('contact', links.contacts.filter((l) => l.dealId === dealId).map((l) => l.id)).records
  const items = [
    ...companies.map((c) => ({ key: `co-${c.id}`, icon: BuildingIcon, label: c.name, to: `/companies/${c.id}` })),
    ...contacts.map((c) => ({ key: `c-${c.id}`, icon: UserIcon, label: `${c.firstName} ${c.lastName}`, to: `/contacts/${c.id}` })),
  ]
  if (!items.length) return null
  return <ul className="mt-2 pt-2 border-t border-border-light space-y-1">
    {items.map((item) => <li key={item.key} className="flex items-center gap-1.5 text-xs min-w-0">
      <item.icon className="w-3.5 h-3.5 shrink-0 text-navy-500" />
      <Link to={item.to} onClick={(event) => event.stopPropagation()} draggable={false}
        className="truncate text-link-600 hover:underline">{item.label}</Link>
    </li>)}
  </ul>
}

/** Acciones rápidas al pie de la tarjeta: solo el ícono, alineadas a la derecha. */
function DealCardActions({ dealName, onAction }: { dealName: string; onAction: (kind: CardAction) => void }) {
  return <div className="mt-2 flex items-center justify-end gap-0.5 -mr-1" onClick={(event) => event.stopPropagation()}>
    {AVAILABLE_ACTIONS.map((action) => <Tooltip key={action.key} label={action.title}>
      <button type="button" draggable={false}
        onClick={() => onAction(action.key as CardAction)}
        aria-label={`${action.title} en ${dealName}`}
        className="w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 rounded flex items-center justify-center text-navy-500 transition-colors hover:bg-canvas hover:text-navy-700">
        <action.icon />
      </button>
    </Tooltip>)}
  </div>
}
