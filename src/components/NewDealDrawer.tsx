import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { dealErrorMessage } from '../lib/dealRepository'
import { missingRequired } from '../lib/customFields'
import CustomFieldsForm from './CustomFieldsForm'
import PipelineRequiredModal from './PipelineRequiredModal'
import UserPicker from './UserPicker'
import { Button, Drawer, Input, MoneyInput, Select } from './ui'

/** Primera etapa abierta del pipeline (o la primera, si todas son de cierre). */
function firstStage(stages: { id: string; outcome: string }[]) {
  return (stages.find((stage) => stage.outcome === 'open') ?? stages[0])?.id ?? ''
}

export default function NewDealDrawer({ open, onClose, defaultPipelineId, embedded = false, onCreated }: {
  open: boolean
  onClose: () => void
  defaultPipelineId?: string
  embedded?: boolean
  onCreated?: (id: string) => void | Promise<void>
}) {
  const navigate = useNavigate()
  const toast = useToast()
  const { addDeal, pipelines, stagesFor, users, currentUser, fieldsFor, setCustomValue, configLoading: dealLoading } = useCrm()
  const fields = fieldsFor('deal')
  const initialPipeline = defaultPipelineId && pipelines.some((p) => p.id === defaultPipelineId) ? defaultPipelineId : pipelines[0]?.id ?? ''
  const [name, setName] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [pipelineId, setPipelineId] = useState(initialPipeline)
  const [stageId, setStageId] = useState(() => firstStage(stagesFor(initialPipeline)))
  const [ownerId, setOwnerId] = useState(currentUser.id)
  const [values, setValues] = useState<Record<string, string>>({})
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Si los pipelines llegan después de abrir (o cambia el predeterminado), se toma el primero.
  const effectivePipeline = pipelines.some((p) => p.id === pipelineId) ? pipelineId : initialPipeline
  const pipelineStages = stagesFor(effectivePipeline)
  const effectiveStage = pipelineStages.some((s) => s.id === stageId) ? stageId : firstStage(pipelineStages)

  if (open && !dealLoading && pipelines.length === 0) return <PipelineRequiredModal open onClose={onClose} />

  function reset() {
    setName('')
    setAmount(null)
    setOwnerId(currentUser.id)
    setValues({})
    setCreatedId(null)
    setError('')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!name.trim()) { setError('Escribe el nombre del negocio.'); return }
    if (!effectivePipeline || !effectiveStage) { setError('Elige el pipeline y la etapa.'); return }
    const missing = missingRequired(fields, values)
    if (missing) { setError(`Completa el campo «${missing.label}».`); return }
    setBusy(true)
    let id = createdId
    try {
      if (!id) {
        id = await addDeal({ name, amount: amount ?? 0, pipelineId: effectivePipeline, stageId: effectiveStage, ownerId })
        setCreatedId(id)
      }
      for (const field of fields) {
        const value = values[field.key]
        if (value !== undefined && value !== '') await setCustomValue('deal', id, field.key, value)
      }
      const dealName = name.trim()
      reset()
      await onCreated?.(id)
      onClose()
      toast.success('Negocio creado', {
        description: dealName,
        action: { label: 'Ver registro completo', to: `/deals/${id}` },
      })
    } catch (cause) {
      setError(id
        ? 'El negocio se creó, pero no se guardaron todos los campos. Puedes reintentar o abrir su ficha.'
        : dealErrorMessage(cause))
    } finally { setBusy(false) }
  }

  const locked = Boolean(createdId) || busy
  const footer = <div className="flex justify-end gap-2">
        {createdId && <Button type="button" onClick={() => navigate(`/deals/${createdId}`)}>Abrir ficha</Button>}
        <Button type="button" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="new-deal-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : createdId ? 'Reintentar guardado' : 'Crear negocio'}</Button>
      </div>
  const body = (<>
      <form id="new-deal-form" onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-xs font-medium text-navy-500">Nombre del negocio
          <Input className="mt-1" required autoFocus maxLength={200} value={name} disabled={locked} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Valor del negocio
          <MoneyInput className="mt-1" placeholder="$ 0" value={amount} disabled={locked} onChange={setAmount} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Pipeline
          <Select className="mt-1 w-full" value={effectivePipeline} disabled={locked}
            onChange={(value) => { setPipelineId(value); setStageId(firstStage(stagesFor(value))) }}
            options={pipelines.map((pipeline) => ({ value: pipeline.id, label: pipeline.name }))} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Etapa del negocio
          <Select className="mt-1 w-full" value={effectiveStage} disabled={locked || pipelineStages.length === 0} onChange={setStageId}
            options={pipelineStages.length ? pipelineStages.map((stage) => ({ value: stage.id, label: stage.name })) : [{ value: '', label: 'Este pipeline no tiene etapas' }]} />
        </label>
        <div className="text-xs font-medium text-navy-500">Propietario del negocio
          <div className="mt-1"><UserPicker users={users} value={ownerId} disabled={locked} onChange={setOwnerId} className="w-full" /></div>
        </div>
        <CustomFieldsForm fields={fields} values={values} onChange={(key, value) => setValues((previous) => ({ ...previous, [key]: value }))} />
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
      </form>
  </>)
  if (embedded) return <div className="space-y-4">{body}<div className="border-t border-border-light pt-3">{footer}</div></div>
  return (
    <Drawer
      open={open}
      title="Crear negocio"
      onClose={onClose}
      footer={footer}
    >
      {body}
    </Drawer>
  )
}
