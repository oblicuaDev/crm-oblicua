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
    success: 'bg-green-500/12 text-green-600 border-green-500/25',
    danger: 'bg-orange-600/12 text-orange-600 border-orange-600/25',
    info: 'bg-teal-500/12 text-teal-600 border-teal-500/25',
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
    primary: 'bg-green-500 hover:bg-green-600 text-white border-transparent',
    secondary: 'bg-white hover:bg-canvas text-navy-700 border-border',
    ghost: 'bg-transparent hover:bg-canvas text-teal-500 border-transparent',
  }[variant]
  const sizes = { sm: 'px-2.5 py-1 text-xs', md: 'px-4 py-2 text-sm' }[size]
  return (
    <button
      {...props}
      className={`rounded-md border font-medium transition-colors disabled:opacity-50 ${variants} ${sizes} ${props.className ?? ''}`}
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
}: {
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  return (
    <select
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

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const custom = props.className ?? ''
  // Solo ocupa todo el ancho si quien lo usa no fijó uno propio (w-64, w-36…).
  const width = /\bw-/.test(custom) ? '' : 'w-full'
  return (
    <input
      {...props}
      className={`${width} bg-white border border-border-light rounded-md px-3 py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-teal-500 ${custom}`}
    />
  )
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full bg-white border border-border-light rounded-md px-3 py-2 text-sm text-navy-700 placeholder:text-navy-300 focus:outline-none focus:border-teal-500 ${props.className ?? ''}`}
    />
  )
}

export function Label({ children }: { children: ReactNode }) {
  return <label className="block text-xs font-medium text-navy-500 mb-1">{children}</label>
}
