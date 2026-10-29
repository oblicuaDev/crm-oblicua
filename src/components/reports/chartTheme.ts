import type { StageOutcome } from '../../types'

// Colores de las gráficas de informes, validados con el verificador de paletas
// (daltonismo, todos los pares) sobre la superficie blanca de las tarjetas. El
// verde y el rojo de estado de la marca no se distinguen con deuteranopía, por
// eso los resultados usan azul, aqua y naranja; el aqua no llega a 3:1 de
// contraste, así que toda gráfica lleva etiquetas visibles y vista de tabla.
export const OUTCOME_COLORS: Record<StageOutcome, string> = {
  won: '#2a78d6',
  open: '#1baf7a',
  lost: '#eb6834',
}
export const OUTCOME_LABELS: Record<StageOutcome, string> = { won: 'Ganados', open: 'En proceso', lost: 'Perdidos' }

/** Serie única (ventas por producto): índigo de la marca. */
export const SERIES_COLOR = '#4824e4'

/** Cuadrícula y ejes: líneas finas un paso sobre la superficie. */
export const GRID_COLOR = '#eef0f3'
export const AXIS_TEXT = '#585858'

/** Valores de eje compactos: 1,2 M · 850 mil. */
export const compactCop = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 })

export const percent = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 1 })

/** Texto largo de una etiqueta de eje, recortado con «…» (el nombre completo va en la información emergente). */
export const truncate = (text: string, max = 24) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
