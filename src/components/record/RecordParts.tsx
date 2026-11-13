import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { richTextPlain, sanitizeRichText } from '../../lib/richText'
import { Button, Card, ConfirmDialog, FormattedText, Input, Menu, MenuItem, RICH_TEXT_CLASSES, Skeleton, Tooltip } from '../ui'
import { formatDateTime } from '../../lib/format'
import { TIMELINE_PAGE_SIZE, useDealsTaskLinks, useRecordLinks, useRecordTimeline } from '../../hooks/useRecordData'
import { useTasksById } from '../../hooks/useTasks'
import { useActivityComments } from '../../hooks/useComments'
import CommentThread from '../CommentThread'
import { formatProgress } from '../../lib/taskDisplay'
import { TASK_STATUS_LABELS, type Activity, type Task } from '../../types'
import { NoteAttachments } from './RecordAttachments'
import { AVAILABLE_ACTIONS } from './actions'
import { CalendarIcon, ChatIcon, ClockIcon, MoreIcon, NoteIcon, PhoneIcon } from '../icons'
import NoteComposer from '../NoteComposer'
import { useMentions } from '../MentionPicker'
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

  return <Card className="overflow-hidden"><details open className="group card-collapse">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs -rotate-90 group-open:rotate-0">▾</span>
      <span className="whitespace-nowrap">{title} <span className="font-normal text-navy-500">({items.length})</span></span>
      {onAdd && <button type="button" title={`Agregar ${title.toLowerCase()}`}
        onClick={(event) => { event.preventDefault(); onAdd() }}
        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 pointer-coarse:py-2 text-xs font-medium text-link-600 hover:bg-canvas">
        <span className="text-base leading-none">+</span> Agregar
      </button>}
    </summary>
    <div className="card-collapse-body"><div className="px-3 pb-3 space-y-2">
      {loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Cargando…</p>}
      {!loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Sin registros asociados.</p>}
      {items.map((item) => <div key={item.id} className="group/item relative rounded-md border border-border-light p-2.5 pr-8 hover:bg-canvas">
        {item.to ? <Link to={item.to} className="text-sm font-medium text-link-500">{item.title}</Link> : <span className="text-sm font-medium text-navy-700">{item.title}</span>}
        {item.subtitle && <p className="text-xs text-navy-500 mt-0.5">{item.subtitle}</p>}
        {onRemove && <button type="button" onClick={() => setRemoving(item)} aria-label={`Quitar asociación con ${item.title}`} title="Quitar asociación"
          className="absolute right-1 top-1 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 rounded-full flex items-center justify-center text-navy-500 opacity-0 group-hover/item:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-danger-500">×</button>}
      </div>)}
    </div></div>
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

function ActivityActions({ activity, onEdit }: { activity: Activity; onEdit?: () => void }) {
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
      {onEdit && <MenuItem onClick={() => { setOpen(false); onEdit() }}>Editar</MenuItem>}
      <MenuItem tone="danger" disabled={!isAuthor} title={isAuthor ? undefined : 'Solo el autor puede eliminarla'}
        onClick={() => { setOpen(false); setConfirming(true) }}>Eliminar</MenuItem>
      {!isAuthor && <p className="px-3 pb-2 text-xs text-navy-500">Solo su autor puede eliminarla.</p>}
    </Menu>
    <ConfirmDialog open={confirming} busy={busy} title={`Eliminar ${label}`}
      message={<>¿Seguro que quieres eliminar esta {label}? Dejará de verse en la cronología.</>}
      onConfirm={() => { void remove() }} onCancel={() => setConfirming(false)} />
  </div>
}

/** Texto de una actividad para editarlo: el HTML saneado, o el texto plano con sus saltos de línea. */
function editableHtml(activity: Activity) {
  if (activity.html) return sanitizeRichText(activity.body)
  return activity.body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')
}

