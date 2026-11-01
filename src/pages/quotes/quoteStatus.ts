import type { QuoteStatus } from '../../types'

/** Tono de la etiqueta de cada estado de cotización. */
export const statusTone: Record<QuoteStatus, 'neutral' | 'info' | 'success' | 'danger' | 'warning'> =
  {
    Borrador: 'neutral',
    Enviada: 'info',
    Aceptada: 'success',
    Rechazada: 'danger',
    Vencida: 'warning',
  }
