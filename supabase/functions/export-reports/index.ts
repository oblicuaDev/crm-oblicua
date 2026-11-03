// Exportación del panel de informes en segundo plano (las grandes; las pequeñas
// se descargan en el navegador con el mismo contenido, _shared/reportExport.ts).
//
// 1. Con la sesión de quien llama: verifica que pueda exportar (admin, superadmin,
//    o «Exportar» activo en sus permisos individuales o, si no tiene, en los de su
//    rol) y registra la exportación (report_exports; la base limita a 5 por hora).
// 2. Responde 202 y sigue en segundo plano (EdgeRuntime.waitUntil): consulta las
//    RPC de informes con la sesión del usuario (aislamiento por cuenta), arma el
//    .xlsx, lo sube al bucket privado report-exports y envía por correo un
//    enlace firmado que vence en 24 horas. Si falla, también avisa por correo.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4'
import { zipSync } from 'npm:fflate@0.8.2'
import { sendTemplatedEmail } from '../_shared/mailer.ts'
import {
  collectReportPages, invoiceFromRow, productFromRow, reportRangeParams, saleFromRow,
  type InvoiceReportDbRow, type ProductSalesRow, type SalesReportRow,
} from '../_shared/salesReport.ts'
import { buildReportSheets, REPORT_EXPORT_KINDS, reportExportFileName, type ReportExportKind } from '../_shared/reportExport.ts'
import { buildXlsx, XLSX_MIME } from '../_shared/xlsx.ts'

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

const BUCKET = 'report-exports'
const LINK_SECONDS = 24 * 60 * 60
const SALE_STATUSES = ['issued', 'paid']
const DAY = /^\d{4}-\d{2}-\d{2}$/

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

type ExportRequest = { kind: ReportExportKind; from: string; to: string; ownerId: string | null; timeZone: string }
type Job = ExportRequest & { id: string; organizationId: string; userId: string; email: string; firstName: string }

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validTimeZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || zone.length > 64) return false
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true } catch { return false }
}

/** La petición validada, o el mensaje de error. */
function parseRequest(body: Record<string, unknown>): ExportRequest | string {
  const { kind, from, to, ownerId, timeZone } = body
  if (!REPORT_EXPORT_KINDS.includes(kind as ReportExportKind)) return 'Tipo de informe inválido'
  if (typeof from !== 'string' || typeof to !== 'string' || !DAY.test(from) || !DAY.test(to) || from > to) return 'Rango de fechas inválido'
  if (ownerId !== undefined && ownerId !== null && ownerId !== '' && (typeof ownerId !== 'string' || !UUID.test(ownerId))) return 'Asesor inválido'
  if (!validTimeZone(timeZone)) return 'Zona horaria inválida'
  return { kind: kind as ReportExportKind, from, to, ownerId: (ownerId as string) || null, timeZone }
}

const appUrl = () => (Deno.env.get('APP_URL') ?? env('APP_ORIGINS').split(',')[0]).trim().replace(/\/$/, '')
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
const kindLabel = (kind: ReportExportKind) => (kind === 'owners' ? 'Ventas por asesor' : 'Informe general')

/** Borra las exportaciones anteriores del usuario que ya vencieron (más de 24 horas). */
async function removeExpired(admin: SupabaseClient, folder: string) {
  const { data } = await admin.storage.from(BUCKET).list(folder, { limit: 1000 })
  const limit = Date.now() - LINK_SECONDS * 1000
  const expired = (data ?? []).filter((file) => file.created_at && new Date(file.created_at).getTime() < limit).map((file) => `${folder}/${file.name}`)
  if (expired.length) await admin.storage.from(BUCKET).remove(expired)
}