/** Edición en línea del texto de una nota, llamada, reunión o WhatsApp (con menciones @). */
function ActivityEditor({ activity, onDone }: { activity: Activity; onDone: () => void }) {
  const { editActivity } = useCrm()
  const toast = useToast()
  const editorRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [hasText, setHasText] = useState(true)
  const refresh = () => setHasText(Boolean(richTextPlain(editorRef.current?.innerHTML ?? '')))
  const mentions = useMentions(editorRef, refresh)
  // Una nota necesita texto; en llamadas, reuniones y WhatsApp las notas son opcionales.
  const required = activity.type === 'note'

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.innerHTML = editableHtml(activity)
    editor.focus()
    // Cursor al final del texto.
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    // Solo al abrir: si la cronología se recarga mientras se edita, el borrador no se pisa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity.id])

  async function save() {
    const html = sanitizeRichText(editorRef.current?.innerHTML ?? '')
    if (required && !richTextPlain(html)) return
    setBusy(true)
    try {
      await editActivity(activity, richTextPlain(html) ? html : '')
      toast.success(`${activityLabels[activity.type]} actualizada`)
      onDone()
    } catch {
      toast.error(`No se pudo editar la ${activityLabels[activity.type].toLowerCase()}`, { description: 'Solo su autor o un administrador puede editarla.' })
      setBusy(false)
    }
  }

  return <div className="space-y-2">
    <div ref={editorRef} contentEditable={!busy} suppressContentEditableWarning role="textbox" aria-multiline="true"
      aria-label={`Editar ${activityLabels[activity.type].toLowerCase()}`}
      data-placeholder="Escribe la nota… (@ para mencionar a alguien)"
      onInput={() => { refresh(); mentions.detect() }}
      onKeyDown={(event) => {
        if (mentions.onKeyDown(event)) return
        if (event.key === 'Escape') { event.preventDefault(); onDone() }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save() }
      }}
      onClick={mentions.detect}
      onBlur={mentions.close}
      onPaste={(event) => {
        // Solo texto: el formato pegado de otras páginas no se conserva.
        event.preventDefault()
        const text = event.clipboardData.getData('text/plain')
        if (text) document.execCommand('insertText', false, text)
      }}
      className={`rich-editor min-h-24 max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border-light px-3 py-2 text-sm text-navy-700 focus:outline-none focus:border-link-500 ${RICH_TEXT_CLASSES}`} />
    {mentions.picker}
    <div className="flex justify-end gap-2">
      <Button size="sm" disabled={busy} onClick={onDone}>Cancelar</Button>
      <Button size="sm" variant="primary" disabled={busy || (required && !hasText)} onClick={() => { void save() }}>{busy ? 'Guardando…' : 'Guardar'}</Button>
    </div>
  </div>
}

const normalizeText = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const activityLabels: Record<Activity['type'], string> = {
  note: 'Nota', call: 'Llamada', meeting: 'Reunión', email: 'Correo', whatsapp: 'WhatsApp',
  association: 'Asociación', attachment: 'Adjunto',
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

type ComposerKind = 'note' | 'call' | 'meeting' | 'whatsapp'

/**
 * «Crear nota» y el desplegable «Acciones» de la cronología, como en HubSpot: crear una nota,
 * llamada, reunión o WhatsApp en este registro sin volver al panel izquierdo, o importar desde Excel.
 */
function TimelineActions({ target }: { target: ActivityTarget }) {
  const { importTimeline } = useCrm()
  const [menu, setMenu] = useState(false)
  const [importing, setImporting] = useState(false)
  const [composer, setComposer] = useState<ComposerKind | null>(null)
  const compose = (kind: ComposerKind) => { setMenu(false); setComposer(kind) }
  return <div className="ml-auto relative flex shrink-0 items-center gap-3 whitespace-nowrap">
    <button type="button" onClick={() => setComposer('note')}
      className="inline-flex items-center gap-1 text-xs font-medium text-link-600 hover:underline"><NoteIcon className="w-3.5 h-3.5" /> Crear nota</button>
    <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}
      className="text-xs font-medium text-link-600 hover:underline">Acciones ▾</button>
    <Menu open={menu} onClose={() => setMenu(false)} className="right-0 top-6 w-52">
      <MenuItem onClick={() => compose('note')}>Crear nota</MenuItem>
      <MenuItem onClick={() => compose('call')}>Registrar llamada</MenuItem>
      <MenuItem onClick={() => compose('whatsapp')}>Registrar WhatsApp</MenuItem>
      <MenuItem onClick={() => compose('meeting')}>Registrar reunión</MenuItem>
      <MenuItem onClick={() => { setMenu(false); setImporting(true) }}>Importar cronología</MenuItem>
    </Menu>
    {composer && <NoteComposer key={composer} kind={composer} target={target} onClose={() => setComposer(null)} />}
    <ImportRecordsModal open={importing} onClose={() => setImporting(false)} config={TIMELINE_IMPORT}
      title="Importar cronología" noun={{ singular: 'actividad', created: 'creada', ready: 'lista' }}
      intro="Una fila por nota, llamada, reunión o WhatsApp, con su fecha y hora. Las actividades quedan en este registro; los contactos se indican por correo y deben existir en el CRM."
      onImport={(rows, onProgress) => importTimeline(target, rows, onProgress)} />
  </div>
}

