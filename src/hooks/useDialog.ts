import { useEffect, type KeyboardEvent, type RefObject } from 'react'

/**
 * Al abrir un diálogo el foco entra en él (salvo que un campo ya lo haya
 * tomado con autoFocus) y al cerrarlo vuelve a donde estaba.
 */
export function useDialogFocus(open: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const panel = ref.current
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [open, ref])
}

/** Escape cierra solo el diálogo de más arriba, no el panel que lo contiene. */
export function closeOnEscape(onClose: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onClose()
  }
}
