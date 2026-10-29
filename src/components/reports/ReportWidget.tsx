import { useState, type ReactNode } from 'react'
import { Card } from '../ui'

export type WidgetView = 'chart' | 'table'

/**
 * Tarjeta de un widget del panel de informes: título, base del dato, estados
 * (cargando, error, vacío) y, si tiene gráfica, el cambio a vista de tabla.
 * Mientras recarga conserva lo anterior atenuado (sin saltos de diseño).
 */
export function ReportWidget({ title, subtitle, loading, error, empty, emptyText, chart, table, actions, className = '' }: {
  title: string
  subtitle: string
  loading: boolean
  error: string
  empty: boolean
  emptyText: string
  /** Sin gráfica, el widget es solo la tabla. */
  chart?: ReactNode
  table: ReactNode
  /** Acciones del encabezado (p. ej. «Exportar»). */
  actions?: ReactNode
  className?: string
}) {
  const [view, setView] = useState<WidgetView>('chart')
  const shown = chart && view === 'chart' ? chart : table
  const firstLoad = loading && empty

  return <Card className={`p-4 flex flex-col min-w-0 ${className}`}>
    <div className="flex items-start gap-3 mb-3">
      <div className="min-w-0">
        <h2 className="font-semibold text-navy-700">{title}</h2>
        <p className="text-xs text-navy-500 mt-0.5">{subtitle}</p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
      {actions}
      {chart && !empty && <div role="group" aria-label={`Vista de ${title}`} className="flex rounded-full border border-border-light p-0.5 text-xs">
        {(['chart', 'table'] as WidgetView[]).map((option) => <button key={option} type="button" aria-pressed={view === option}
          onClick={() => setView(option)}
          className={`rounded-full px-2.5 py-1 font-medium transition-colors ${view === option ? 'bg-canvas text-navy-700' : 'text-navy-500 hover:text-navy-700'}`}>
          {option === 'chart' ? 'Gráfica' : 'Tabla'}
        </button>)}
      </div>}
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
    {!error && firstLoad && <p className="text-sm text-navy-500 py-6 text-center">Cargando…</p>}
    {!error && !loading && empty && <p className="text-sm text-navy-500 py-6 text-center">{emptyText}</p>}
    {!error && !empty && <div aria-busy={loading} className={`flex-1 min-w-0 ${loading ? 'opacity-50 transition-opacity' : ''}`}>{shown}</div>}
  </Card>
}
