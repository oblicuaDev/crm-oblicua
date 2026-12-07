import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type ToastType = 'success' | 'error' | 'warning'

export type ToastInput = {
  type: ToastType
  title: string
  description?: string
  /** Enlace interno opcional, p. ej. a la ficha del registro creado. */
  action?: { label: string; to: string }
  /** Milisegundos antes de cerrarse sola; 0 la deja fija. */
  duration?: number
}

type Toast = ToastInput & { id: number }

type ToastApi = {
  notify: (toast: ToastInput) => void
  success: (title: string, options?: Omit<ToastInput, 'type' | 'title'>) => void
  error: (title: string, options?: Omit<ToastInput, 'type' | 'title'>) => void
  warning: (title: string, options?: Omit<ToastInput, 'type' | 'title'>) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const styles: Record<ToastType, { box: string; icon: string; symbol: string }> = {
  success: { box: 'border-success-500/40 bg-success-50', icon: 'bg-success-500', symbol: '✓' },
  error: { box: 'border-danger-500/40 bg-danger-50', icon: 'bg-danger-500', symbol: '!' },
  warning: { box: 'border-tan-300 bg-tan-100', icon: 'bg-tan-300', symbol: '!' },
}

let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const dismiss = useCallback((id: number) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const notify = useCallback((toast: ToastInput) => {
    // Máximo tres visibles: las más antiguas salen primero.
    setToasts((previous) => [...previous.slice(-2), { ...toast, id: nextId++ }])
  }, [])

  const api = useMemo<ToastApi>(() => ({
    notify,
    success: (title, options) => notify({ ...options, type: 'success', title }),
    error: (title, options) => notify({ ...options, type: 'error', title }),
    warning: (title, options) => notify({ ...options, type: 'warning', title }),
  }), [notify])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="print:hidden fixed top-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 w-full max-w-md px-4 pointer-events-none">
        {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  const onDismiss = () => dismiss(toast.id)
  const style = styles[toast.type]
  const duration = toast.duration ?? (toast.type === 'error' ? 8000 : 5000)

  useEffect(() => {
    if (!duration) return
    const timer = setTimeout(() => dismiss(toast.id), duration)
    return () => clearTimeout(timer)
  }, [duration, dismiss, toast.id])

  return (
    <div role={toast.type === 'error' ? 'alert' : 'status'} className={`pointer-events-auto flex items-start gap-3 rounded-lg border shadow-lg px-4 py-3 ${style.box}`}>
      <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-full text-white text-xs font-bold flex items-center justify-center ${style.icon}`}>{style.symbol}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-navy-700">{toast.title}</p>
        {toast.description && <p className="text-sm text-navy-500 mt-0.5">{toast.description}</p>}
        {toast.action && <Link to={toast.action.to} onClick={onDismiss} className="inline-block mt-1 text-sm font-medium text-link-600 hover:underline">{toast.action.label}</Link>}
      </div>
      <button onClick={onDismiss} aria-label="Cerrar notificación" className="text-navy-500 hover:text-navy-700 text-lg leading-none">×</button>
    </div>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast debe usarse dentro de ToastProvider')
  return context
}
