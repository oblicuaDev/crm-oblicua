import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { ActivityType } from '../types'
import { SortIcon } from './icons'

export const cop = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

export function formatDate(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('es-CO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function Avatar({ initials, size = 'md' }: { initials: string; size?: 'sm' | 'md' | 'lg' }) {
  const dims = {
    sm: 'w-5 h-5 text-[9px]',
    md: 'w-7 h-7 text-[10px]',
    lg: 'w-10 h-10 text-sm',
  }[size]
  return (
    <div
      className={`${dims} shrink-0 rounded-full bg-navy-300 text-white flex items-center justify-center font-semibold`}
    >
      {initials}
    </div>
  )
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'warning' | 'success' | 'danger' | 'info'
}) {
  const tones = {
    neutral: 'bg-canvas text-navy-700 border-border-light',
    warning: 'bg-tan-300/25 text-tan-700 border-tan-300/40',
    success: 'bg-success-50 text-success-600 border-success-500/25',
    danger: 'bg-danger-50 text-danger-600 border-danger-500/25',
    info: 'bg-link-50 text-link-600 border-link-500/25',
  }[tone]
  return (
    <span className={`inline-block border rounded px-2 py-0.5 text-xs font-medium ${tones}`}>
      {children}
    </span>
  )
}

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md'
}) {
  const variants = {
    primary: 'bg-primary hover:bg-primary-hover text-primary-text border-transparent',
    secondary: 'bg-card hover:bg-canvas text-navy-700 border-border',
    ghost: 'bg-transparent hover:bg-canvas text-link-500 border-transparent',
  }[variant]
  const sizes = { sm: 'px-2.5 py-1 text-xs', md: 'px-4 py-2 text-sm' }[size]
  return (
    <button
      {...props}
      className={`rounded-full border font-medium transition-colors disabled:opacity-50 ${variants} ${sizes} ${props.className ?? ''}`}
    >
      {children}
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`bg-card border border-border-light rounded-lg ${className}`}>{children}</div>
  )
}

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-navy-500 mb-0.5">{label}</p>
      <div className="text-sm text-navy-700">{value || '—'}</div>
    </div>
  )
}

