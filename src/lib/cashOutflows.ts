import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { supabase } from './supabase'

/** Salida de caja (egreso) de una sede. Anulado: no cuenta en el informe de caja. */
export type CashOutflow = {
  id: string
  locationId: string
  outflowDate: string
  concept: string
  amount: number
  paymentMethodId: string | null
  notes: string
  createdBy: string
  createdAt: string
  voidedAt: string | null
  voidReason: string | null
}

export type CashOutflowDraft = {
  id: string | null
  locationId: string
  outflowDate: string
  concept: string
  amount: number | null
  paymentMethodId: string | null
  notes: string
}

type OutflowRow = {
  id: string; location_id: string; outflow_date: string; concept: string; amount: number | string
  payment_method_id: string | null; notes: string | null; created_by: string; created_at: string
  voided_at: string | null; void_reason: string | null
}

const COLUMNS = 'id,location_id,outflow_date,concept,amount,payment_method_id,notes,created_by,created_at,voided_at,void_reason'

const outflowFromRow = (row: OutflowRow): CashOutflow => ({
  id: row.id, locationId: row.location_id, outflowDate: row.outflow_date, concept: row.concept, amount: Number(row.amount),
  paymentMethodId: row.payment_method_id, notes: row.notes ?? '', createdBy: row.created_by, createdAt: row.created_at,
  voidedAt: row.voided_at, voidReason: row.void_reason,
})

export type CashOutflowFilter = { from: string; to: string; locationId: string; includeVoided: boolean }

/** Egresos del rango (ambos días inclusive), los más recientes primero. */
export async function loadCashOutflows(filter: CashOutflowFilter) {
  let query = supabase.from('cash_outflows').select(COLUMNS)
    .gte('outflow_date', filter.from).lte('outflow_date', filter.to)
    .order('outflow_date', { ascending: false }).order('created_at', { ascending: false })
  if (filter.locationId) query = query.eq('location_id', filter.locationId)
  if (!filter.includeVoided) query = query.is('voided_at', null)
  const { data, error } = await query
  if (error) throw error
  return (data as OutflowRow[]).map(outflowFromRow)
}

/** Registra o corrige un egreso (quien gestiona facturas). */
export async function saveCashOutflow(draft: CashOutflowDraft) {
  const row = {
    location_id: draft.locationId, outflow_date: draft.outflowDate, concept: draft.concept.trim(),
    amount: draft.amount, payment_method_id: draft.paymentMethodId || null, notes: draft.notes.trim() || null,
  }
  const { error } = draft.id
    ? await supabase.from('cash_outflows').update(row).eq('id', draft.id)
    : await supabase.from('cash_outflows').insert(row)
  if (error) throw error
}

/** Anula un egreso con su motivo. */
export async function voidCashOutflow(id: string, reason: string) {
  const { error } = await supabase.rpc('void_cash_outflow', { p_id: id, p_reason: reason.trim() })
  if (error) throw error
}

/** Mensaje legible para los errores de la base en egresos. */
export function cashOutflowErrorMessage(cause: unknown) {
  const error = cause as { code?: string; message?: string }
  if (error?.code === '42501') return 'Solo quien tiene el permiso «Gestionar facturas» registra o anula egresos.'
  if (error?.message?.includes('futura')) return 'La fecha del egreso no puede ser futura.'
  if (error?.message?.includes('sede')) return 'La sede no existe o no está activa.'
  if (error?.message?.includes('método')) return 'El método de pago no existe o no está activo.'
  if (error?.message?.includes('anulado')) return 'El egreso ya estaba anulado.'
  return 'Revisa los datos y la conexión.'
}

/** Egresos del filtro; se recargan al cambiar `version`. */
export function useCashOutflows(filter: CashOutflowFilter, version: number) {
  const { organization } = useAuth()
  const organizationId = organization?.id
  const enabled = Boolean(organizationId && filter.from && filter.to && filter.from <= filter.to)
  const key = JSON.stringify([organizationId, filter, version])
  const [state, setState] = useState<{ data: CashOutflow[]; error: string; key: string }>({ data: [], error: '', key: '' })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const [, current] = JSON.parse(key) as [string, CashOutflowFilter]
    loadCashOutflows(current)
      .then((data) => { if (!cancelled) setState({ data, error: '', key }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudieron cargar los egresos. Revisa la conexión.', key })) })
    return () => { cancelled = true }
  }, [key, enabled])
  return { data: state.data, error: state.error, loading: enabled && state.key !== key }
}
