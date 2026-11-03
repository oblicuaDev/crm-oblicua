import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { dealErrorMessage } from '../lib/dealRepository'
import { INLINE_FIELD } from './CustomFields'
import RecordOwnerSelect from './RecordOwnerSelect'
import { MoneyInput, Select } from './ui'
import { formatDate, formatDateTime } from '../lib/format'
import type { Deal } from '../types'

/** Campos base del negocio con edición en línea (ficha y vista previa). */
export default function DealFields({ deal }: { deal: Deal }) {
  const { pipelines, stagesFor, updateDealFields } = useCrm()
  const toast = useToast()
  const [amount, setAmount] = useState<number | null>(deal.amount)
  const [lastAmount, setLastAmount] = useState(deal.amount)
  if (deal.amount !== lastAmount) { setLastAmount(deal.amount); setAmount(deal.amount) }
  const stages = stagesFor(deal.pipelineId)

  async function save(patch: Parameters<typeof updateDealFields>[1], label: string) {
    try {
      await updateDealFields(deal.id, patch)
      toast.success(`${label} actualizado`)
    } catch (cause) {
      toast.error(`No se pudo cambiar ${label.toLowerCase()}`, { description: dealErrorMessage(cause) })
      setAmount(deal.amount)
    }
  }

  return <>
    <div><p className="text-xs text-navy-500 mb-0.5">Valor del negocio</p>
      <MoneyInput value={amount} onChange={setAmount} className={INLINE_FIELD} placeholder="$ 0"
        onBlur={() => { if ((amount ?? 0) !== deal.amount) void save({ amount: amount ?? 0 }, 'Valor') }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setAmount(deal.amount); event.currentTarget.blur() } }} />
    </div>
    <div><p className="text-xs text-navy-500 mb-0.5">Pipeline</p>
      <Select value={deal.pipelineId} aria-label="Pipeline" className={`w-full appearance-none hover:appearance-auto focus:appearance-auto ${INLINE_FIELD}`}
        options={pipelines.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(pipelineId) => {
          // Al cambiar de pipeline, el negocio entra a su primera etapa abierta.
          const next = stagesFor(pipelineId)
          const stage = next.find((s) => s.outcome === 'open') ?? next[0]
          if (!stage) { toast.warning('Ese pipeline no tiene etapas'); return }
          void save({ pipelineId, stageId: stage.id }, 'Pipeline')
        }} />
    </div>
    <div><p className="text-xs text-navy-500 mb-0.5">Etapa del negocio</p>
      <Select value={deal.stageId} aria-label="Etapa del negocio" className={`w-full appearance-none hover:appearance-auto focus:appearance-auto ${INLINE_FIELD}`}
        options={stages.map((s) => ({ value: s.id, label: s.name }))}
        onChange={(stageId) => { void save({ stageId }, 'Etapa') }} />
    </div>
    <div><p className="text-xs text-navy-500 mb-0.5">Propietario del negocio</p><RecordOwnerSelect objectType="deal" recordId={deal.id} className="w-full" inline /></div>
    <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(deal.createdAt)}</p></div>
    <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{deal.lastActivityAt ? formatDateTime(deal.lastActivityAt) : '—'}</p></div>
  </>
}