export function Select({
  value,
  onChange,
  options,
  className = '',
  ...rest
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  return (
    <select
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`bg-card border border-border rounded-md px-2.5 py-2 text-sm text-navy-700 focus:outline-none focus:border-link-500 focus:ring-2 focus:ring-link-500/20 disabled:opacity-60 ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export const activityMeta: Record<
  ActivityType,
  { label: string; icon: string; tone: 'neutral' | 'info' | 'success' | 'warning' }
> = {
  note: { label: 'Nota', icon: '📝', tone: 'warning' },
  call: { label: 'Llamada', icon: '📞', tone: 'info' },
  meeting: { label: 'Reunión', icon: '📅', tone: 'success' },
  email: { label: 'Correo', icon: '✉️', tone: 'neutral' },
  whatsapp: { label: 'WhatsApp', icon: '💬', tone: 'success' },
  association: { label: 'Asociación', icon: '🔗', tone: 'neutral' },
  attachment: { label: 'Adjunto', icon: '📎', tone: 'neutral' },
}

/**
 * Al abrir un diálogo el foco entra en él (salvo que un campo ya lo haya
 * tomado con autoFocus) y al cerrarlo vuelve a donde estaba.
 */
function useDialogFocus(open: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const panel = ref.current
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [open, ref])
}

/** Escape cierra solo el diálogo de más arriba, no el panel que lo contiene. */
function closeOnEscape(onClose: () => void) {
  return (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onClose()
  }
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Cerrar"
      className="-mr-1.5 w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-navy-500 hover:bg-canvas hover:text-navy-700 text-xl leading-none">
      ×
    </button>
  )
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialogFocus(open, ref)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4 animate-[fade-in_0.15s_ease-out]">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        onKeyDown={closeOnEscape(onClose)}
        className="bg-card rounded-lg shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto focus:outline-none">
        <div className="flex items-center justify-between gap-4 border-b border-border-light px-5 py-3">
          <h2 id={titleId} className="font-semibold text-navy-700">{title}</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

const DRAWER_EXIT_MS = 200

/** Panel lateral flotante a la derecha, para crear o previsualizar sin salir de la lista. */
export function Drawer({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  // Se mantiene montado mientras dura la animación de salida.
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(false)
  if (open && !mounted) setMounted(true)
  if (!open && shown) setShown(false)
  useEffect(() => {
    if (open) {
      // Dos frames: el primero pinta el panel fuera de pantalla, el segundo lo desliza.
      let inner = 0
      const outer = requestAnimationFrame(() => { inner = requestAnimationFrame(() => setShown(true)) })
      return () => { cancelAnimationFrame(outer); cancelAnimationFrame(inner) }
    }
    const timer = setTimeout(() => setMounted(false), DRAWER_EXIT_MS)
    return () => clearTimeout(timer)
  }, [open])
  const ref = useRef<HTMLElement>(null)
  const titleId = useId()
  useDialogFocus(open, ref)

  if (!mounted) return null
  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-colors motion-reduce:transition-none ${shown ? 'bg-navy-900/35 duration-300' : 'bg-navy-900/0 duration-200'}`}
      onClick={onClose}
    >
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full max-w-md h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-card shadow-xl flex flex-col transition-transform motion-reduce:transition-none focus:outline-none ${shown ? 'translate-x-0 duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]' : 'translate-x-full duration-200 ease-[cubic-bezier(0.4,0,1,1)]'}`}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={closeOnEscape(onClose)}
      >
        <div className="flex items-center justify-between gap-4 border-b border-border-light px-5 py-4">
          <h2 id={titleId} className="font-semibold text-navy-700 min-w-0">{title}</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-border-light px-5 py-3">{footer}</div>}
      </aside>
    </div>
  )
}

export function Input(props: React.ComponentProps<'input'>) {
  const custom = props.className ?? ''
  // Solo ocupa todo el ancho si quien lo usa no fijó uno propio (w-64, w-36…).
  const width = /\bw-/.test(custom) ? '' : 'w-full'
  // Los buscadores van completamente redondeados.
  const shape = props.type === 'search' ? 'rounded-full px-4' : 'rounded-md px-3'
  return (
    <input
      {...props}
      className={`${width} ${shape} bg-card border border-border py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-link-500 focus:ring-2 focus:ring-link-500/20 disabled:opacity-60 ${custom}`}
    />
  )
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full bg-card border border-border rounded-md px-3 py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-link-500 focus:ring-2 focus:ring-link-500/20 ${props.className ?? ''}`}
    />
  )
}

export function Label({ children }: { children: ReactNode }) {
  return <label className="block text-xs font-medium text-navy-500 mb-1">{children}</label>
}

/** Confirmación para acciones destructivas; reutilizable en cualquier objeto. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Eliminar',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel?: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal open={open} title={title} onClose={busy ? () => undefined : onCancel}>
      <div className="space-y-5">
        <div className="text-sm text-navy-700">{message}</div>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onCancel} disabled={busy}>Cancelar</Button>
          <Button type="button" onClick={onConfirm} disabled={busy}
            className="!bg-danger-500 hover:!bg-danger-600 !text-white !border-transparent">
            {busy ? 'Eliminando…' : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export type SortDirection = 'asc' | 'desc'
export type SortState<K extends string> = { key: K; direction: SortDirection }

/** Encabezado de tabla que ordena por su columna; un segundo clic invierte el sentido. */
export function SortableHeader<K extends string>({
  label,
  column,
  sort,
  onSort,
  className = '',
  ...thProps
}: {
  label: string
  column: K
  sort: SortState<K>
  onSort: (next: SortState<K>) => void
  className?: string
} & Omit<React.ThHTMLAttributes<HTMLTableCellElement>, 'className'>) {
  const active = sort.key === column
  return (
    <th {...thProps} scope="col" aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'} className={`py-3 px-4 font-medium whitespace-nowrap ${className}`}>
      <button
        type="button"
        onClick={() => onSort({ key: column, direction: active && sort.direction === 'asc' ? 'desc' : 'asc' })}
        className={`group inline-flex items-center gap-1 hover:text-navy-700 ${active ? 'text-navy-700' : ''}`}
      >
        {label}
        <span aria-hidden="true" className={`text-xs ${active ? '' : 'opacity-0 group-hover:opacity-40'}`}>
          {active && sort.direction === 'desc' ? '↓' : '↑'}
        </span>
      </button>
    </th>
  )
}

