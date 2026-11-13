import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { countUnreadNotifications, loadNotifications, markNotificationsRead, type CrmNotification } from '../lib/notificationRepository'
import type { AssociableType } from '../lib/associationRepository'
import { formatDateTime } from '../lib/format'

/** Cada cuánto se revisan las nuevas (además de al volver a la pestaña). */
const POLL_MS = 60 * 1000
const PATHS: Record<AssociableType, string> = { contact: '/contacts', company: '/companies', deal: '/deals' }
const NOUNS: Record<AssociableType, string> = { contact: 'el contacto', company: 'la empresa', deal: 'el negocio' }

/**
 * Campana del encabezado: menciones con @ que recibió quien inició sesión y
 * recordatorios de citas (un día antes). Al abrir una, se marca como leída y se
 * va a la ficha del registro (o a la tarea, en los recordatorios).
 */
export default function NotificationBell() {
  const { userById, recordOf, requestRecords, currentUser } = useCrm()
  const navigate = useNavigate()
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<CrmNotification[] | null>(null)
  const [error, setError] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const refreshCount = useCallback(() => {
    if (document.visibilityState !== 'visible') return
    countUnreadNotifications().then(setUnread).catch(() => undefined)
  }, [])

  useEffect(() => {
    refreshCount()
    const timer = window.setInterval(refreshCount, POLL_MS)
    document.addEventListener('visibilitychange', refreshCount)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshCount) }
  }, [refreshCount])

  // Al abrir: la lista y los registros que nombra.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(false)
    loadNotifications().then((list) => {
      if (cancelled) return
      setItems(list)
      for (const type of ['contact', 'company', 'deal'] as const) {
        const ids = list.filter((item) => item.objectType === type && item.objectId).map((item) => item.objectId!)
        if (ids.length) requestRecords(type, ids)
      }
    }).catch(() => { if (!cancelled) setError(true) })
    function close(event: MouseEvent) { if (!boxRef.current?.contains(event.target as Node)) setOpen(false) }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { cancelled = true; document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open, requestRecords])

  function recordTitle(item: CrmNotification) {
    if (!item.objectType || !item.objectId) return null
    const record = recordOf(item.objectType, item.objectId) as { firstName?: string; lastName?: string; name?: string } | undefined
    if (!record) return null
    return record.name ?? `${record.firstName ?? ''} ${record.lastName ?? ''}`.trim()
  }

  function markLocal(ids?: string[]) {
    const now = new Date().toISOString()
    setItems((prev) => prev?.map((item) => (!item.readAt && (!ids || ids.includes(item.id)) ? { ...item, readAt: now } : item)) ?? prev)
    setUnread((count) => (ids ? Math.max(0, count - ids.length) : 0))
  }

  function openItem(item: CrmNotification) {
    if (!item.readAt) {
      markLocal([item.id])
      void markNotificationsRead([item.id]).catch(() => undefined)
    }
    setOpen(false)
    if (item.kind === 'task_reminder' && item.taskId) navigate(`/tasks?task=${item.taskId}`)
    else if (item.objectType && item.objectId) navigate(`${PATHS[item.objectType]}/${item.objectId}`)
  }

  function markAll() {
    markLocal()
    void markNotificationsRead().catch(() => refreshCount())
  }

  const label = unread ? `Notificaciones: ${unread} sin leer` : 'Notificaciones'
  return (
    <div ref={boxRef} className="relative">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open}
        className={`relative w-9 h-9 rounded-md flex items-center justify-center transition-colors ${open ? 'bg-header-hover text-header-text' : 'text-header-text/80 hover:bg-header-hover hover:text-header-text'}`}>
        <BellIcon className="w-5 h-5" />
        {unread > 0 && <span aria-hidden="true" className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-danger-500 text-white text-[10px] font-semibold leading-4 text-center">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notificaciones" className="absolute right-0 top-full mt-2 z-50 w-[22rem] max-w-[calc(100vw-24px)] bg-card text-navy-700 border border-border-light rounded-lg shadow-xl">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-border-light">
            <span className="text-sm font-semibold">Notificaciones</span>
            {items?.some((item) => !item.readAt) && <button type="button" onClick={markAll} className="text-xs text-link-600 hover:underline">Marcar todas como leídas</button>}
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {error && <p className="px-4 py-6 text-sm text-danger-500">No se pudieron cargar las notificaciones. Revisa la conexión.</p>}
            {!error && items === null && <p className="px-4 py-6 text-sm text-navy-500">Cargando…</p>}
            {!error && items?.length === 0 && <p className="px-4 py-6 text-sm text-navy-500">Aún no tienes notificaciones. Cuando alguien te mencione con @ en una nota o tengas una cita al día siguiente, aparecerá aquí.</p>}
            {!error && items && items.length > 0 && <ul>
              {items.map((item) => {
                const self = item.actorId === currentUser.id
                const actor = item.actorId ? userById(item.actorId)?.name ?? 'Alguien' : 'Alguien'
                const title = recordTitle(item)
                const where = item.objectType ? <> en {NOUNS[item.objectType]}{title ? <> <strong className="font-semibold">{title}</strong></> : null}</> : null
                return <li key={item.id}>
                  <button type="button" onClick={() => openItem(item)}
                    className={`w-full text-left px-4 py-3 border-b border-border-light last:border-b-0 hover:bg-canvas flex gap-3 ${item.readAt ? '' : 'bg-link-500/5'}`}>
                    <span aria-hidden="true" className={`mt-1.5 w-2 h-2 shrink-0 rounded-full ${item.readAt ? 'bg-transparent' : 'bg-link-500'}`} />
                    <span className="min-w-0">
                      <span className="block text-sm">{item.kind === 'task_reminder'
                        ? <><strong className="font-semibold">Recordatorio:</strong> mañana tienes una cita{title ? <> con <strong className="font-semibold">{title}</strong></> : null}</>
                        : self ? <>Te mencionaste{where}</>
                          : <><strong className="font-semibold">{actor}</strong> te mencionó{where}</>}</span>
                      {item.excerpt && <span className="block mt-0.5 text-xs text-navy-500 line-clamp-2">{item.excerpt}</span>}
                      <span className="block mt-1 text-[11px] text-navy-500">{formatDateTime(item.createdAt)}{item.readAt ? '' : ' · sin leer'}</span>
                    </span>
                  </button>
                </li>
              })}
            </ul>}
          </div>
        </div>
      )}
    </div>
  )
}

function BellIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" /><path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  )
}
