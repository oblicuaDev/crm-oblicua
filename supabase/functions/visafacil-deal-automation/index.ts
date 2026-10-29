// Reemplazo nativo del escenario de Make de Visa Fácil (migración
// 20261110090000_visafacil_deal_automation.sql). Al cambiar la etapa de un negocio:
//   - Etapa de reapertura: no hace nada (evita bucles).
//   - Rama A (cualquier otra etapa, salvo la de cancelación): guarda en los
//     contactos del negocio el motivo (nombre de la etapa) y la fecha de la
//     próxima llamada (hoy + N días), y crea la tarea del responsable del negocio.
//   - Rama B (etapa de cancelación): crea el negocio «<nombre> - reapertura» (o
//     «- garantía» si tiene asesoría premium) en la etapa de reapertura, con los
//     mismos contactos, y crea la tarea del asesor.
//
// Nombres de etapas, campos y días vienen de organization_automations.config de
// la cuenta, no de este código. La llama la base (trigger y pg_cron vía pg_net)
// sin sesión de usuario: verify_jwt = false y secreto VISAFACIL_AUTOMATION_SECRET
// en x-automation-secret. Cada ejecución se reserva con SKIP LOCKED y se aplica
// en una sola transacción (apply_deal_automation): nunca queda a medias ni se repite.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4'
import { sameSecret } from '../_shared/webhook.ts'

const AUTOMATION_KEY = 'visafacil_deal_automation'

type Run = { id: string; organization_id: string; deal_id: string; to_stage_id: string; actor_id: string | null; created_at: string }
type Config = {
  reopen_stage: string
  cancelled_stage: string
  contact_reason_field: string
  contact_date_field: string
  premium_field: string | null
  follow_up_days: number
  pipeline_id: string | null
}
type Deal = { id: string; name: string; pipeline_id: string; stage_id: string; owner_id: string; deleted_at: string | null }
type Field = { id: string; field_key: string; field_type: string; options: string[] }
type Outcome = { status: 'done' | 'skipped'; detail: string }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

const timeZone = () => Deno.env.get('APP_TIME_ZONE') ?? 'America/Bogota'

/** Compara nombres sin tildes, mayúsculas ni espacios de más («Visa negada/cancelado» = «Visa Negada / Cancelado»). */
const normalize = (value: string) =>
  value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim()

