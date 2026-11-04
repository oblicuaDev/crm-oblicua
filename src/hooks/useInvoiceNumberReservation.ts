import { useCallback, useEffect, useRef, useState } from 'react'
import { releaseInvoiceNumber, reserveInvoiceNumber } from '../lib/invoiceRepository'

/** La reserva dura 10 minutos en la base; se renueva bastante antes. */
const RENEW_MS = 2 * 60 * 1000

/**
 * Número de factura apartado para quien crea la factura, como una silla de cine:
 * se pide al abrir el formulario, se renueva mientras siga abierto y se suelta al
 * salir sin guardar (si el navegador se cierra, vence sola en la base).
 *
 * `onNumber(next, previous)` avisa cada vez que cambia el número apartado: al
 * principio (previous = null) y si la reserva se perdió (p. ej. el equipo estuvo
 * suspendido más de 10 minutos y otra persona tomó el número).
 */
export function useInvoiceNumberReservation(enabled: boolean, onNumber: (next: string, previous: string | null) => void) {
  const [reserved, setReserved] = useState<string | null>(null)
  const reservedRef = useRef<string | null>(null)
  const finished = useRef(false)
  const onNumberRef = useRef(onNumber)
  onNumberRef.current = onNumber

  const apply = useCallback((next: string | null) => {
    const previous = reservedRef.current
    reservedRef.current = next
    setReserved(next)
    if (next && next !== previous) onNumberRef.current(next, previous)
  }, [])

  const renew = useCallback(async () => {
    if (finished.current) return
    const result = await reserveInvoiceNumber(reservedRef.current ?? undefined).catch(() => undefined)
    if (result === undefined || finished.current) return
    apply(result?.number ?? null)
  }, [apply])

  useEffect(() => {
    if (!enabled) return
    finished.current = false
    void renew()
    const timer = window.setInterval(() => { void renew() }, RENEW_MS)
    // Al volver a la pestaña (o despertar el equipo) se confirma la reserva enseguida.
    const onVisible = () => { if (document.visibilityState === 'visible') void renew() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      const number = reservedRef.current
      if (!finished.current && number) void releaseInvoiceNumber(number).catch(() => undefined)
      finished.current = true
    }
  }, [enabled, renew])

  /** El número apartado ya lo tomó otra factura: suelta este y aparta el siguiente libre. */
  const takeNew = useCallback(async () => {
    const old = reservedRef.current
    reservedRef.current = null
    if (old) await releaseInvoiceNumber(old).catch(() => undefined)
    const result = await reserveInvoiceNumber()
    reservedRef.current = result?.number ?? null
    setReserved(reservedRef.current)
    return reservedRef.current
  }, [])

  /** La factura se guardó: el número usado ya no está reservado; si fue otro, se suelta el apartado. */
  const finish = useCallback((savedNumber: string) => {
    finished.current = true
    const number = reservedRef.current
    if (number && number.trim().toLowerCase() !== savedNumber.trim().toLowerCase()) void releaseInvoiceNumber(number).catch(() => undefined)
  }, [])

  return { reserved, takeNew, finish }
}
