import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { richTextPlain, sanitizeRichText } from '../../lib/richText'
import { Button, Card, ConfirmDialog, Input, Menu, MenuItem, Skeleton, Tooltip, formatDateTime } from '../ui'
import { TIMELINE_PAGE_SIZE, useRecordTimeline } from '../../hooks/useRecordData'
import type { Activity } from '../../types'
import { AttachmentChip } from './RecordAttachments'
import { AVAILABLE_ACTIONS } from './actions'
import { CalendarIcon, ChatIcon, ClockIcon, MoreIcon, PhoneIcon } from '../icons'
import type { Attachment } from '../../lib/attachments'
import { useRecordsById } from '../../hooks/useRecordData'
import ImportRecordsModal from '../ImportRecordsModal'
import CustomFields from '../CustomFields'
import { TIMELINE_IMPORT } from '../../lib/timelineImport'
import type { ActivityTarget } from '../../lib/activityRepository'

/**
 * Piezas compartidas de las fichas a tres columnas (contactos, empresas…):
 * acciones, caja «Información clave», cronología y cajas de asociaciones.
 */

export type Related = { id: string; title: string; subtitle?: string; to?: string }

export function AssociationCard({ title, items, onAdd, onRemove, loading = false }: {
  title: string
  items: Related[]
  loading?: boolean
  /** Sin acción no se muestra «Agregar». */
  onAdd?: () => void
  /** Quita la asociación (no elimina el registro). */
  onRemove?: (item: Related) => Promise<void>
}) {
  const toast = useToast()
  const [removing, setRemoving] = useState<Related | null>(null)
  const [busy, setBusy] = useState(false)

  async function confirmRemove() {
    if (!removing || !onRemove) return
    setBusy(true)
    try {
      await onRemove(removing)
      toast.success('Asociación quitada', { description: removing.title })
      setRemoving(null)
    } catch {
      toast.error('No se pudo quitar la asociación', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    } finally { setBusy(false) }
  }

  return <Card className="overflow-hidden"><details open className="group">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
      <span className="whitespace-nowrap">{title} <span className="font-normal text-navy-500">({items.length})</span></span>
      {onAdd && <button type="button" title={`Agregar ${title.toLowerCase()}`}
        onClick={(event) => { event.preventDefault(); onAdd() }}
        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 pointer-coarse:py-2 text-xs font-medium text-link-600 hover:bg-canvas">
        <span className="text-base leading-none">+</span> Agregar
      </button>}
    </summary>
    <div className="px-3 pb-3 space-y-2">
      {loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Cargando…</p>}
      {!loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Sin registros asociados.</p>}
      {items.map((item) => <div key={item.id} className="group/item relative rounded-md border border-border-light p-2.5 pr-8 hover:bg-canvas">
        {item.to ? <Link to={item.to} className="text-sm font-medium text-link-500">{item.title}</Link> : <span className="text-sm font-medium text-navy-700">{item.title}</span>}
        {item.subtitle && <p className="text-xs text-navy-500 mt-0.5">{item.subtitle}</p>}
        {onRemove && <button type="button" onClick={() => setRemoving(item)} aria-label={`Quitar asociación con ${item.title}`} title="Quitar asociación"
          className="absolute right-1 top-1 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 rounded-full flex items-center justify-center text-navy-500 opacity-0 group-hover/item:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-danger-500">×</button>}
      </div>)}
    </div>
    <ConfirmDialog open={Boolean(removing)} busy={busy} title="Quitar asociación" confirmLabel="Quitar"
      message={<>¿Quitar la asociación con <strong>{removing?.title}</strong>? El registro no se elimina.</>}
      onCancel={() => setRemoving(null)} onConfirm={() => { void confirmRemove() }} />
  </details></Card>
}

// Las cinco primeras van en la fila; el resto se despliega desde «Más».
const VISIBLE_ACTIONS = 5

export function RecordActions({ onNote, onCall, onMeeting, onWhatsapp, onTask }: { onNote: () => void; onCall: () => void; onMeeting: () => void; onWhatsapp: () => void; onTask?: () => void }) {
  const [more, setMore] = useState(false)
  const handlers: Record<string, (() => void) | undefined> = { note: onNote, call: onCall, meeting: onMeeting, whatsapp: onWhatsapp, task: onTask }
  // Solo las acciones que funcionan y que esta pantalla sabe abrir.
  const actions = AVAILABLE_ACTIONS.filter((action) => handlers[action.key])
  const visible = actions.slice(0, VISIBLE_ACTIONS)
  const extra = actions.slice(VISIBLE_ACTIONS)
  return <div className="flex items-start gap-0.5 -mx-2">
    {visible.map((action) => <div key={action.title} className="flex flex-1 min-w-0 flex-col items-center gap-1 text-center">
      <Tooltip label={action.title}><button type="button" onClick={handlers[action.key]} aria-label={action.title}
        className="w-9 h-9 pointer-coarse:w-11 pointer-coarse:h-11 rounded-full border border-border-light bg-card text-navy-700 hover:bg-canvas hover:border-border flex items-center justify-center"><action.icon /></button></Tooltip>
      <span className="text-[11px] leading-tight text-navy-500 w-full truncate">{action.label}</span>
    </div>)}
    {extra.length > 0 && <div className="relative flex flex-1 min-w-0 flex-col items-center gap-1 text-center">
      <Tooltip label="Más acciones"><button type="button" onClick={() => setMore((v) => !v)} aria-label="Más acciones" aria-haspopup="menu" aria-expanded={more}
        className="w-9 h-9 pointer-coarse:w-11 pointer-coarse:h-11 rounded-full border border-border-light bg-card text-navy-700 hover:bg-canvas flex items-center justify-center"><MoreIcon /></button></Tooltip>
      <span className="text-[11px] leading-tight text-navy-500">Más</span>
      <Menu open={more} onClose={() => setMore(false)} className="right-0 top-10 w-48">
        {extra.map((action) => <MenuItem key={action.title} onClick={() => { setMore(false); handlers[action.key]?.() }}>
          <action.icon />{action.title}
        </MenuItem>)}
      </Menu>
    </div>}
  </div>
}

function ActivityActions({ activity }: { activity: Activity }) {
  const { currentUser, deleteActivity } = useCrm()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const isAuthor = activity.authorId === currentUser.id
  const label = activityLabels[activity.type].toLowerCase()

  async function remove() {
    setBusy(true)
    try {
      await deleteActivity(activity)
      toast.success(`${activityLabels[activity.type]} eliminada`)
      setConfirming(false)
    } catch {
      toast.error(`No se pudo eliminar la ${label}`, { description: isAuthor ? 'Revisa la conexión e inténtalo de nuevo.' : 'Solo su autor puede eliminarla.' })
    } finally { setBusy(false) }
  }

  return <div className="relative flex justify-end -mt-1 mb-1">
    <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
      className="text-xs font-medium text-link-600 hover:underline">Acciones ▾</button>
    <Menu open={open} onClose={() => setOpen(false)} className="right-0 top-6 w-40">
      <MenuItem tone="danger" disabled={!isAuthor} title={isAuthor ? undefined : 'Solo el autor puede eliminarla'}
        onClick={() => { setOpen(false); setConfirming(true) }}>Eliminar</MenuItem>
      {!isAuthor && <p className="px-3 pb-2 text-xs text-navy-500">Solo su autor puede eliminarla.</p>}
    </Menu>
    <ConfirmDialog open={confirming} busy={busy} title={`Eliminar ${label}`}
      message={<>¿Seguro que quieres eliminar esta {label}? Dejará de verse en la cronología.</>}
      onConfirm={() => { void remove() }} onCancel={() => setConfirming(false)} />
  </div>
}

const normalizeText = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const activityLabels: Record<Activity['type'], string> = {
  note: 'Nota', call: 'Llamada', meeting: 'Reunión', email: 'Correo', whatsapp: 'WhatsApp',
  association: 'Asociación', attachment: 'Adjunto',
}

/** Actividades que registra la base (asociar, adjuntar): no tienen texto ni se eliminan a mano. */
const isSystemActivity = (activity: Activity) => activity.type === 'association' || activity.type === 'attachment'

const relatedLabels = { contact: 'el contacto', company: 'la empresa', deal: 'el negocio' } as const

/** Nombre y enlace del registro o adjunto de una actividad de sistema. */
function useRelatedRecord(attachments: Attachment[]) {
  const { recordOf } = useCrm()
  // Desde el «otro lado» de una asociación, el registro a mostrar es el destino de la actividad.
  return (activity: Activity, viewer?: { objectType: string; objectId: string }): { name: string; to?: string; attachment?: Attachment; type?: string } | null => {
    const fromOtherSide = viewer && activity.type === 'association' && activity.relatedType === viewer.objectType && activity.relatedId === viewer.objectId
      && !(activity.objectType === viewer.objectType && activity.objectId === viewer.objectId)
    const type = fromOtherSide ? activity.objectType : activity.relatedType
    const id = fromOtherSide ? activity.objectId : activity.relatedId
    if (!id) return null
    if (type === 'contact') { const c = recordOf('contact', id); return c ? { name: `${c.firstName} ${c.lastName}`, to: `/contacts/${id}`, type } : null }
    if (type === 'company') { const c = recordOf('company', id); return c ? { name: c.name, to: `/companies/${id}`, type } : null }
    if (type === 'deal') { const d = recordOf('deal', id); return d ? { name: d.name, to: `/deals/${id}`, type } : null }
    const attachment = attachments.find((x) => x.id === id)
    return attachment ? { name: attachment.fileName, attachment } : null
  }
}

function SystemActivityBody({ activity, viewer, attachments }: { activity: Activity; viewer: { objectType: string; objectId: string }; attachments: Attachment[] }) {
  const related = useRelatedRecord(attachments)(activity, viewer)
  // El otro registro de la asociación se pide por id si aún no se consultó.
  const otherSide = activity.relatedType === viewer.objectType && activity.relatedId === viewer.objectId
  const linkedType = otherSide ? activity.objectType : activity.relatedType
  const linkedId = otherSide ? activity.objectId : activity.relatedId
  useRecordsById(linkedType === 'contact' || linkedType === 'company' || linkedType === 'deal' ? linkedType : 'contact',
    activity.type === 'association' && linkedId && (linkedType === 'contact' || linkedType === 'company' || linkedType === 'deal') ? [linkedId] : [])
  if (activity.type === 'attachment') {
    return <div className="text-sm text-navy-700 flex flex-wrap items-center gap-2">Adjuntó {related?.attachment
      ? <AttachmentChip attachment={related.attachment} />
      : <span className="text-navy-500">un archivo que ya no está disponible</span>}</div>
  }
  const what = related?.type && related.type in relatedLabels ? relatedLabels[related.type as keyof typeof relatedLabels] : 'el registro'
  return <p className="text-sm text-navy-700">Asoció {what} {related?.to
    ? <Link to={related.to} className="font-medium text-link-600 hover:underline">{related.name}</Link>
    : <span className="text-navy-500">(registro no disponible)</span>}</p>
}

/** Título, fecha y hora y participantes de una reunión; cada participante lleva a su ficha. */
function MeetingDetails({ activity }: { activity: Activity }) {
  const participants = useRecordsById('contact', activity.participantIds ?? []).records
  return <div className="mb-2 space-y-1">
    <p className="text-sm font-semibold text-navy-700">{activity.title}</p>
    {activity.occurredAt && <p className="flex items-center gap-1 text-xs text-navy-500"><CalendarIcon className="w-3.5 h-3.5" /> {formatDateTime(activity.occurredAt)}</p>}
    {participants.length > 0 && <p className="text-xs text-navy-500">Participantes: {participants.map((contact, index) => <span key={contact.id}>
      {index > 0 && ', '}<Link to={`/contacts/${contact.id}`} className="text-link-600 hover:underline">{contact.firstName} {contact.lastName}</Link>
    </span>)}</p>}
  </div>
}

/** Encabezado de una llamada o un WhatsApp: el canal con su ícono y el contacto. */
function CallHeading({ activity }: { activity: Activity }) {
  const contact = useRecordsById('contact', activity.participantIds ?? []).records[0]
  const Icon = activity.type === 'whatsapp' ? ChatIcon : PhoneIcon
  return <span className="inline-flex items-center gap-1.5"><Icon className="w-4 h-4 text-navy-500" />{activity.type === 'whatsapp' ? 'WhatsApp con' : 'Llamada con'} {contact ? `${contact.firstName} ${contact.lastName}` : 'contacto no disponible'}</span>
}

/** Sentido, fecha y hora y autor de una llamada o un WhatsApp. */
function CallDetails({ activity, author }: { activity: Activity; author: string }) {
  const contact = useRecordsById('contact', activity.participantIds ?? []).records[0]
  return <p className="mb-2 text-xs text-navy-500">
    {activity.callDirection === 'inbound' ? '↙ Entrante' : '↗ Saliente'}
    {activity.occurredAt && ` · ${formatDateTime(activity.occurredAt)}`}
    {contact && <> · <Link to={`/contacts/${contact.id}`} className="text-link-600 hover:underline">Ver contacto</Link></>}
    {` · ${activity.type === 'whatsapp' ? 'Registrado' : 'Registrada'} por ${author}`}
  </p>
}

/** Desplegable «Acciones» de la cronología; por ahora, importar desde Excel. */
function TimelineActions({ target }: { target: ActivityTarget }) {
  const { importTimeline } = useCrm()
  const [menu, setMenu] = useState(false)
  const [importing, setImporting] = useState(false)
  return <div className="ml-auto relative">
    <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}
      className="text-xs font-medium text-link-600 hover:underline">Acciones ▾</button>
    <Menu open={menu} onClose={() => setMenu(false)} className="right-0 top-6 w-52">
      <MenuItem onClick={() => { setMenu(false); setImporting(true) }}>Importar cronología</MenuItem>
    </Menu>
    <ImportRecordsModal open={importing} onClose={() => setImporting(false)} config={TIMELINE_IMPORT}
      title="Importar cronología" noun={{ singular: 'actividad', created: 'creada', ready: 'lista' }}
      intro="Una fila por nota, llamada, reunión o WhatsApp, con su fecha y hora. Las actividades quedan en este registro; los contactos se indican por correo y deben existir en el CRM."
      onImport={(rows, onProgress) => importTimeline(target, rows, onProgress)} />
  </div>
}