async function runExport(user: SupabaseClient, admin: SupabaseClient, job: Job) {
  const folder = `${job.organizationId}/${job.userId}`
  try {
    await removeExpired(admin, folder)
    const range = reportRangeParams({ organizationId: job.organizationId, from: job.from, to: job.to, ownerId: job.ownerId ?? undefined }, job.timeZone)
    const invoiceParams = { ...range, p_date_field: 'issue', p_statuses: SALE_STATUSES }
    const general = job.kind === 'general'
    // Con la sesión del usuario: las RPC exigen que la cuenta sea la suya.
    const [deals, invoices, products, stages, fields, owner] = await Promise.all([
      general ? collectReportPages<SalesReportRow>((offset, limit) => user.rpc('get_sales_reports', { ...range, p_date_field: 'created', p_offset: offset, p_limit: limit })) : [],
      collectReportPages<InvoiceReportDbRow>((offset, limit) => user.rpc('get_invoice_reports', { ...invoiceParams, p_offset: offset, p_limit: limit })),
      general ? user.rpc('get_sales_by_product', invoiceParams).then(({ data, error }) => { if (error) throw error; return (data ?? []) as ProductSalesRow[] }) : [],
      general ? user.from('pipeline_stages').select('id,position,pipelines!inner(position)').then(({ data, error }) => { if (error) throw error; return data ?? [] }) : [],
      general ? user.from('custom_fields').select('field_key,label').eq('object_type', 'deal').is('deleted_at', null).then(({ data }) => data ?? []) : [],
      job.ownerId ? admin.from('profiles').select('first_name,last_name').eq('id', job.ownerId).eq('organization_id', job.organizationId).maybeSingle().then(({ data }) => data) : null,
    ])
    const stageOrder = Object.fromEntries((stages as { id: string; position: number; pipelines: { position: number } | { position: number }[] }[])
      .map((stage) => {
        const pipeline = Array.isArray(stage.pipelines) ? stage.pipelines[0] : stage.pipelines
        return [stage.id, (pipeline?.position ?? 999) * 1000 + stage.position]
      }))
    const sheets = buildReportSheets({
      kind: job.kind, from: job.from, to: job.to,
      ownerLabel: job.ownerId ? (owner ? `${owner.first_name} ${owner.last_name}`.trim() : 'Asesor') : 'Todos',
      deals: deals.map(saleFromRow), invoices: invoices.map(invoiceFromRow), products: products.map(productFromRow),
      stageOrder, fieldLabels: Object.fromEntries((fields as { field_key: string; label: string }[]).map((f) => [f.field_key, f.label])),
    })
    const rowCount = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0)
    const bytes = buildXlsx(sheets, (files) => zipSync(files))

    const path = `${folder}/${job.id}.xlsx`
    const fileName = reportExportFileName(job.kind, job.from, job.to)
    const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: XLSX_MIME, upsert: true })
    if (uploadError) throw uploadError
    const { data: signed, error: signError } = await admin.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS, { download: fileName })
    if (signError || !signed) throw signError ?? new Error('No se pudo firmar el enlace')

    await sendTemplatedEmail({
      to: [job.email],
      subject: `Tu exportación está lista: ${kindLabel(job.kind)}`,
      content: {
        title: 'Tu exportación está lista',
        preheader: `${kindLabel(job.kind)} del ${dayLabel(job.from)} al ${dayLabel(job.to)}.`,
        paragraphs: [`Hola ${job.firstName},`, 'Ya puedes descargar el informe que exportaste desde Oblicua CRM.',
          'El enlace vence en 24 horas. Después puedes volver a exportarlo desde Informes.'],
        details: [
          { label: 'Informe', value: kindLabel(job.kind) },
          { label: 'Periodo', value: `${dayLabel(job.from)} – ${dayLabel(job.to)}` },
          { label: 'Filas', value: rowCount.toLocaleString('es-CO') },
          { label: 'Archivo', value: fileName },
        ],
        action: { label: 'Descargar Excel', url: signed.signedUrl },
      },
    })
    await admin.from('report_exports').update({ status: 'done', row_count: rowCount, file_path: path, finished_at: new Date().toISOString() }).eq('id', job.id)
  } catch (cause) {
    const message = (cause instanceof Error ? cause.message : typeof cause === 'object' && cause && 'message' in cause ? String(cause.message) : String(cause)).slice(0, 1000)
    console.error('export-reports:', job.id, message)
    await admin.from('report_exports').update({ status: 'failed', error: message, finished_at: new Date().toISOString() }).eq('id', job.id)
    await sendTemplatedEmail({
      to: [job.email],
      subject: `No se pudo generar tu exportación: ${kindLabel(job.kind)}`,
      content: {
        title: 'No se pudo generar tu exportación',
        paragraphs: [`Hola ${job.firstName},`, 'Tuvimos un problema al generar el informe que pediste. Inténtalo de nuevo en unos minutos desde Informes.'],
        details: [{ label: 'Informe', value: kindLabel(job.kind) }, { label: 'Periodo', value: `${dayLabel(job.from)} – ${dayLabel(job.to)}` }],
        action: { label: 'Ir a Informes', url: `${appUrl()}/reports` },
      },
    }).catch((error) => console.error('export-reports: correo de error', error instanceof Error ? error.message : error))
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: { user: account } } = await user.auth.getUser()
  if (!account?.email) return json(401, { error: 'Se requiere una sesión' })

  let body: Record<string, unknown>
  try { body = await request.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  const parsed = parseRequest(body)
  if (typeof parsed === 'string') return json(400, { error: parsed })

  const { data: profile } = await user.from('profiles').select('organization_id,role,first_name').eq('id', account.id).is('deleted_at', null).maybeSingle()
  if (!profile) return json(403, { error: 'Tu usuario no pertenece a una cuenta activa' })
  // Igual que useCanExport: admin y superadmin siempre; los demás según su permiso
  // individual (user_permissions) y, si no tienen, el de su rol.
  if (profile.role !== 'superadmin' && profile.role !== 'admin') {
    const { data: own, error: ownError } = await user.from('user_permissions').select('can_export').eq('user_id', account.id).maybeSingle()
    if (ownError) {
      console.error('export-reports: permisos', ownError.message)
      return json(500, { error: 'No se pudieron consultar tus permisos' })
    }
    const permission = own ?? (await user.from('role_permissions').select('can_export').eq('role', profile.role).maybeSingle()).data
    if (!permission?.can_export) return json(403, { error: 'No tienes permiso para exportar' })
  }

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: created, error } = await admin.from('report_exports').insert({
    organization_id: profile.organization_id, user_id: account.id, kind: parsed.kind, recipient_email: account.email,
    params: { from: parsed.from, to: parsed.to, owner_id: parsed.ownerId, time_zone: parsed.timeZone },
  }).select('id').single()
  if (error) {
    if (error.code === 'P0429') return json(429, { error: 'Alcanzaste el límite de 5 exportaciones por hora. Intenta más tarde.' })
    console.error('export-reports: registrar', error.message)
    return json(500, { error: 'No se pudo registrar la exportación' })
  }

  const job: Job = { ...parsed, id: created.id, organizationId: profile.organization_id, userId: account.id, email: account.email, firstName: profile.first_name }
  const work = runExport(user, admin, job)
  // Sin EdgeRuntime (pruebas locales) se espera aquí mismo.
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
  else await work
  return json(202, { id: job.id, email: account.email })
})
