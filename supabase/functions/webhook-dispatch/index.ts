// Envía los webhooks pendientes a los destinos de cada cuenta.
// La llama la base (pg_net) cuando se registra un evento y cada minuto con
// pg_cron si hay envíos vencidos (migración 20261107095000_webhooks_api.sql); no
// hay sesión de usuario, así que se despliega con verify_jwt = false y exige el
// secreto compartido WEBHOOK_DISPATCH_SECRET en el encabezado x-dispatch-secret.
//
// Cada envío: POST JSON firmado (X-Oblicua-Signature), 10 s de espera máxima,
// sin seguir redirecciones. La base decide el siguiente estado y los reintentos
// (complete_webhook_delivery); aquí solo se hace la llamada y se registra el resultado.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import { blockedResolvedTarget, sameSecret, truncate, webhookHeaders } from '../_shared/integrations.ts'

type Claimed = { id: string; url: string; secret: string; event: string; payload: unknown; attempts: number }

const REQUEST_TIMEOUT_MS = 10_000
// La función espera hasta este margen el primer intento de un evento recién creado
// (la base lo agenda unos segundos después para que llegue completo).
const MAX_WAIT_SECONDS = 15
const MAX_RUN_MS = 60_000

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

async function deliver(admin: ReturnType<typeof createClient>, delivery: Claimed) {
  const started = Date.now()
  let status: number | null = null
  let body = ''
  let error: string | null = await blockedResolvedTarget(delivery.url, (host, type) => Deno.resolveDns(host, type))
  if (!error) {
    try {
      const payload = JSON.stringify(delivery.payload)
      const response = await fetch(delivery.url, {
        method: 'POST',
        headers: await webhookHeaders(delivery.secret, delivery, payload),
        body: payload,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      status = response.status
      body = truncate(await response.text().catch(() => ''))
      if (status >= 300 && status < 400) error = `Redirección ${status} no seguida`
    } catch (cause) {
      error = cause instanceof DOMException && cause.name === 'TimeoutError'
        ? `Sin respuesta en ${REQUEST_TIMEOUT_MS / 1000} s`
        : `No se pudo conectar: ${cause instanceof Error ? cause.message : String(cause)}`
    }
  }
  const { data: next, error: saveError } = await admin.rpc('complete_webhook_delivery', {
    p_id: delivery.id, p_response_status: status, p_response_body: body || null, p_error: error, p_duration_ms: Date.now() - started,
  })
  // Sin el resultado guardado, el envío se vuelve a tomar al vencer su bloqueo (2 min).
  if (saveError) console.error('webhook-dispatch: resultado', delivery.id, saveError.message)
  return next as string | null
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })
  if (!sameSecret(request.headers.get('x-dispatch-secret') ?? '', env('WEBHOOK_DISPATCH_SECRET'))) return json(401, { error: 'No autorizado' })

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const started = Date.now()
  const result = { sent: 0, retrying: 0, failed: 0 }
  while (Date.now() - started < MAX_RUN_MS) {
    const { data, error } = await admin.rpc('claim_webhook_deliveries', { p_limit: 20 })
    if (error) {
      console.error('webhook-dispatch: cola', error.message)
      return json(500, { error: 'No se pudo leer la cola' })
    }
    const claimed = (data ?? []) as Claimed[]
    if (!claimed.length) {
      const { data: wait } = await admin.rpc('next_webhook_due_in')
      if (wait === null || wait === undefined || Number(wait) > MAX_WAIT_SECONDS) break
      await new Promise((resolve) => setTimeout(resolve, Math.max(250, Number(wait) * 1000 + 100)))
      continue
    }
    for (const next of await Promise.all(claimed.map((delivery) => deliver(admin, delivery)))) {
      if (next === 'success') result.sent++
      else if (next === 'pending') result.retrying++
      else result.failed++
    }
  }
  return json(200, result)
})
