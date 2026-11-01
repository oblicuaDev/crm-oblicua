import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/useAuth'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { Pagination } from '../../components/list/RecordListPage'
import { Badge, Button, Card, ConfirmDialog, Drawer, Input, Label, Modal, Select } from '../../components/ui'
import { formatDateTime } from '../../lib/format'
import {
  API_BASE_URL, API_SCOPES, WEBHOOK_EVENT_GROUPS, WEBHOOK_EVENT_LABELS, WEBHOOK_STANDARD_PROPERTIES, archiveEndpoint, createApiKey, createEndpoint,
  integrationErrorMessage, loadApiKeys, loadApiRequests, loadDeliveries, loadEndpoints, retryDelivery, revealSecret, revokeApiKey, rotateSecret,
  sendTest, updateEndpoint,
  type ApiKey, type ApiRequest, type DeliveryStatus, type EndpointInput, type WebhookDelivery, type WebhookEndpoint, type WebhookObject,
} from '../../lib/integrationRepository'

type Tab = 'endpoints' | 'deliveries' | 'keys' | 'requests'
const TABS: { value: Tab; label: string }[] = [
  { value: 'endpoints', label: 'Webhooks' },
  { value: 'deliveries', label: 'Registro de envíos' },
  { value: 'keys', label: 'Llaves de la API' },
  { value: 'requests', label: 'Registro de la API' },
]
const PAGE_SIZE = 25
const STATUS: Record<DeliveryStatus, { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  pending: { label: 'Pendiente', tone: 'warning' }, success: { label: 'Entregado', tone: 'success' }, failed: { label: 'Fallido', tone: 'danger' },
}

async function copy(text: string, toast: ReturnType<typeof useToast>) {
  try { await navigator.clipboard.writeText(text); toast.success('Copiado al portapapeles') }
  catch { toast.warning('No se pudo copiar', { description: 'Selecciónalo y cópialo manualmente.' }) }
}

/**
 * Integraciones con servicios externos: webhooks que el CRM envía cuando pasan
 * cosas y llaves para que otros sistemas escriban en el CRM por la API.
 * Referencia de eventos, payloads y rutas: docs/webhooks-api.md.
 */