/** Tarea asociada dentro de la cronología; se gestiona en el módulo de tareas. */
/** En la cronología de un contacto, el negocio del que viene una actividad o tarea. */
function DealOrigin({ dealId }: { dealId: string }) {
  const { records } = useRecordsById('deal', [dealId])
  const deal = records[0]
  return <span className="text-xs text-navy-500 truncate">· Negocio{' '}
    {deal ? <Link to={`/deals/${dealId}`} className="text-link-600 hover:underline">{deal.name}</Link> : '…'}
  </span>
}

function TaskEntry({ task, fromDeal }: { task: Task; fromDeal?: string }) {
  const { taskTypeById, userById } = useCrm()
  return <details open className="group rounded-lg border border-border-light">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3">
      <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
      <span className="text-sm font-semibold text-navy-700">Tarea de {userById(task.createdBy)?.name ?? 'usuario no disponible'}</span>
      {fromDeal && <DealOrigin dealId={fromDeal} />}
      <time className="ml-auto shrink-0 text-xs text-navy-500">{formatDateTime(task.createdAt)}</time>
    </summary>
    <div className="px-4 pb-4">
      <Link to={`/tasks?task=${task.id}`} className="text-sm font-medium text-link-600 hover:underline">{task.title}</Link>
      <p className="text-xs text-navy-500 mt-0.5">{[
        taskTypeById(task.typeId)?.name,
        task.status === 'done' ? TASK_STATUS_LABELS.done : formatProgress(task.progress),
        task.dueAt && `vence ${formatDateTime(task.dueAt)}`,
      ].filter(Boolean).join(' · ')}</p>
      {task.description && <FormattedText text={task.description} className="mt-2 text-sm text-navy-700" />}
    </div>
  </details>
}

/** Actividades que admiten comentarios del equipo (no los registros automáticos de asociaciones o adjuntos). */
const COMMENTABLE = new Set<Activity['type']>(['note', 'call', 'meeting', 'email', 'whatsapp'])

type TimelineEntry = { kind: 'activity'; at: number; activity: Activity } | { kind: 'task'; at: number; task: Task }

