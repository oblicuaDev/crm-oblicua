import type { QuoteStatus } from '../../types'

/** Tono de la etiqueta de cada estado de cotización. */
export const statusTone: Record<QuoteStatus, 'neutral' | 'info' | 'success' | 'danger' | 'warning'> = {
  draft: 'neutral',
  sent: 'info',
  accepted: 'success',
  rejected: 'danger',
  expired: 'warning',
}
