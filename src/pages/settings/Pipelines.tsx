import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { DEFAULT_STAGES, dealErrorMessage } from '../../lib/dealRepository'
import { Badge, Button, Card, ConfirmDialog, Input, Select } from '../../components/ui'
import type { Pipeline, PipelineStage, StageOutcome } from '../../types'
import { useDealStageSummary } from '../../hooks/useRecordData'

const outcomeOptions: { value: StageOutcome; label: string }[] = [
  { value: 'open', label: 'En curso' },
  { value: 'won', label: 'Cierre ganado' },
  { value: 'lost', label: 'Cierre perdido' },
]

/** Configuración de pipelines y etapas de la cuenta. Todo vive en la base de datos. */
export default function Pipelines() {
  const { profile } = useAuth()
  const { pipelines, stagesFor, addPipeline, configLoading: dealLoading } = useCrm()
  // Cantidad de negocios por etapa, contada en la base.
  const { summary } = useDealStageSummary({})
  const toast = useToast()
  const canEdit = profile?.role === 'superadmin'
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await addPipeline(name, DEFAULT_STAGES)
      toast.success('Pipeline creado', { description: `${name.trim()} con ${DEFAULT_STAGES.length} etapas sugeridas que puedes editar.` })
      setName('')
      setCreating(false)
    } catch (cause) {
      toast.error('No se pudo crear el pipeline', { description: dealErrorMessage(cause) })
    } finally { setBusy(false) }
  }

  return <div className="space-y-5 max-w-3xl">
    <div className="flex items-start gap-4">
      <div>
        <h2 className="font-semibold text-navy-700">Pipelines</h2>
        <p className="text-sm text-navy-500 mt-1 max-w-2xl">
          Un <strong>pipeline</strong> es el camino que recorre una oportunidad de venta desde que aparece hasta que se gana o se pierde.
          Se divide en <strong>etapas</strong> (por ejemplo: Calificado, Propuesta enviada, Negociación, Cierre ganado) y cada negocio
          está siempre en una de ellas. Puedes tener varios pipelines para procesos distintos, como ventas nuevas y renovaciones.
          Marca qué etapas significan <em>cierre ganado</em> o <em>cierre perdido</em> para que los reportes cuenten bien tus resultados.
        </p>
      </div>
      {canEdit && !creating && <Button variant="primary" className="ml-auto shrink-0" onClick={() => setCreating(true)}>Crear pipeline</Button>}
    </div>

    {!canEdit && <p className="rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo el superadministrador de la cuenta puede crear o editar pipelines.</p>}

    {creating && <Card className="p-4">
      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-56 text-xs font-medium text-navy-500">Nombre del pipeline
          <Input className="mt-1" autoFocus required maxLength={120} placeholder="Ej. Ventas" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button type="button" onClick={() => { setCreating(false); setName('') }}>Cancelar</Button>
        <Button type="submit" variant="primary" disabled={busy || !name.trim()}>{busy ? 'Creando…' : 'Crear'}</Button>
        <p className="w-full text-xs text-navy-500">Se crea con etapas sugeridas ({DEFAULT_STAGES.map((s) => s.name).join(', ')}); luego puedes renombrarlas, reordenarlas o quitarlas.</p>
      </form>
    </Card>}

    {dealLoading && <p className="text-sm text-navy-500">Cargando pipelines…</p>}
    {!dealLoading && pipelines.length === 0 && !creating && <Card className="p-8 text-center text-sm text-navy-500">
      Aún no hay pipelines. {canEdit ? 'Crea el primero para empezar a registrar negocios.' : ''}
    </Card>}

    {pipelines.map((pipeline) => <PipelineCard key={pipeline.id} pipeline={pipeline} stages={stagesFor(pipeline.id)}
      dealCount={stagesFor(pipeline.id).reduce((sum, stage) => sum + (summary.get(stage.id)?.count ?? 0), 0)} summary={summary} canEdit={canEdit} />)}
  </div>
}

