import { supabase } from './supabase'
import type { CustomValues, Deal, Pipeline, PipelineStage, StageOutcome } from '../types'

type PipelineRow = { id: string; name: string; position: number }
type StageRow = { id: string; pipeline_id: string; name: string; position: number; outcome: StageOutcome }
type DealRow = {
  id: string; name: string; amount: number; pipeline_id: string; stage_id: string
  owner_id: string; created_at: string; last_activity_at: string | null
}
type ValueRow = { deal_id: string; field_id: string; value: string }

const DEAL_COLUMNS = 'id,name,amount,pipeline_id,stage_id,owner_id,created_at,last_activity_at'

function dealFromRow(row: DealRow): Deal {
  return {
    id: row.id, name: row.name, amount: Number(row.amount), pipelineId: row.pipeline_id, stageId: row.stage_id,
    ownerId: row.owner_id, createdAt: row.created_at, lastActivityAt: row.last_activity_at ?? undefined,
  }
}
const pipelineFromRow = (row: PipelineRow): Pipeline => ({ id: row.id, name: row.name, position: row.position })
const stageFromRow = (row: StageRow): PipelineStage => ({
  id: row.id, pipelineId: row.pipeline_id, name: row.name, position: row.position, outcome: row.outcome,
})

/** Mensaje legible para errores de base de datos en pipelines y negocios. */
export function dealErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (error?.code === '23505') return 'Ya existe un pipeline con ese nombre.'
  if (error?.code === '42501') return 'Solo el superadministrador puede configurar pipelines.'
  if (message.includes('negocios activos')) return 'No se puede eliminar: tiene negocios activos. Muévelos primero a otra etapa o pipeline.'
  if (message.includes('pipeline activo')) return 'La etapa elegida no pertenece al pipeline.'
  return 'No se pudo guardar. Revisa los datos y la conexión.'
}

export type DealAssociations = { dealContacts: { dealId: string; contactId: string }[]; dealCompanies: { dealId: string; companyId: string }[] }

export async function loadDealModule(organizationId: string, fieldKeys: Map<string, string>) {
  const [pipelines, stages, deals, values, dealContacts, dealCompanies] = await Promise.all([
    supabase.from('pipelines').select('id,name,position').eq('organization_id', organizationId).is('deleted_at', null)
      .order('position').order('created_at'),
    supabase.from('pipeline_stages').select('id,pipeline_id,name,position,outcome').eq('organization_id', organizationId)
      .is('deleted_at', null).order('position').order('created_at'),
    supabase.from('deals').select(DEAL_COLUMNS).eq('organization_id', organizationId).is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase.from('deal_custom_values').select('deal_id,field_id,value').eq('organization_id', organizationId).is('deleted_at', null),
    supabase.from('deal_contacts').select('deal_id,contact_id').eq('organization_id', organizationId).is('deleted_at', null),
    supabase.from('deal_companies').select('deal_id,company_id').eq('organization_id', organizationId).is('deleted_at', null),
  ])
  for (const result of [pipelines, stages, deals, values, dealContacts, dealCompanies]) if (result.error) throw result.error
  const customValues: CustomValues = {}
  for (const row of values.data as ValueRow[]) {
    const key = fieldKeys.get(row.field_id)
    if (!key) continue
    const record = `deal:${row.deal_id}`
    customValues[record] = { ...(customValues[record] ?? {}), [key]: row.value }
  }
  return {
    pipelines: (pipelines.data as PipelineRow[]).map(pipelineFromRow),
    stages: (stages.data as StageRow[]).map(stageFromRow),
    deals: (deals.data as DealRow[]).map(dealFromRow),
    values: customValues,
    associations: {
      dealContacts: (dealContacts.data as { deal_id: string; contact_id: string }[]).map((r) => ({ dealId: r.deal_id, contactId: r.contact_id })),
      dealCompanies: (dealCompanies.data as { deal_id: string; company_id: string }[]).map((r) => ({ dealId: r.deal_id, companyId: r.company_id })),
    } satisfies DealAssociations,
  }
}

export type DealInput = Pick<Deal, 'name' | 'amount' | 'pipelineId' | 'stageId' | 'ownerId'>

export async function createDeal(organizationId: string, userId: string, input: DealInput) {
  const { data, error } = await supabase.from('deals').insert({
    organization_id: organizationId, created_by: userId, name: input.name.trim(), amount: input.amount,
    pipeline_id: input.pipelineId, stage_id: input.stageId, owner_id: input.ownerId,
  }).select(DEAL_COLUMNS).single()
  if (error) throw error
  return dealFromRow(data as DealRow)
}

