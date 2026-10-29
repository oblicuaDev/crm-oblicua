import { useSyncExternalStore } from 'react'

/**
 * Tema claro u oscuro, por dispositivo. Sin elección guardada se sigue el del
 * sistema operativo. index.html aplica el guardado antes de cargar React para
 * no mostrar un destello claro; aquí se mantiene sincronizado.
 */
export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'crm-theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

let choice: Theme | null = (() => {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
})()

function apply() {
  const theme = choice ?? (media.matches ? 'dark' : 'light')
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  // La barra del navegador y del sistema (celular) toma el color de la barra superior.
  const header = cssColor('header')
  if (header) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', header)
  listeners.forEach((listener) => listener())
}

media.addEventListener('change', () => { if (!choice) apply() })
apply()

export function setTheme(theme: Theme) {
  choice = theme
  try { localStorage.setItem(STORAGE_KEY, theme) } catch { /* sin almacenamiento: dura hasta recargar */ }
  apply()
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'),
  )
}

/** Valor actual de una variable de color (para gráficas, que no leen CSS). */
export function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim()
}