/** Cronología de notas y actividades de un registro (contacto o empresa). */
export function ActivityTimeline({ objectType, objectId, description }: {
  objectType: 'contact' | 'company' | 'deal'
  objectId: string
  description: string
}) {
  const { userById } = useCrm()
  // Carga por registro, de a 20; incluye las asociaciones donde el registro es el «otro lado».
  const { items: all, attachments, hasMore, loading, loadingMore, error, loadMore } = useRecordTimeline(objectType, objectId)
  const relatedOf = useRelatedRecord(attachments)
  const noteAttachments = (activityId: string) => attachments.filter((a) => a.activityId === activityId)
  const [query, setQuery] = useState('')
  const q = normalizeText(query.trim())
  // Busca en el texto visible, el asunto, el tipo y el autor de cada actividad.
  const entries = q ? all.filter((activity) => normalizeText([
    activity.html ? richTextPlain(activity.body) : activity.body,
    activity.subject ?? '',
    activity.title ?? '',
    activityLabels[activity.type],
    relatedOf(activity, { objectType, objectId })?.name ?? '',
    userById(activity.authorId)?.name ?? '',
  ].join(' ')).includes(q)) : all
  return <section className="min-h-[350px]">
    <div className="border-b border-border-light pb-4 mb-4 flex items-start gap-3"><div>
      <h2 className="text-lg font-semibold text-navy-700">Cronología</h2>
      <p className="text-xs text-navy-500 mt-1">{description}</p>
    </div><TimelineActions target={{ objectType, id: objectId }} /></div>
    {all.length > 0 && <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
      placeholder="Buscar actividades" aria-label="Buscar actividades" className="mb-3" />}
    {error && <p role="alert" className="mb-3 text-sm text-danger-500">{error}</p>}
    {loading && all.length === 0 && <div role="status" aria-label="Cargando cronología" className="space-y-3">
      {[0, 1, 2].map((i) => <div key={i} className="rounded-lg border border-border-light p-4 space-y-2.5"><Skeleton className="h-3.5 w-1/3" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-2/3" /></div>)}
    </div>}
    {all.length > 0 && entries.length === 0 && <p className="py-8 text-center text-sm text-navy-500">Ninguna actividad de las cargadas coincide con «{query}».{hasMore && ' Carga más para buscar en actividades anteriores.'}</p>}
    {loading && all.length === 0 ? null : all.length === 0 ? <div className="py-16 text-center"><ClockIcon className="w-8 h-8 mx-auto text-navy-300 mb-3" /><p className="text-sm text-navy-500">Todavía no hay notas ni actividades.</p></div>
      : entries.length > 0 && <ol className="space-y-3">{entries.map((entry) => <li key={entry.id}>
        <details open className="group rounded-lg border border-border-light">
          <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3">
            <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
            <span className="text-sm font-semibold text-navy-700">{entry.type === 'call' || entry.type === 'whatsapp' ? <CallHeading activity={entry} /> : `${activityLabels[entry.type]} de ${userById(entry.authorId)?.name ?? 'usuario no disponible'}`}</span>
            <time className="ml-auto text-xs text-navy-500">{formatDateTime(entry.createdAt)}</time>
          </summary>
          <div className="px-4 pb-4">
            {!isSystemActivity(entry) && <ActivityActions activity={entry} />}
            {isSystemActivity(entry) ? <SystemActivityBody activity={entry} viewer={{ objectType, objectId }} attachments={attachments} /> : <>
            {entry.type === 'meeting' && <MeetingDetails activity={entry} />}
            {(entry.type === 'call' || entry.type === 'whatsapp') && <CallDetails activity={entry} author={userById(entry.authorId)?.name ?? 'usuario no disponible'} />}
            {entry.subject && <p className="text-sm font-medium text-navy-700 mb-1">{entry.subject}</p>}
            {entry.html
              ? <div className="text-sm text-navy-700 [&_a]:text-link-600 [&_a]:underline [&_p]:mb-1" dangerouslySetInnerHTML={{ __html: sanitizeRichText(entry.body) }} />
              : <p className="text-sm text-navy-700 whitespace-pre-wrap">{entry.body}</p>}
            </>}
            {noteAttachments(entry.id).length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Adjuntos de la nota">
              {noteAttachments(entry.id).map((attachment) => <AttachmentChip key={attachment.id} attachment={attachment} />)}
            </div>}
          </div>
        </details>
      </li>)}</ol>}
    {hasMore && <div className="mt-4 text-center">
      <Button onClick={() => { void loadMore() }} disabled={loadingMore}>{loadingMore ? 'Cargando…' : `Ver más (${TIMELINE_PAGE_SIZE} anteriores)`}</Button>
    </div>}
  </section>
}


/** Caja desplegable de la columna izquierda. */
function FieldsCard({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="overflow-hidden"><details open className="group">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span><span>{title}</span>
    </summary>
    <div className="px-4 pb-4 space-y-3">{children}</div>
  </details></Card>
}

/** Campos base y personalizados sin grupo. */
export function AboutCard({ children }: { children: ReactNode }) {
  return <FieldsCard title="Información clave">{children}</FieldsCard>
}

/** Una caja por cada grupo de campos con campos (Configuración → Campos). */
export function FieldGroupCards({ objectType, objectId }: { objectType: 'contact' | 'company' | 'deal'; objectId: string }) {
  const { fieldGroupsFor, fieldsFor } = useCrm()
  const fields = fieldsFor(objectType)
  return <>{fieldGroupsFor(objectType).filter((group) => fields.some((field) => field.groupId === group.id)).map((group) =>
    <FieldsCard key={group.id} title={group.name}><CustomFields objectType={objectType} objectId={objectId} groupId={group.id} hideEmpty /></FieldsCard>)}</>
}

/** Rejilla de la ficha: izquierda (datos), centro (cronología), derecha (asociaciones). */
export function RecordGrid({ back, left, center, right }: { back: ReactNode; left: ReactNode; center: ReactNode; right: ReactNode }) {
  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    {back}
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_280px] gap-5 items-start">
      <aside className="space-y-4">{left}</aside>
      <main>{center}</main>
      <aside className="space-y-4 lg:col-span-2 xl:col-span-1">{right}</aside>
    </div>
  </div>
}
