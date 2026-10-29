import { useSyncExternalStore } from 'react'

/** Evento de Chrome/Edge/Android para ofrecer la instalación (no existe en Safari). */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

/**
 * Registra el service worker (solo en producción: en desarrollo Vite sirve
 * los módulos sin hash) y guarda el aviso de instalación para mostrarlo
 * cuando el usuario lo pida desde el menú.
 */
export function setupPwa() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined) })
  }
}

/** Abre el diálogo de instalación del navegador; null si no está disponible. */
export function useInstallPrompt(): (() => Promise<void>) | null {
  const available = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    () => deferred !== null,
  )
  if (!available) return null
  return async () => {
    const event = deferred
    if (!event) return
    await event.prompt()
    await event.userChoice
    deferred = null
    notify()
  }
}