/** Cronología de un registro: notas, llamadas, reuniones y tareas, de la más reciente a la más antigua. */
export function ActivityTimeline({ objectType, objectId, description }: {
  objectType: 'contact' | 'company' | 'deal'
  objectId: string
  description: string
}) {
  const { userById, taskTypeById, currentUser } = useCrm()
  const { idsOf } = useRecordLinks(objectType, objectId)
  // La cronología de un contacto incluye las actividades y tareas de sus negocios.
  const dealIds = objectType === 'contact' ? idsOf('deal') : []
  // Actividades de a 20; las tareas asociadas se traen todas y se intercalan por fecha.
  const { items: activities, attachments, hasMore, loading, loadingMore, error, loadMore } = useRecordTimeline(objectType, objectId, dealIds)
  const dealTasks = useDealsTaskLinks(dealIds)
  const ownTaskIds = idsOf('task')
  const { tasks } = useTasksById([...new Set([...ownTaskIds, ...dealTasks.map((link) => link.taskId)])])
  // Negocio de origen de lo que no pertenece directamente al contacto.
  const dealOfActivity = (activity: Activity) => objectType === 'contact' && activity.objectType === 'deal' ? activity.objectId : undefined
  const dealOfTask = (task: Task) => ownTaskIds.includes(task.id) ? undefined : dealTasks.find((link) => link.taskId === task.id)?.dealId
  // Mientras queden actividades por cargar, una tarea más antigua espera su turno: si no, saldría fuera de orden.
  const oldest = hasMore && activities.length ? new Date(activities[activities.length - 1].createdAt).getTime() : 0
  const all: TimelineEntry[] = [
    ...activities.map((activity) => ({ kind: 'activity' as const, at: new Date(activity.createdAt).getTime(), activity })),
    ...tasks.map((task) => ({ kind: 'task' as const, at: new Date(task.createdAt).getTime(), task })).filter((entry) => entry.at >= oldest),
  ].sort((a, b) => b.at - a.at)
  const noteAttachments = (activityId: string) => attachments.filter((a) => a.activityId === activityId)
  const comments = useActivityComments(activities.filter((activity) => COMMENTABLE.has(activity.type)).map((activity) => activity.id))
  const [query, setQuery] = useState('')
  // Actividad cuyo texto se está editando.
  const [editingId, setEditingId] = useState<string | null>(null)
  // Su autor o un administrador de la cuenta pueden editar el texto.
  const canEdit = (activity: Activity) => COMMENTABLE.has(activity.type) && activity.type !== 'email'
    && (activity.authorId === currentUser.id || currentUser.role === 'admin')
  const q = normalizeText(query.trim())
  // Busca en el texto visible, el asunto, el tipo y el autor de cada entrada.
  const searchable = (entry: TimelineEntry) => entry.kind === 'task'
    ? [entry.task.title, richTextPlain(entry.task.description ?? ''), 'Tarea', taskTypeById(entry.task.typeId)?.name ?? '', userById(entry.task.createdBy)?.name ?? '']
    : [
      entry.activity.html ? richTextPlain(entry.activity.body) : entry.activity.body,
      entry.activity.subject ?? '',
      entry.activity.title ?? '',
      activityLabels[entry.activity.type],
      userById(entry.activity.authorId)?.name ?? '',
    ]
  const entries = q ? all.filter((entry) => normalizeText(searchable(entry).join(' ')).includes(q)) : all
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
    {all.length > 0 && entries.length === 0 && <p className="py-8 text-center text-sm text-navy-500">Nada de lo cargado coincide con «{query}».{hasMore && ' Carga más para buscar en actividades anteriores.'}</p>}
    {loading && all.length === 0 ? null : all.length === 0 ? <div className="py-16 text-center"><ClockIcon className="w-8 h-8 mx-auto text-navy-300 mb-3" /><p className="text-sm text-navy-500">Todavía no hay notas, llamadas, reuniones ni tareas.</p></div>
      : entries.length > 0 && <ol className="space-y-3">{entries.map((item) => item.kind === 'task' ? <li key={item.task.id}><TaskEntry task={item.task} fromDeal={dealOfTask(item.task)} /></li> : <li key={item.activity.id}>
        <details open className="group rounded-lg border border-border-light">
          <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3">
            <span aria-hidden="true" className="text-navy-500 text-xs transition-transform -rotate-90 group-open:rotate-0">▾</span>
            <span className="text-sm font-semibold text-navy-700">{item.activity.type === 'call' || item.activity.type === 'whatsapp' ? <CallHeading activity={item.activity} /> : `${activityLabels[item.activity.type]} de ${userById(item.activity.authorId)?.name ?? 'usuario no disponible'}`}</span>
            {dealOfActivity(item.activity) && <DealOrigin dealId={dealOfActivity(item.activity)!} />}
            <time className="ml-auto shrink-0 text-xs text-navy-500">{formatDateTime(item.activity.createdAt)}</time>
          </summary>
          <div className="px-4 pb-4">
            <ActivityActions activity={item.activity} onEdit={canEdit(item.activity) && editingId !== item.activity.id ? () => setEditingId(item.activity.id) : undefined} />
            {item.activity.type === 'meeting' && <MeetingDetails activity={item.activity} />}
            {(item.activity.type === 'call' || item.activity.type === 'whatsapp') && <CallDetails activity={item.activity} author={userById(item.activity.authorId)?.name ?? 'usuario no disponible'} />}
            {item.activity.subject && <p className="text-sm font-medium text-navy-700 mb-1">{item.activity.subject}</p>}
            {editingId === item.activity.id
              ? <ActivityEditor activity={item.activity} onDone={() => setEditingId(null)} />
              : item.activity.html
                ? <div className={`text-sm text-navy-700 break-words ${RICH_TEXT_CLASSES}`} dangerouslySetInnerHTML={{ __html: sanitizeRichText(item.activity.body) }} />
                : <p className="text-sm text-navy-700 whitespace-pre-wrap break-words">{item.activity.body}</p>}
            {noteAttachments(item.activity.id).length > 0 && <NoteAttachments attachments={noteAttachments(item.activity.id)} />}
            {COMMENTABLE.has(item.activity.type) && <CommentThread comments={comments.commentsFor(item.activity.id)}
              onAdd={(body) => comments.add(item.activity.id, body)} onEdit={comments.edit} onRemove={comments.remove} />}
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
  return <Card className="overflow-hidden"><details open className="group card-collapse">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs -rotate-90 group-open:rotate-0">▾</span><span>{title}</span>
    </summary>
    <div className="card-collapse-body"><div className="px-4 pb-4 space-y-3">{children}</div></div>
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

/** Rejilla de la ficha: izquierda (datos), centro (pestañas), derecha (asociaciones). */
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
