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

/*
 * Color de marca de la cuenta (Configuración → Marca). Reemplaza el principal de
 * brands/<id>/brand.json en botones, enlaces, pestañas y la sección activa del
 * menú, en los dos temas. Se recuerda en el dispositivo para no mostrar el color
 * de fábrica mientras carga la cuenta.
 */
const BRAND_COLOR_KEY = 'crm-brand-color'
const BRAND_STYLE_ID = 'organization-brand-color'
const HEX = /^#[0-9a-f]{6}$/i

function rgb(hex: string) {
  const value = parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}

/** Mezcla `color` con `base` (0 = solo color, 1 = solo base). */
function mix(color: string, base: string, amount: number) {
  const from = rgb(color)
  const to = rgb(base)
  return `#${from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount).toString(16).padStart(2, '0')).join('')}`
}

/** Texto legible sobre el color: oscuro sobre colores claros, blanco sobre el resto. */
function textOn(color: string) {
  const [r, g, b] = rgb(color).map((channel) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111114' : '#ffffff'
}

function brandColorCss(color: string) {
  const text = textOn(color)
  const light = {
    primary: color, 'primary-hover': mix(color, '#000000', 0.15), 'primary-text': text,
    'brand-500': color, 'brand-600': mix(color, '#000000', 0.15), 'brand-50': mix(color, '#ffffff', 0.9),
    'link-500': color, 'link-600': mix(color, '#000000', 0.15), 'link-50': mix(color, '#ffffff', 0.9),
    'accent-500': color, 'accent-50': mix(color, '#ffffff', 0.9),
    'sidebar-active': color, 'sidebar-active-text': text,
  }
  // En oscuro los enlaces se aclaran y los fondos suaves se oscurecen (como en src/index.css).
  const dark = {
    'link-500': mix(color, '#ffffff', 0.45), 'link-600': mix(color, '#ffffff', 0.65),
    'brand-50': mix(color, '#1b1c20', 0.8), 'link-50': mix(color, '#1b1c20', 0.8), 'accent-50': mix(color, '#1b1c20', 0.8),
  }
  const declarations = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => `--color-${key}:${value}`).join(';')
  // «html:root» gana a :root y a :root[data-theme] de la hoja principal sin depender del orden.
  return `html:root{${declarations(light)}}html:root[data-theme='dark']{${declarations(dark)}}`
}

/** Aplica el color de marca de la cuenta; `null` vuelve a los colores de brand.json. */
export function applyBrandColor(color: string | null) {
  const valid = color && HEX.test(color) ? color : null
  let style = document.getElementById(BRAND_STYLE_ID)
  if (valid) {
    if (!style) {
      style = document.createElement('style')
      style.id = BRAND_STYLE_ID
      document.head.appendChild(style)
    }
    style.textContent = brandColorCss(valid)
  } else {
    style?.remove()
  }
  try {
    if (valid) localStorage.setItem(BRAND_COLOR_KEY, valid)
    else localStorage.removeItem(BRAND_COLOR_KEY)
  } catch { /* sin almacenamiento: se aplica al cargar la cuenta */ }
  listeners.forEach((listener) => listener())
}

// El último color de la cuenta, antes de que React cargue la sesión.
try { applyBrandColor(localStorage.getItem(BRAND_COLOR_KEY)) } catch { /* sin almacenamiento */ }