export type SortOption<K extends string> = { value: K; label: string; kind: 'date' | 'number' | 'text' }

/** Textos y orden de los dos sentidos: el primero es el que se aplica al elegir ese campo. */
const SORT_DIRECTIONS: Record<SortOption<string>['kind'], [SortDirection, string][]> = {
  date: [['desc', 'Más reciente'], ['asc', 'Más antiguo']],
  number: [['desc', 'Mayor'], ['asc', 'Menor']],
  text: [['asc', 'A → Z'], ['desc', 'Z → A']],
}

/** «Ordenar por»: campo y sentido. Complementa a las cabeceras: comparte su mismo orden. */
export function SortMenu<K extends string>({ options, sort, onSort }: {
  options: SortOption<K>[]
  sort: SortState<K>
  onSort: (next: SortState<K>) => void
}) {
  const [open, setOpen] = useState(false)
  const fieldId = useId()
  const kind = options.find((option) => option.value === sort.key)?.kind ?? 'text'
  return <div className="relative">
    <Button onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}
      className={`inline-flex items-center gap-1.5 ${open ? '!border-link-500 !text-link-600' : ''}`}>
      <SortIcon /> Ordenar por
    </Button>
    {open && <>
      <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
      <div role="dialog" aria-label="Ordenar por" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}
        className="absolute left-0 top-11 z-20 w-[calc(100vw-2rem)] max-w-96 rounded-lg border border-border-light bg-card p-4 shadow-lg animate-[fade-in_0.12s_ease-out]">
        <label htmlFor={fieldId} className="block text-xs font-medium text-navy-500 mb-1.5">Ordenar por</label>
        <div className="flex flex-wrap items-center gap-2">
          <Select id={fieldId} autoFocus value={sort.key} className="min-w-0 flex-1 basis-40" options={options}
            onChange={(value) => {
              const next = options.find((option) => option.value === value)
              if (next) onSort({ key: next.value, direction: SORT_DIRECTIONS[next.kind][0][0] })
            }} />
          <div role="group" aria-label="Sentido" className="flex shrink-0 rounded-full border border-border overflow-hidden">
            {SORT_DIRECTIONS[kind].map(([direction, label]) => <button key={direction} type="button" aria-pressed={sort.direction === direction}
              onClick={() => onSort({ ...sort, direction })}
              className={`whitespace-nowrap px-3 py-1.5 text-sm ${sort.direction === direction ? 'bg-selected text-selected-text' : 'bg-card text-navy-700 hover:bg-canvas'}`}>{label}</button>)}
          </div>
        </div>
      </div>
    </>}
  </div>
}

/**
 * Valor monetario entero (COP): solo admite dígitos y se muestra formateado
 * mientras se escribe, p. ej. «$ 15.000.000».
 */
export function MoneyInput({ value, onChange, className = '', ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number | null
  onChange: (value: number | null) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const display = value === null ? '' : cop.format(value)
  // El texto se reformatea en cada tecla: el cursor se deja al final para que
  // los dígitos se agreguen y se borren en orden.
  useLayoutEffect(() => {
    const input = ref.current
    if (input && document.activeElement === input) input.setSelectionRange(display.length, display.length)
  }, [display])
  return (
    <Input
      {...props}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={display}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, '').slice(0, 15)
        onChange(digits ? Number(digits) : null)
      }}
      onKeyDown={(event) => {
        // Retroceso borra siempre el último dígito, aunque el cursor esté tras un separador.
        if (event.key === 'Backspace' && value !== null && event.currentTarget.selectionStart === event.currentTarget.selectionEnd) {
          event.preventDefault()
          const digits = String(value).slice(0, -1)
          onChange(digits ? Number(digits) : null)
        }
        props.onKeyDown?.(event)
      }}
      className={className}
    />
  )
}

/**
 * Tooltip propio (aparece al pasar el mouse o al enfocar con teclado), más
 * visible que el `title` nativo. Funciona también sobre botones deshabilitados.
 */
export function Tooltip({ label, children, side = 'top' }: { label: string; children: ReactNode; side?: 'top' | 'bottom' }) {
  return (
    <span className="relative inline-flex group/tip">
      {children}
      <span role="tooltip"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 whitespace-nowrap rounded-md bg-navy-900 px-2 py-1 text-[11px] font-medium text-white shadow-lg opacity-0 transition-opacity delay-75 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 ${side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}>
        {label}
      </span>
    </span>
  )
}