export async function updateDeal(dealId: string, patch: Partial<Pick<Deal, 'name' | 'amount' | 'pipelineId' | 'stageId' | 'ownerId'>>) {
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.amount !== undefined) row.amount = patch.amount
  if (patch.pipelineId !== undefined) row.pipeline_id = patch.pipelineId
  if (patch.stageId !== undefined) row.stage_id = patch.stageId
  if (patch.ownerId !== undefined) row.owner_id = patch.ownerId
  const { data, error } = await supabase.from('deals').update(row).eq('id', dealId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo actualizar el negocio')
}

export type DealImportRow = DealInput & { values: Record<string, string> }

export async function importDeals(organizationId: string, userId: string, rows: DealImportRow[], onProgress?: (done: number) => void) {
  const created: Deal[] = []
  const CHUNK = 200
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    const { data, error } = await supabase.from('deals').insert(chunk.map((row) => ({
      organization_id: organizationId, created_by: userId, name: row.name.trim(), amount: row.amount,
      pipeline_id: row.pipelineId, stage_id: row.stageId, owner_id: row.ownerId,
    }))).select(DEAL_COLUMNS)
    if (error) throw error
    const deals = (data as DealRow[]).map(dealFromRow)
    const values = deals.flatMap((deal, index) => Object.entries(chunk[index].values)
      .filter(([, value]) => value !== '')
      .map(([fieldId, value]) => ({ organization_id: organizationId, created_by: userId, deal_id: deal.id, field_id: fieldId, value })))
    if (values.length) {
      const { error: valuesError } = await supabase.from('deal_custom_values').insert(values)
      if (valuesError) throw valuesError
    }
    created.push(...deals)
    onProgress?.(created.length)
  }
  return created
}

// ─── Configuración de pipelines (solo superadministrador, lo exige la RLS) ───

export const DEFAULT_STAGES: { name: string; outcome: StageOutcome }[] = [
  { name: 'Calificado', outcome: 'open' },
  { name: 'Reunión agendada', outcome: 'open' },
  { name: 'Propuesta enviada', outcome: 'open' },
  { name: 'Negociación', outcome: 'open' },
  { name: 'Cierre ganado', outcome: 'won' },
  { name: 'Cierre perdido', outcome: 'lost' },
]

export async function createPipeline(organizationId: string, userId: string, name: string, position: number, stages: { name: string; outcome: StageOutcome }[]) {
  const { data, error } = await supabase.from('pipelines').insert({
    organization_id: organizationId, created_by: userId, name: name.trim(), position,
  }).select('id,name,position').single()
  if (error) throw error
  const pipeline = pipelineFromRow(data as PipelineRow)
  const { data: stageRows, error: stageError } = await supabase.from('pipeline_stages').insert(stages.map((stage, index) => ({
    organization_id: organizationId, created_by: userId, pipeline_id: pipeline.id, name: stage.name.trim(), position: index, outcome: stage.outcome,
  }))).select('id,pipeline_id,name,position,outcome')
  if (stageError) throw stageError
  return { pipeline, stages: (stageRows as StageRow[]).map(stageFromRow) }
}

export async function renamePipeline(pipelineId: string, name: string) {
  const { error } = await supabase.from('pipelines').update({ name: name.trim() }).eq('id', pipelineId)
  if (error) throw error
}

export async function archivePipeline(pipelineId: string, userId: string) {
  const { error, count } = await supabase.from('pipelines')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', pipelineId)
  if (error) throw error
  if (!count) throw new Error('No se pudo eliminar el pipeline')
}

export async function createStage(organizationId: string, userId: string, pipelineId: string, name: string, position: number, outcome: StageOutcome) {
  const { data, error } = await supabase.from('pipeline_stages').insert({
    organization_id: organizationId, created_by: userId, pipeline_id: pipelineId, name: name.trim(), position, outcome,
  }).select('id,pipeline_id,name,position,outcome').single()
  if (error) throw error
  return stageFromRow(data as StageRow)
}

export async function updateStage(stageId: string, patch: Partial<Pick<PipelineStage, 'name' | 'position' | 'outcome'>>) {
  const { error } = await supabase.from('pipeline_stages').update({
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.position !== undefined ? { position: patch.position } : {}),
    ...(patch.outcome !== undefined ? { outcome: patch.outcome } : {}),
  }).eq('id', stageId)
  if (error) throw error
}

export async function archiveStage(stageId: string, userId: string) {
  const { error, count } = await supabase.from('pipeline_stages')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', stageId)
  if (error) throw error
  if (!count) throw new Error('No se pudo eliminar la etapa')
}