export default function Webhooks() {
  const { profile } = useAuth()
  const canManage = profile?.role === 'superadmin' || profile?.role === 'admin'
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((item) => item.value === params.get('tab'))?.value ?? 'endpoints') as Tab

  return <div className="space-y-5 max-w-5xl">
    <div>
      <h2 className="font-semibold text-navy-700">Webhooks y API</h2>
      <p className="text-sm text-navy-500 mt-1 max-w-3xl">
        Los <strong>webhooks</strong> avisan a otros sistemas (automatizaciones, plataformas de pago, mensajería) cuando ocurre algo en el CRM:
        se envía un POST firmado con los datos del registro. La <strong>API</strong> permite que esos sistemas consulten y registren contactos y
        negocios en el CRM con una llave de la cuenta. Cada envío y cada petición quedan en un registro para revisar errores.
      </p>
    </div>
    {!canManage
      ? <p className="rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo los administradores de la cuenta pueden ver y configurar las integraciones.</p>
      : <>
        <div className="flex flex-wrap gap-1 border-b border-border-light" role="tablist">
          {TABS.map((item) => <button key={item.value} type="button" role="tab" aria-selected={tab === item.value}
            onClick={() => setParams({ tab: item.value }, { replace: true })}
            className={`px-3 py-2 text-sm -mb-px border-b-2 ${tab === item.value ? 'border-accent-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>{item.label}</button>)}
        </div>
        {tab === 'endpoints' && <EndpointsTab />}
        {tab === 'deliveries' && <DeliveriesTab />}
        {tab === 'keys' && <KeysTab />}
        {tab === 'requests' && <RequestsTab />}
      </>}
  </div>
}

/** Lista que se vuelve a consultar con `reload`. */
function useLoad<T>(load: () => Promise<T>, initial: T) {
  const [state, setState] = useState<{ data: T; loading: boolean; error: string }>({ data: initial, loading: true, error: '' })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let cancelled = false
    load().then((data) => { if (!cancelled) setState({ data, loading: false, error: '' }) })
      .catch(() => { if (!cancelled) setState((prev) => ({ ...prev, loading: false, error: 'No se pudo cargar. Revisa la conexión.' })) })
    return () => { cancelled = true }
  }, [load, version])
  return { ...state, reload: useCallback(() => setVersion((v) => v + 1), []) }
}

// ─── Destinos ─────────────────────────────────────────────────────────────────
function EndpointsTab() {
  const toast = useToast()
  const { currentUser } = useCrm()
  const endpoints = useLoad(loadEndpoints, [] as WebhookEndpoint[])
  const [editing, setEditing] = useState<WebhookEndpoint | 'new' | null>(null)
  const [secretFor, setSecretFor] = useState<WebhookEndpoint | null>(null)
  const [removing, setRemoving] = useState<WebhookEndpoint | null>(null)
  const [busy, setBusy] = useState(false)
  const [, setParams] = useSearchParams()

  async function test(endpoint: WebhookEndpoint) {
    try {
      await sendTest(endpoint.id)
      toast.success('Evento de prueba en cola', { description: 'Revisa el resultado en el registro de envíos.' })
    } catch (cause) { toast.error('No se pudo enviar la prueba', { description: integrationErrorMessage(cause) }) }
  }

  async function remove() {
    if (!removing) return
    setBusy(true)
    try {
      await archiveEndpoint(removing.id, currentUser.id)
      toast.success('Destino eliminado', { description: removing.name })
      setRemoving(null)
      endpoints.reload()
    } catch (cause) { toast.error('No se pudo eliminar', { description: integrationErrorMessage(cause) }) }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <div className="flex items-center gap-3">
      <p className="text-sm text-navy-500">Cada destino recibe los eventos elegidos. Si no responde con un código 2xx en 10 segundos, se reintenta (1 min, 5 min, 30 min, 2 h y 6 h).</p>
      <Button variant="primary" className="ml-auto shrink-0" onClick={() => setEditing('new')}>Crear destino</Button>
    </div>
    {endpoints.error && <p role="alert" className="text-sm text-danger-500">{endpoints.error}</p>}
    {endpoints.loading && <p className="text-sm text-navy-500">Cargando…</p>}
    {!endpoints.loading && !endpoints.data.length && <Card className="p-8 text-center text-sm text-navy-500">Aún no hay destinos de webhooks.</Card>}
    {endpoints.data.map((endpoint) => <Card key={endpoint.id} className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-navy-700">{endpoint.name}</h3>
        {endpoint.active ? <Badge tone="success">Activo</Badge> : <Badge>Desactivado</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setParams({ tab: 'deliveries', endpoint: endpoint.id }, { replace: true })}>Envíos</Button>
          <Button size="sm" disabled={!endpoint.active} onClick={() => { void test(endpoint) }}>Enviar prueba</Button>
          <Button size="sm" onClick={() => setSecretFor(endpoint)}>Secreto de firma</Button>
          <Button size="sm" onClick={() => setEditing(endpoint)}>Editar</Button>
          <button type="button" onClick={() => setRemoving(endpoint)} className="text-xs text-danger-500 hover:underline px-1">Eliminar</button>
        </div>
      </div>
      <p className="text-sm text-navy-700 font-mono break-all">{endpoint.url}</p>
      <div className="flex flex-wrap gap-1">{endpoint.events.map((event) => {
        const properties = event.endsWith('.propertyChange') ? endpoint.properties.filter((p) => p.startsWith(event.replace('propertyChange', ''))).length : 0
        return <Badge key={event} tone="info">{WEBHOOK_EVENT_LABELS[event] ?? event}{properties > 0 && ` · ${properties} ${properties === 1 ? 'propiedad' : 'propiedades'}`}</Badge>
      })}</div>
    </Card>)}

    {editing && <EndpointDrawer endpoint={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={endpoints.reload} />}
    {secretFor && <SecretModal endpoint={secretFor} onClose={() => setSecretFor(null)} />}
    <ConfirmDialog open={Boolean(removing)} busy={busy} title="Eliminar destino"
      message={<>¿Eliminar <strong>{removing?.name}</strong>? Dejará de recibir eventos y sus envíos pendientes se cancelan. El registro de envíos se conserva.</>}
      onCancel={() => setRemoving(null)} onConfirm={() => { void remove() }} />
  </div>
}

function EndpointDrawer({ endpoint, onClose, onSaved }: { endpoint?: WebhookEndpoint; onClose: () => void; onSaved: () => void }) {
  const { organization } = useAuth()
  const { currentUser, fieldsFor } = useCrm()
  const toast = useToast()
  const [form, setForm] = useState<EndpointInput>(endpoint ?? { name: '', url: 'https://', events: [], properties: [], active: true })
  const [busy, setBusy] = useState(false)

  /** Propiedades suscribibles ('<objeto>.<clave>'): estándar, personalizadas y las ya suscritas de campos archivados. */
  function propertyOptions(object: WebhookObject) {
    const options = [
      ...WEBHOOK_STANDARD_PROPERTIES[object],
      ...(object === 'product' ? [] : fieldsFor(object).filter((field) => field.type !== 'file').map((field) => ({ value: field.key, label: field.label }))),
    ].map((option) => ({ value: `${object}.${option.value}`, label: option.label }))
    const orphans = form.properties.filter((p) => p.startsWith(`${object}.`) && !options.some((option) => option.value === p))
    return [...options, ...orphans.map((value) => ({ value, label: value.slice(object.length + 1) }))]
  }
  const missingProperties = WEBHOOK_EVENT_GROUPS.filter((group) => group.object && form.events.includes(`${group.object}.propertyChange`)
    && !form.properties.some((p) => p.startsWith(`${group.object}.`)))
  const valid = form.name.trim() && /^https:\/\/[^\s/?#]+\S*$/.test(form.url.trim()) && form.events.length > 0 && !missingProperties.length

  function toggle(event: string, on: boolean) {
    const object = event.replace('.propertyChange', '')
    setForm((prev) => ({
      ...prev,
      events: on ? [...prev.events, event] : prev.events.filter((item) => item !== event),
      // Sin el evento, sus propiedades sobran (la base las rechaza).
      properties: !on && event.endsWith('.propertyChange') ? prev.properties.filter((p) => !p.startsWith(`${object}.`)) : prev.properties,
    }))
  }

  function toggleProperties(values: string[], on: boolean) {
    setForm((prev) => ({ ...prev, properties: on ? [...new Set([...prev.properties, ...values])] : prev.properties.filter((p) => !values.includes(p)) }))
  }

  function toggleAll() {
    if (form.events.length) { setForm({ ...form, events: [], properties: [] }); return }
    setForm({
      ...form,
      events: WEBHOOK_EVENT_GROUPS.flatMap((group) => group.events.map((item) => item.value)),
      properties: WEBHOOK_EVENT_GROUPS.flatMap((group) => group.object ? propertyOptions(group.object).map((option) => option.value) : []),
    })
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!valid || busy || !organization) return
    setBusy(true)
    try {
      if (endpoint) await updateEndpoint(endpoint.id, form)
      else await createEndpoint(organization.id, currentUser.id, form)
      toast.success(endpoint ? 'Destino actualizado' : 'Destino creado', { description: endpoint ? undefined : 'Copia el secreto de firma para validar los envíos en el receptor.' })
      onSaved()
      onClose()
    } catch (cause) {
      toast.error('No se pudo guardar el destino', { description: integrationErrorMessage(cause) })
      setBusy(false)
    }
  }

  return <Drawer open title={endpoint ? 'Editar destino' : 'Crear destino'} onClose={onClose}
    footer={<div className="flex justify-end gap-2">
      <Button type="button" onClick={onClose}>Cancelar</Button>
      <Button type="submit" form="endpoint-form" variant="primary" disabled={!valid || busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
    </div>}>
    <form id="endpoint-form" onSubmit={save} className="space-y-4">
      <div><Label>Nombre *</Label><Input autoFocus maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. Automatizaciones Make" /></div>
      <div><Label>URL del receptor (https) *</Label><Input type="url" maxLength={2000} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" /></div>
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Activo
      </label>
      <div>
        <div className="flex items-center mb-1"><Label>Eventos *</Label>
          <button type="button" className="ml-auto text-xs text-link-500 hover:underline" onClick={toggleAll}>
            {form.events.length ? 'Quitar todos' : 'Elegir todos'}
          </button>
        </div>
        <p className="text-xs text-navy-500 mb-2">Los mismos tipos de evento que HubSpot. En los cambios de propiedad se eligen las propiedades: llega un evento por cada una que cambie.</p>
        <div className="space-y-3">{WEBHOOK_EVENT_GROUPS.map((group) => <fieldset key={group.label}>
          <legend className="text-xs font-semibold text-navy-500 mb-1">{group.label}</legend>
          {group.events.map((item) => <div key={item.value}>
            <label className="flex items-center gap-2 text-sm text-navy-700 py-0.5">
              <input type="checkbox" checked={form.events.includes(item.value)} onChange={(e) => toggle(item.value, e.target.checked)} />
              {item.label} <code className="text-xs text-navy-500">{item.value}</code>
            </label>
            {group.object && item.value.endsWith('.propertyChange') && form.events.includes(item.value)
              && <PropertyPicker options={propertyOptions(group.object)} selected={form.properties}
                missing={missingProperties.includes(group)} onToggle={toggleProperties} />}
          </div>)}
        </fieldset>)}</div>
      </div>
    </form>
  </Drawer>
}

function PropertyPicker({ options, selected, missing, onToggle }: {
  options: { value: string; label: string }[]; selected: string[]; missing: boolean; onToggle: (values: string[], on: boolean) => void
}) {
  const all = options.map((option) => option.value)
  const allSelected = all.every((value) => selected.includes(value))
  return <div className="ml-6 mt-1 mb-2 rounded-md border border-border-light bg-canvas px-3 py-2">
    <div className="flex items-center mb-1">
      <span className="text-xs font-medium text-navy-500">Propiedades</span>
      <button type="button" className="ml-auto text-xs text-link-500 hover:underline" onClick={() => onToggle(all, !allSelected)}>
        {allSelected ? 'Ninguna' : 'Todas'}
      </button>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">{options.map((option) => <label key={option.value} className="flex items-center gap-2 text-sm text-navy-700 py-0.5 min-w-0">
      <input type="checkbox" checked={selected.includes(option.value)} onChange={(e) => onToggle([option.value], e.target.checked)} />
      <span className="truncate">{option.label}</span> <code className="text-xs text-navy-500 truncate">{option.value.split('.')[1]}</code>
    </label>)}</div>
    {missing && <p role="alert" className="text-xs text-danger-500 mt-1">Elige al menos una propiedad.</p>}
  </div>
}

function SecretModal({ endpoint, onClose }: { endpoint: WebhookEndpoint; onClose: () => void }) {
  const toast = useToast()
  const [secret, setSecret] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    revealSecret(endpoint.id).then(setSecret).catch((cause) => toast.error('No se pudo leer el secreto', { description: integrationErrorMessage(cause) }))
  }, [endpoint.id, toast])

  async function rotate() {
    setBusy(true)
    try {
      setSecret(await rotateSecret(endpoint.id))
      toast.success('Secreto rotado', { description: 'Actualízalo en el receptor: las firmas con el anterior dejarán de coincidir.' })
      setConfirming(false)
    } catch (cause) { toast.error('No se pudo rotar el secreto', { description: integrationErrorMessage(cause) }) }
    finally { setBusy(false) }
  }

  return <Modal open title={`Secreto de firma · ${endpoint.name}`} onClose={onClose}>
    <div className="space-y-4 text-sm">
      <p className="text-navy-500">Cada envío lleva <code>X-Oblicua-Signature: v1=…</code>, el HMAC-SHA256 de <code>{'<X-Oblicua-Timestamp>.<cuerpo>'}</code> con este secreto. Guárdalo solo en el receptor.</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 break-all rounded-md bg-canvas border border-border-light px-3 py-2 text-xs">{secret || 'Cargando…'}</code>
        <Button size="sm" disabled={!secret} onClick={() => { void copy(secret, toast) }}>Copiar</Button>
      </div>
      {confirming
        ? <div className="rounded-md bg-tan-100 border border-tan-300 p-3 space-y-2">
          <p className="text-tan-700">El receptor dejará de validar los envíos hasta que se actualice con el secreto nuevo.</p>
          <div className="flex gap-2 justify-end"><Button size="sm" onClick={() => setConfirming(false)}>Cancelar</Button><Button size="sm" variant="primary" disabled={busy} onClick={() => { void rotate() }}>Rotar secreto</Button></div>
        </div>
        : <button type="button" className="text-xs text-danger-500 hover:underline" onClick={() => setConfirming(true)}>Rotar secreto…</button>}
    </div>
  </Modal>
}

// ─── Registro de envíos ───────────────────────────────────────────────────────
function DeliveriesTab() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const endpointId = params.get('endpoint') ?? ''
  const [status, setStatus] = useState<'' | DeliveryStatus>('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)
  const endpoints = useLoad(loadEndpoints, [] as WebhookEndpoint[])
  const load = useCallback(() => loadDeliveries({ status: status || undefined, endpointId: endpointId || undefined }, (page - 1) * PAGE_SIZE, PAGE_SIZE), [status, endpointId, page])
  const deliveries = useLoad(load, { rows: [] as WebhookDelivery[], total: 0 })
  const endpointName = (id: string) => endpoints.data.find((endpoint) => endpoint.id === id)?.name ?? 'Destino eliminado'

  async function retry(delivery: WebhookDelivery) {
    try {
      await retryDelivery(delivery.id)
      toast.success('Envío reprogramado')
      deliveries.reload()
    } catch (cause) { toast.error('No se pudo reintentar', { description: integrationErrorMessage(cause) }) }
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs font-medium text-navy-500">Destino
        <Select value={endpointId} className="mt-1 block min-w-48" onChange={(value) => { setPage(1); setParams(value ? { tab: 'deliveries', endpoint: value } : { tab: 'deliveries' }, { replace: true }) }}
          options={[{ value: '', label: 'Todos' }, ...endpoints.data.map((endpoint) => ({ value: endpoint.id, label: endpoint.name }))]} />
      </label>
      <label className="text-xs font-medium text-navy-500">Estado
        <Select value={status} className="mt-1 block min-w-36" onChange={(value) => { setPage(1); setStatus(value as '' | DeliveryStatus) }}
          options={[{ value: '', label: 'Todos' }, { value: 'failed', label: 'Fallidos' }, { value: 'pending', label: 'Pendientes' }, { value: 'success', label: 'Entregados' }]} />
      </label>
      <Button className="ml-auto" onClick={deliveries.reload}>Actualizar</Button>
    </div>
    {deliveries.error && <p role="alert" className="text-sm text-danger-500">{deliveries.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[860px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th className="py-3 px-4 font-medium">Fecha</th><th className="py-3 px-4 font-medium">Evento</th><th className="py-3 px-4 font-medium">Destino</th>
        <th className="py-3 px-4 font-medium">Estado</th><th className="py-3 px-4 font-medium text-right">Intentos</th><th className="py-3 px-4 font-medium">Resultado</th>
      </tr></thead>
      <tbody>{deliveries.data.rows.map((delivery) => <DeliveryRow key={delivery.id} delivery={delivery} endpoint={endpointName(delivery.endpointId)}
        open={open === delivery.id} onToggle={() => setOpen(open === delivery.id ? null : delivery.id)} onRetry={() => { void retry(delivery) }} />)}</tbody>
    </table>
      {!deliveries.loading && !deliveries.data.rows.length && <p className="p-8 text-center text-sm text-navy-500">No hay envíos registrados.</p>}
      {deliveries.loading && !deliveries.data.rows.length && <p className="p-8 text-center text-sm text-navy-500">Cargando…</p>}
    </Card>
    <Pagination total={deliveries.data.total} shown={deliveries.data.rows.length} page={page} pageSize={PAGE_SIZE} plural="envíos" onPage={setPage} />
  </div>
}

function DeliveryRow({ delivery, endpoint, open, onToggle, onRetry }: { delivery: WebhookDelivery; endpoint: string; open: boolean; onToggle: () => void; onRetry: () => void }) {
  const result = delivery.responseStatus ? `HTTP ${delivery.responseStatus}` : delivery.error ? 'Sin respuesta' : '—'
  return <>
    <tr className="border-b border-border-light hover:bg-canvas cursor-pointer" onClick={onToggle} aria-expanded={open}>
      <td className="py-2.5 px-4 whitespace-nowrap text-navy-500">{formatDateTime(delivery.createdAt)}</td>
      <td className="py-2.5 px-4"><span className="text-navy-700">{WEBHOOK_EVENT_LABELS[delivery.event] ?? delivery.event}</span> <code className="text-xs text-navy-500">{delivery.event}</code></td>
      <td className="py-2.5 px-4 text-navy-700">{endpoint}</td>
      <td className="py-2.5 px-4"><Badge tone={STATUS[delivery.status].tone}>{STATUS[delivery.status].label}</Badge></td>
      <td className="py-2.5 px-4 text-right text-navy-700">{delivery.attempts}</td>
      <td className="py-2.5 px-4 text-navy-700 whitespace-nowrap">{result}{delivery.durationMs !== undefined && <span className="text-navy-500"> · {delivery.durationMs} ms</span>}</td>
    </tr>
    {open && <tr className="border-b border-border-light bg-canvas"><td colSpan={6} className="px-4 py-3 space-y-2 text-xs">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-navy-500">
        <span>Envío: <code>{delivery.id}</code></span>
        {delivery.lastAttemptAt && <span>Último intento: {formatDateTime(delivery.lastAttemptAt)}</span>}
        {delivery.status === 'pending' && <span>Próximo intento: {formatDateTime(delivery.nextAttemptAt)}</span>}
        {delivery.deliveredAt && <span>Entregado: {formatDateTime(delivery.deliveredAt)}</span>}
        {delivery.status === 'failed' && <button type="button" onClick={(e) => { e.stopPropagation(); onRetry() }} className="text-link-500 hover:underline">Reintentar</button>}
      </div>
      {delivery.error && <p className="text-danger-600"><strong>Error:</strong> {delivery.error}</p>}
      {delivery.responseBody && <div><p className="font-semibold text-navy-700">Respuesta del receptor</p><pre className="whitespace-pre-wrap break-all bg-card border border-border-light rounded p-2 max-h-40 overflow-auto">{delivery.responseBody}</pre></div>}
      <div><p className="font-semibold text-navy-700">Payload</p>
        <pre className="whitespace-pre-wrap break-all bg-card border border-border-light rounded p-2 max-h-72 overflow-auto">{delivery.payload ? JSON.stringify(delivery.payload, null, 2) : 'Se arma en el primer intento.'}</pre></div>
    </td></tr>}
  </>
}

// ─── Llaves de la API ─────────────────────────────────────────────────────────
function KeysTab() {
  const toast = useToast()
  const { currentUser, userById } = useCrm()
  const keys = useLoad(loadApiKeys, [] as ApiKey[])
  const [creating, setCreating] = useState(false)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)
  const [busy, setBusy] = useState(false)

  async function revoke() {
    if (!revoking) return
    setBusy(true)
    try {
      await revokeApiKey(revoking.id, currentUser.id)
      toast.success('Llave revocada', { description: revoking.name })
      setRevoking(null)
      keys.reload()
    } catch (cause) { toast.error('No se pudo revocar', { description: integrationErrorMessage(cause) }) }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <Card className="p-4 text-sm space-y-2">
      <p className="text-navy-700">URL base de la API</p>
      <div className="flex items-center gap-2"><code className="flex-1 break-all rounded-md bg-canvas border border-border-light px-3 py-2 text-xs">{API_BASE_URL}</code>
        <Button size="sm" onClick={() => { void copy(API_BASE_URL, toast) }}>Copiar</Button></div>
      <p className="text-navy-500">Autenticación: <code>Authorization: Bearer ocrm_…</code>. Las escrituras quedan a nombre de quien creó la llave; si ese usuario se desactiva, la llave deja de funcionar.</p>
    </Card>
    <div className="flex"><Button variant="primary" className="ml-auto" onClick={() => setCreating(true)}>Crear llave</Button></div>
    {keys.error && <p role="alert" className="text-sm text-danger-500">{keys.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[760px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th className="py-3 px-4 font-medium">Nombre</th><th className="py-3 px-4 font-medium">Llave</th><th className="py-3 px-4 font-medium">Permisos</th>
        <th className="py-3 px-4 font-medium">Último uso</th><th className="py-3 px-4 font-medium">Creada</th><th className="py-3 px-4"><span className="sr-only">Acciones</span></th>
      </tr></thead>
      <tbody>{keys.data.map((key) => <tr key={key.id} className={`border-b border-border-light last:border-0 ${key.revokedAt ? 'opacity-60' : ''}`}>
        <td className="py-2.5 px-4 text-navy-700 font-medium">{key.name}</td>
        <td className="py-2.5 px-4"><code className="text-xs">{key.prefix}_…</code></td>
        <td className="py-2.5 px-4"><div className="flex flex-wrap gap-1">{key.scopes.map((scope) => <Badge key={scope}>{scope}</Badge>)}</div></td>
        <td className="py-2.5 px-4 whitespace-nowrap text-navy-500">{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : 'Nunca'}</td>
        <td className="py-2.5 px-4 whitespace-nowrap text-navy-500">{formatDateTime(key.createdAt)} · {userById(key.createdBy)?.name ?? '—'}</td>
        <td className="py-2.5 px-4 text-right">{key.revokedAt ? <Badge tone="danger">Revocada</Badge>
          : <button type="button" onClick={() => setRevoking(key)} className="text-xs text-danger-500 hover:underline">Revocar</button>}</td>
      </tr>)}</tbody>
    </table>
      {!keys.loading && !keys.data.length && <p className="p-8 text-center text-sm text-navy-500">Aún no hay llaves de la API.</p>}
    </Card>
    {creating && <CreateKeyModal onClose={() => setCreating(false)} onCreated={keys.reload} />}
    <ConfirmDialog open={Boolean(revoking)} busy={busy} title="Revocar llave" confirmLabel="Revocar"
      message={<>¿Revocar <strong>{revoking?.name}</strong>? Los sistemas que la usan dejarán de tener acceso de inmediato.</>}
      onCancel={() => setRevoking(null)} onConfirm={() => { void revoke() }} />
  </div>
}

function CreateKeyModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(['contacts:read', 'contacts:write'])
  const [created, setCreated] = useState('')
  const [busy, setBusy] = useState(false)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim() || !scopes.length || busy) return
    setBusy(true)
    try {
      setCreated((await createApiKey(name, scopes)).apiKey)
      onCreated()
    } catch (cause) { toast.error('No se pudo crear la llave', { description: integrationErrorMessage(cause) }) }
    finally { setBusy(false) }
  }

  return <Modal open title={created ? 'Llave creada' : 'Crear llave de la API'} onClose={onClose}>
    {created
      ? <div className="space-y-4 text-sm">
        <p className="rounded-md bg-tan-100 border border-tan-300 px-3 py-2 text-tan-700">Cópiala ahora: <strong>no se vuelve a mostrar</strong>. Si se pierde, revócala y crea otra.</p>
        <div className="flex items-center gap-2"><code className="flex-1 break-all rounded-md bg-canvas border border-border-light px-3 py-2 text-xs">{created}</code>
          <Button size="sm" onClick={() => { void copy(created, toast) }}>Copiar</Button></div>
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Listo</Button></div>
      </div>
      : <form onSubmit={create} className="space-y-4">
        <div><Label>Nombre *</Label><Input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Formulario del sitio web" /></div>
        <fieldset><legend className="block text-xs font-medium text-navy-500 mb-1">Permisos *</legend>
          {API_SCOPES.map((scope) => <label key={scope.value} className="flex items-center gap-2 text-sm text-navy-700 py-0.5">
            <input type="checkbox" checked={scopes.includes(scope.value)}
              onChange={(e) => setScopes((prev) => e.target.checked ? [...prev, scope.value] : prev.filter((item) => item !== scope.value))} />
            {scope.label} <code className="text-xs text-navy-500">{scope.value}</code>
          </label>)}
        </fieldset>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || !scopes.length}>{busy ? 'Creando…' : 'Crear llave'}</Button></div>
      </form>}
  </Modal>
}

// ─── Registro de la API ───────────────────────────────────────────────────────
function RequestsTab() {
  const [page, setPage] = useState(1)
  const keys = useLoad(loadApiKeys, [] as ApiKey[])
  const load = useCallback(() => loadApiRequests((page - 1) * PAGE_SIZE, PAGE_SIZE), [page])
  const requests = useLoad(load, { rows: [] as ApiRequest[], total: 0 })
  const keyName = (id: string) => keys.data.find((key) => key.id === id)?.name ?? '—'

  return <div className="space-y-3">
    <div className="flex"><Button className="ml-auto" onClick={requests.reload}>Actualizar</Button></div>
    {requests.error && <p role="alert" className="text-sm text-danger-500">{requests.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[760px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th className="py-3 px-4 font-medium">Fecha</th><th className="py-3 px-4 font-medium">Petición</th><th className="py-3 px-4 font-medium">Respuesta</th>
        <th className="py-3 px-4 font-medium">Llave</th><th className="py-3 px-4 font-medium text-right">Duración</th>
      </tr></thead>
      <tbody>{requests.data.rows.map((request) => <tr key={request.id} className="border-b border-border-light last:border-0">
        <td className="py-2.5 px-4 whitespace-nowrap text-navy-500">{formatDateTime(request.createdAt)}</td>
        <td className="py-2.5 px-4"><code className="text-xs">{request.method} {request.path}</code></td>
        <td className="py-2.5 px-4"><Badge tone={request.status < 300 ? 'success' : request.status < 500 ? 'warning' : 'danger'}>{request.status}</Badge>
          {request.error && <span className="ml-2 text-xs text-navy-500">{request.error}</span>}</td>
        <td className="py-2.5 px-4 text-navy-700">{keyName(request.apiKeyId)}</td>
        <td className="py-2.5 px-4 text-right text-navy-500">{request.durationMs ?? '—'} ms</td>
      </tr>)}</tbody>
    </table>
      {!requests.loading && !requests.data.rows.length && <p className="p-8 text-center text-sm text-navy-500">No hay peticiones registradas.</p>}
    </Card>
    <Pagination total={requests.data.total} shown={requests.data.rows.length} page={page} pageSize={PAGE_SIZE} plural="peticiones" onPage={setPage} />
  </div>
}
