import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { compactCop, truncate } from './chartTheme'
import { cssColor, useTheme } from '../../lib/theme'

export type BarDatum = {
  key: string
  /** Nombre completo (el eje lo recorta; la información emergente lo muestra entero). */
  label: string
  value: number
  color: string
  /** Líneas adicionales de la información emergente (p. ej. «3 negocios»). */
  details: string[]
}

const ROW_HEIGHT = 34

/**
 * Barras horizontales de una serie: valor en la punta, barra de hasta 18 px con
 * el extremo redondeado y la base recta, sin cuadrícula (cada barra lleva su
 * valor) e información emergente al pasar el cursor o enfocar.
 */
export function HorizontalBarChart({ data, formatValue, formatLabel = (value) => compactCop.format(value), ariaLabel }: {
  data: BarDatum[]
  /** Valor en la información emergente. */
  formatValue: (value: number) => string
  /** Valor en la punta de la barra (por defecto, pesos compactos). */
  formatLabel?: (value: number) => string
  ariaLabel: string
}) {
  // Las gráficas no leen CSS: los colores del tema se resuelven al dibujar.
  useTheme()
  const axisText = cssColor('navy-500')
  return <div role="img" aria-label={ariaLabel} style={{ height: data.length * ROW_HEIGHT + 8 }}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 0 }} barCategoryGap={8}>
        <XAxis type="number" hide domain={[0, 'dataMax']} />
        <YAxis type="category" dataKey="label" width={170} tickLine={false} axisLine={false}
          tick={{ fill: axisText, fontSize: 12 }} tickFormatter={(label: string) => truncate(label)} />
        <Tooltip cursor={{ fill: cssColor('canvas') }} isAnimationActive={false}
          content={({ active, payload }) => {
            const datum = active ? (payload?.[0]?.payload as BarDatum | undefined) : undefined
            if (!datum) return null
            return <div className="rounded-md bg-navy-900 px-3 py-2 text-xs text-white shadow-lg max-w-64">
              <p className="font-semibold">{datum.label}</p>
              <p className="mt-0.5">{formatValue(datum.value)}</p>
              {datum.details.map((line) => <p key={line} className="text-white/75">{line}</p>)}
            </div>
          }} />
        <Bar dataKey="value" barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {data.map((datum) => <Cell key={datum.key} fill={datum.color} />)}
          <LabelList dataKey="value" position="right" fill={axisText} fontSize={12}
            formatter={(value) => formatLabel(Number(value))} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>
}