/**
 * Menú desplegable bajo un botón. Al abrir enfoca la primera opción; las
 * flechas, Inicio y Fin recorren las opciones; Escape y Tab lo cierran y el
 * foco vuelve al botón que lo abrió. El botón y la posición los pone quien lo usa.
 */
export function Menu({ open, onClose, className = '', style, children }: {
  open: boolean
  onClose: () => void
  /** Posición y ancho, p. ej. «right-0 top-11 w-48». */
  className?: string
  /** Coordenadas, cuando el menú debe salir de un contenedor con scroll («!fixed»). */
  style?: React.CSSProperties
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    // Sin opciones habilitadas, el foco queda en el menú para que Escape lo cierre.
    const first = ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
    ;(first ?? ref.current)?.focus()
    return () => {
      // Solo se devuelve el foco si sigue dentro del menú (no si otra acción ya lo movió).
      if (previous?.isConnected && (!document.activeElement || document.activeElement === document.body)) previous.focus({ preventScroll: true })
    }
  }, [open])
  if (!open) return null

  function onKeyDown(event: React.KeyboardEvent) {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus() }
    if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); onClose() }
    else if (event.key === 'Tab') onClose()
    else if (event.key === 'ArrowDown') focusAt(index + 1)
    else if (event.key === 'ArrowUp') focusAt(index - 1)
    else if (event.key === 'Home') focusAt(0)
    else if (event.key === 'End') focusAt(items.length - 1)
  }

  return <>
    <div className="fixed inset-0 z-10" onClick={onClose} />
    <div ref={ref} role="menu" tabIndex={-1} onKeyDown={onKeyDown} style={style}
      className={`absolute z-20 focus:outline-none bg-card border border-border-light rounded-lg shadow-lg py-1 text-left animate-[fade-in_0.12s_ease-out] ${className}`}>
      {children}
    </div>
  </>
}

/** Opción de un `Menu`. */
export function MenuItem({ children, tone = 'default', className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'default' | 'danger'
}) {
  return (
    <button type="button" role="menuitem" {...props}
      className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm hover:bg-canvas focus:bg-canvas focus:outline-none disabled:text-navy-300 disabled:hover:bg-transparent ${tone === 'danger' ? 'text-danger-500' : 'text-navy-700'} ${className}`}>
      {children}
    </button>
  )
}

/** Bloque gris que pulsa mientras llega el contenido real. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse motion-reduce:animate-none rounded bg-border-light ${className}`} />
}

/** Filas de relleno con la forma de una tabla mientras carga. */
export function TableSkeleton({ rows = 6, columns }: { rows?: number; columns: number }) {
  return <>{Array.from({ length: rows }, (_, row) => <tr key={row} className="border-b border-border-light last:border-0">
    {Array.from({ length: columns }, (_, column) => <td key={column} className="py-3.5 px-4">
      <Skeleton className={`h-3.5 ${column === 0 ? 'w-40' : 'w-24'}`} />
    </td>)}
  </tr>)}</>
}

/** Ficha de registro (tres columnas) mientras carga. */
export function RecordSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <Skeleton className="h-4 w-24 mb-5" />
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_280px] gap-5 items-start">
      <div className="space-y-4">
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-3"><Skeleton className="w-10 h-10 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div></div>
          <Skeleton className="h-8 w-full" />
        </Card>
        <Card className="p-5 space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-3.5 w-full" />)}</Card>
      </div>
      <div className="space-y-3"><Skeleton className="h-6 w-40" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
      <div className="hidden xl:block space-y-4">{[0, 1].map((i) => <Card key={i} className="p-5 space-y-3"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-10 w-full" /></Card>)}</div>
    </div>
  </div>
}

/** Encabezado común de las pantallas: título, descripción y acciones a la derecha. */
export function PageHeader({ title, subtitle, actions, className = 'mb-5' }: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return <div className={`flex flex-wrap items-center gap-3 ${className}`}>
    <div className="min-w-0">
      <h1 className="text-xl font-semibold text-navy-700">{title}</h1>
      {subtitle && <p className="text-sm text-navy-500 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
}
