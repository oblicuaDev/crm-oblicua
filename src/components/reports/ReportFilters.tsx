import { Input, Select } from '../ui'
import { currentMonth } from '../../lib/dateRange'
import type { ReportFilterValue } from '../../hooks/useSalesReports'

/**
 * Barra de filtros del panel de informes: rango de días (Desde / Hasta, ambos
 * inclusive) y asesor. Controla todos los widgets a la vez. `owners` son las
 * opciones del asesor («Todos» va primero).
 */
export function ReportFilters({ value, onChange, owners }: {
  value: ReportFilterValue
  onChange: (value: ReportFilterValue) => void
  owners: { id: string; name: string }[]
}) {
  const month = currentMonth()
  const isCurrentMonth = value.from === month.from && value.to === month.to
  return <div className="flex flex-wrap items-end gap-3">
    <label className="text-xs font-medium text-navy-500">Desde
      <Input type="date" required value={value.from} max={value.to || undefined}
        onChange={(e) => onChange({ ...value, from: e.target.value })} className="mt-1 block w-40" />
    </label>
    <label className="text-xs font-medium text-navy-500">Hasta
      <Input type="date" required value={value.to} min={value.from || undefined}
        onChange={(e) => onChange({ ...value, to: e.target.value })} className="mt-1 block w-40" />
    </label>
    {!isCurrentMonth && <button type="button" onClick={() => onChange({ ...value, ...month })}
      className="text-sm text-link-500 hover:text-link-600 pb-2">Este mes</button>}
    <label className="text-xs font-medium text-navy-500">Asesor
      <Select value={value.ownerId} onChange={(ownerId) => onChange({ ...value, ownerId })} className="mt-1 block min-w-48"
        options={[{ value: '', label: 'Todos' }, ...owners.map((owner) => ({ value: owner.id, label: owner.name }))]} />
    </label>
  </div>
}