function PipelineCard({ pipeline, stages, dealCount, summary, canEdit }: { pipeline: Pipeline; stages: PipelineStage[]; dealCount: number; summary: Map<string, { count: number }>; canEdit: boolean }) {
  const { renamePipelineById, removePipeline, addStage } = useCrm()
  const toast = useToast()
  const [name, setName] = useState(pipeline.name)
  const [newStage, setNewStage] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try { await action(); toast.success(success) }
    catch (cause) { toast.error('No se pudo guardar', { description: dealErrorMessage(cause) }) }
    finally { setBusy(false) }
  }

  return <Card className="p-4 space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      {canEdit
        ? <Input value={name} maxLength={120} aria-label="Nombre del pipeline" onChange={(e) => setName(e.target.value)} className="font-semibold w-full sm:w-72"
            onBlur={() => { if (name.trim() && name.trim() !== pipeline.name) void run(() => renamePipelineById(pipeline.id, name), 'Pipeline renombrado'); else setName(pipeline.name) }} />
        : <h3 className="font-semibold text-navy-700">{pipeline.name}</h3>}
      <Badge>{dealCount} {dealCount === 1 ? 'negocio' : 'negocios'}</Badge>
      {canEdit && <button type="button" disabled={dealCount > 0 || busy} onClick={() => setConfirming(true)}
        title={dealCount > 0 ? 'Tiene negocios activos: muévelos antes de eliminarlo' : 'Eliminar pipeline'}
        className="ml-auto text-xs text-danger-500 hover:underline disabled:text-navy-300 disabled:no-underline">Eliminar pipeline</button>}
    </div>

    <ol className="space-y-1.5">
      {stages.map((stage, index) => <StageRow key={stage.id} stage={stage} first={index === 0} last={index === stages.length - 1}
        dealCount={summary.get(stage.id)?.count ?? 0} canEdit={canEdit} />)}
    </ol>

    {canEdit && <form className="flex items-center gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (!newStage.trim()) return
      void run(async () => { await addStage(pipeline.id, newStage, 'open'); setNewStage('') }, 'Etapa agregada')
    }}>
      <Input value={newStage} maxLength={120} placeholder="Nueva etapa" aria-label="Nueva etapa" onChange={(e) => setNewStage(e.target.value)} className="w-full sm:w-72" />
      <Button type="submit" size="sm" disabled={busy || !newStage.trim()}>+ Agregar etapa</Button>
    </form>}

    <ConfirmDialog open={confirming} busy={busy} title="Eliminar pipeline"
      message={<>¿Seguro que quieres eliminar el pipeline <strong>{pipeline.name}</strong> y sus etapas?</>}
      onCancel={() => setConfirming(false)}
      onConfirm={() => { void run(() => removePipeline(pipeline.id), 'Pipeline eliminado').then(() => setConfirming(false)) }} />
  </Card>
}

function StageRow({ stage, first, last, dealCount, canEdit }: { stage: PipelineStage; first: boolean; last: boolean; dealCount: number; canEdit: boolean }) {
  const { editStage, moveStage, removeStage } = useCrm()
  const toast = useToast()
  const [name, setName] = useState(stage.name)

  async function run(action: () => Promise<void>, success?: string) {
    try { await action(); if (success) toast.success(success) }
    catch (cause) { toast.error('No se pudo guardar', { description: dealErrorMessage(cause) }); setName(stage.name) }
  }

  if (!canEdit) return <li className="flex items-center gap-2 text-sm text-navy-700 px-1">
    <span>{stage.name}</span>{stage.outcome !== 'open' && <Badge tone={stage.outcome === 'won' ? 'success' : 'danger'}>{stage.outcome === 'won' ? 'Ganado' : 'Perdido'}</Badge>}
    <span className="ml-auto text-xs text-navy-500">{dealCount}</span>
  </li>

  return <li className="flex items-center gap-2">
    <div className="flex flex-col">
      <button type="button" disabled={first} onClick={() => { void run(() => moveStage(stage.id, -1)) }} aria-label={`Subir ${stage.name}`} className="text-xs text-navy-500 leading-none disabled:opacity-30">▲</button>
      <button type="button" disabled={last} onClick={() => { void run(() => moveStage(stage.id, 1)) }} aria-label={`Bajar ${stage.name}`} className="text-xs text-navy-500 leading-none disabled:opacity-30">▼</button>
    </div>
    <Input value={name} maxLength={120} aria-label="Nombre de la etapa" onChange={(e) => setName(e.target.value)} className="flex-1"
      onBlur={() => { if (name.trim() && name.trim() !== stage.name) void run(() => editStage(stage.id, { name }), 'Etapa renombrada'); else setName(stage.name) }} />
    <Select value={stage.outcome} aria-label="Tipo de etapa" onChange={(value) => { void run(() => editStage(stage.id, { outcome: value as StageOutcome }), 'Etapa actualizada') }} options={outcomeOptions} />
    <span className="w-20 text-right text-xs text-navy-500">{dealCount} {dealCount === 1 ? 'negocio' : 'negocios'}</span>
    <button type="button" disabled={dealCount > 0} onClick={() => { void run(() => removeStage(stage.id), 'Etapa eliminada') }}
      title={dealCount > 0 ? 'Tiene negocios: muévelos antes de eliminarla' : 'Eliminar etapa'} aria-label={`Eliminar ${stage.name}`}
      className="w-6 text-lg leading-none text-navy-500 hover:text-danger-500 disabled:opacity-30">×</button>
  </li>
}
