import { Card } from '../ui'

/** Métrica clave del panel: etiqueta, valor y un dato de apoyo. Atenuada mientras recarga. */
export function KpiTile({ label, value, detail, loading, error }: {
  label: string
  value: string
  detail: string
  loading: boolean
  error?: string
}) {
  return <Card className="p-4">
    <p className="text-sm font-medium text-navy-500">{label}</p>
    {error
      ? <p role="alert" className="mt-2 text-sm text-danger-500">{error}</p>
      : <div aria-busy={loading} className={loading ? 'opacity-50 transition-opacity' : undefined}>
        <p className="mt-1 text-2xl font-semibold text-navy-700">{value}</p>
        <p className="mt-0.5 text-xs text-navy-500">{detail}</p>
      </div>}
  </Card>
}