/** «AAAA-MM-DD» y «AAAA-MM-DD HH:MM» en la zona de la cuenta (formatos de los campos fecha y de la importación). */
function localParts(date: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((part) => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

function readConfig(raw: Record<string, unknown>): Config {
  const text = (key: string) => {
    const value = raw[key]
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Falta «${key}» en la configuración de la automatización`)
    return value.trim()
  }
  const days = raw.follow_up_days ?? 3
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 0 || days > 365) {
    throw new Error('«follow_up_days» debe ser un entero entre 0 y 365')
  }
  const premium = raw.premium_field
  return {
    reopen_stage: text('reopen_stage'),
    cancelled_stage: text('cancelled_stage'),
    contact_reason_field: text('contact_reason_field'),
    contact_date_field: text('contact_date_field'),
    premium_field: typeof premium === 'string' && premium.trim() ? premium.trim() : null,
    follow_up_days: days,
    pipeline_id: typeof raw.pipeline_id === 'string' ? raw.pipeline_id : null,
  }
}

async function customFields(admin: SupabaseClient, organizationId: string, objectType: 'contact' | 'deal', keys: string[]) {
  const { data, error } = await admin.from('custom_fields').select('id,field_key,field_type,options')
    .eq('organization_id', organizationId).eq('object_type', objectType).in('field_key', keys).is('deleted_at', null)
  if (error) throw error
  const byKey = new Map((data as Field[]).map((field) => [field.field_key, field]))
  for (const key of keys) {
    if (!byKey.has(key)) throw new Error(`No existe el campo personalizado de ${objectType === 'contact' ? 'contacto' : 'negocio'} «${key}»`)
  }
  return byKey
}

/** Valor del motivo según el tipo del campo (en una lista, la opción que coincide con la etapa). */
function reasonValue(field: Field, stageName: string) {
  if (field.field_type === 'select') {
    const option = field.options.find((o) => normalize(o) === normalize(stageName))
    if (!option) throw new Error(`La etapa «${stageName}» no es una opción del campo «${field.field_key}»`)
    return option
  }
  if (field.field_type === 'text' || field.field_type === 'textarea') return stageName
  throw new Error(`El campo «${field.field_key}» debe ser de texto o lista`)
}

function dateValue(field: Field, when: Date) {
  const local = localParts(when)
  if (field.field_type === 'date') return local.date
  if (field.field_type === 'text') return `${local.date} ${local.time}`
  throw new Error(`El campo «${field.field_key}» debe ser de fecha o texto`)
}

/** Asesoría premium: el campo del negocio tiene un valor que no es «no». */
const isPremium = (value: string | undefined) => !!value && !['', 'false', 'no', '0'].includes(normalize(value))

/** Nombre del negocio nuevo sin pasar los 200 caracteres de deals.name. */
const reopenedName = (name: string, suffix: string) => `${name.slice(0, 200 - suffix.length).trimEnd()}${suffix}`

async function processRun(admin: SupabaseClient, run: Run): Promise<Outcome> {
  // 1. ¿La cuenta tiene la automatización activa?
  const { data: automation, error: automationError } = await admin.from('organization_automations').select('enabled,config')
    .eq('organization_id', run.organization_id).eq('automation_key', AUTOMATION_KEY).maybeSingle()
  if (automationError) throw automationError
  if (!automation?.enabled) return { status: 'skipped', detail: 'La automatización está desactivada en la cuenta' }
  const config = readConfig(automation.config ?? {})

  const [dealResult, stageResult] = await Promise.all([
    admin.from('deals').select('id,name,pipeline_id,stage_id,owner_id,deleted_at').eq('id', run.deal_id).single(),
    admin.from('pipeline_stages').select('id,name').eq('id', run.to_stage_id).single(),
  ])
  if (dealResult.error) throw dealResult.error
  if (stageResult.error) throw stageResult.error
  const deal = dealResult.data as Deal
  const stageName = (stageResult.data as { name: string }).name
  if (deal.deleted_at) return { status: 'skipped', detail: 'El negocio fue archivado' }
  if (config.pipeline_id && deal.pipeline_id !== config.pipeline_id) return { status: 'skipped', detail: 'El negocio es de otro pipeline' }

  // 2. Etapa de reapertura: fin (el negocio de reapertura nace en esta etapa).
  if (normalize(stageName) === normalize(config.reopen_stage)) return { status: 'skipped', detail: 'Etapa de reapertura' }

  // 3. Contactos activos asociados al negocio.
  const { data: links, error: linksError } = await admin.from('deal_contacts').select('contact_id,contacts!inner(id,deleted_at)')
    .eq('deal_id', deal.id).is('deleted_at', null).is('contacts.deleted_at', null)
  if (linksError) throw linksError
  const contactIds = [...new Set((links as { contact_id: string }[]).map((link) => link.contact_id))]

  const [owner, taskType] = await Promise.all([
    admin.from('profiles').select('id,deleted_at').eq('id', deal.owner_id).single(),
    admin.from('task_types').select('id').eq('organization_id', run.organization_id).eq('system_key', 'call').is('deleted_at', null).maybeSingle(),
  ])
  if (owner.error) throw owner.error
  if (taskType.error) throw taskType.error
  if (owner.data.deleted_at) throw new Error('El responsable del negocio ya no es un usuario activo')
  if (!taskType.data) throw new Error('La cuenta no tiene activo el tipo de tarea «Llamada»')

  const dueAt = new Date(Date.now() + config.follow_up_days * 86_400_000)
  // Autor de los cambios: quien movió el negocio; si fue la API o un script, el responsable.
  const actorId = run.actor_id ?? deal.owner_id
  const cancelled = normalize(stageName) === normalize(config.cancelled_stage)
  let plan: Record<string, unknown>

  if (!cancelled) {
    // Rama A: próxima llamada en los contactos y tarea del responsable.
    const fields = await customFields(admin, run.organization_id, 'contact', [config.contact_reason_field, config.contact_date_field])
    const reason = reasonValue(fields.get(config.contact_reason_field)!, stageName)
    const date = dateValue(fields.get(config.contact_date_field)!, dueAt)
    plan = {
      actor_id: actorId,
      contact_values: contactIds.flatMap((contactId) => [
        { contact_id: contactId, field_id: fields.get(config.contact_reason_field)!.id, value: reason },
        { contact_id: contactId, field_id: fields.get(config.contact_date_field)!.id, value: date },
      ]),
      task: {
        title: `Llamar: ${stageName} · ${deal.name}`.slice(0, 200),
        description: `Seguimiento automático: el negocio «${deal.name}» pasó a la etapa «${stageName}».`,
        task_type_id: taskType.data.id, due_at: dueAt.toISOString(), assignee_id: deal.owner_id, contact_ids: contactIds,
      },
    }
  } else {
    // Rama B: negocio de reapertura (o garantía) con los mismos contactos.
    const { data: stages, error: stagesError } = await admin.from('pipeline_stages').select('id,name,pipeline_id,pipelines!inner(deleted_at)')
      .eq('organization_id', run.organization_id).is('deleted_at', null).is('pipelines.deleted_at', null)
    if (stagesError) throw stagesError
    const candidates = (stages as { id: string; name: string; pipeline_id: string }[])
      .filter((stage) => normalize(stage.name) === normalize(config.reopen_stage))
    // Primero en el mismo pipeline; si no, la única etapa con ese nombre en la cuenta.
    const samePipeline = candidates.filter((stage) => stage.pipeline_id === deal.pipeline_id)
    const target = samePipeline.length ? samePipeline : candidates
    if (target.length !== 1) {
      throw new Error(target.length
        ? `Hay ${target.length} etapas «${config.reopen_stage}» en pipelines distintos`
        : `No existe la etapa «${config.reopen_stage}»`)
    }

    let premium = false
    if (config.premium_field) {
      const fields = await customFields(admin, run.organization_id, 'deal', [config.premium_field])
      const { data: value, error: valueError } = await admin.from('deal_custom_values').select('value')
        .eq('deal_id', deal.id).eq('field_id', fields.get(config.premium_field)!.id).is('deleted_at', null).maybeSingle()
      if (valueError) throw valueError
      premium = isPremium(value?.value)
    }
    const name = reopenedName(deal.name, premium ? ' - garantía' : ' - reapertura')
    plan = {
      actor_id: actorId,
      new_deal: { name, pipeline_id: target[0].pipeline_id, stage_id: target[0].id, owner_id: deal.owner_id, contact_ids: contactIds },
      task: {
        title: `${target[0].name}: ${name}`.slice(0, 200),
        description: `Negocio creado automáticamente porque «${deal.name}» pasó a «${stageName}».`,
        task_type_id: taskType.data.id, due_at: dueAt.toISOString(), assignee_id: deal.owner_id, contact_ids: contactIds,
      },
    }
  }

  const { data: applied, error: applyError } = await admin.rpc('apply_deal_automation', { p_run_id: run.id, p_plan: plan })
  if (applyError) throw new Error(applyError.message)
  return { status: 'done', detail: JSON.stringify(applied) }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })
  if (!sameSecret(request.headers.get('x-automation-secret') ?? '', env('VISAFACIL_AUTOMATION_SECRET'))) {
    return json(401, { error: 'No autorizado' })
  }
  const body = await request.json().catch(() => ({}))
  // Del trigger llegan las ejecuciones de la sentencia; del cron, ninguna (se toma lo pendiente).
  const ids = Array.isArray(body?.runs)
    ? body.runs.map((item: { run_id?: unknown }) => item?.run_id).filter((id: unknown): id is string => typeof id === 'string')
    : []

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const result = { done: 0, skipped: 0, failed: 0 }
  for (let batch = 0; batch < (ids.length ? 1 : 5); batch++) {
    const { data: claimed, error } = await admin.rpc('claim_deal_automation_runs', { p_ids: ids.length ? ids : null, p_limit: 20 })
    if (error) {
      console.error('visafacil-deal-automation: reservar', error.message)
      return json(500, { error: 'No se pudieron leer las ejecuciones' })
    }
    // En orden de llegada: si un negocio cambió dos veces, se aplican en ese orden.
    const runs = ((claimed ?? []) as Run[]).sort((a, b) => a.created_at.localeCompare(b.created_at))
    if (!runs.length) break
    for (const run of runs) {
      try {
        const outcome = await processRun(admin, run)
        if (outcome.status === 'skipped') {
          await admin.rpc('complete_deal_automation_run', { p_id: run.id, p_status: 'skipped', p_error: outcome.detail })
        }
        result[outcome.status]++
      } catch (cause) {
        const message = (cause instanceof Error ? cause.message : String(cause)).slice(0, 1000)
        console.error('visafacil-deal-automation:', run.id, message)
        await admin.rpc('complete_deal_automation_run', { p_id: run.id, p_status: 'failed', p_error: message })
        result.failed++
      }
    }
  }
  return json(200, result)
})
