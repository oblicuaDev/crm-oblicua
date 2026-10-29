import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ActivityType } from '../types'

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
    secondary: 'bg-white hover:bg-canvas text-navy-700 border-border',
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
    <div className={`bg-white border border-border-light rounded-lg ${className}`}>{children}</div>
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
      className={`bg-white border border-border-light rounded-md px-2.5 py-1.5 text-sm text-navy-700 ${className}`}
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
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border-light px-5 py-3">
          <h2 className="font-semibold text-navy-700">{title}</h2>
          <button onClick={onClose} className="text-navy-500 hover:text-navy-700 text-xl leading-none">
            ×
          </button>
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

  if (!mounted) return null
  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-colors motion-reduce:transition-none ${shown ? 'bg-navy-900/35 duration-300' : 'bg-navy-900/0 duration-200'}`}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        className={`w-full max-w-md h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-white shadow-xl flex flex-col transition-transform motion-reduce:transition-none ${shown ? 'translate-x-0 duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]' : 'translate-x-full duration-200 ease-[cubic-bezier(0.4,0,1,1)]'}`}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}
      >
        <div className="flex items-center justify-between gap-4 border-b border-border-light px-5 py-4">
          <h2 className="font-semibold text-navy-700 min-w-0">{title}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="text-navy-500 hover:text-navy-700 text-xl leading-none">
            ×
          </button>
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
      className={`${width} ${shape} bg-white border border-border-light py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-link-500 ${custom}`}
    />
  )
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full bg-white border border-border-light rounded-md px-3 py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-link-500 ${props.className ?? ''}`}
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
}: {
  label: string
  column: K
  sort: SortState<K>
  onSort: (next: SortState<K>) => void
  className?: string
}) {
  const active = sort.key === column
  return (
    <th scope="col" aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'} className={`py-3 px-4 font-medium whitespace-nowrap ${className}`}>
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
