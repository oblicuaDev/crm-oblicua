import type { Plugin } from 'vite'

export type Brand = {
  id: string
  dir: string
  name: string
  shortName: string
  company: string
  description: string
  shareDescription: string
  lang: string
  locale: string
  fonts?: { sans?: string; serif?: string; stylesheet?: string }
  colors: Record<string, string>
  darkColors?: Record<string, string>
  appIcon?: { background?: string }
}

export type RuntimeBrand = { id: string; name: string; company: string }

export const DEFAULT_BRAND: string
export const BRAND_FILES: Record<string, string>
export const BRAND_LOGOS: string[]
export function loadBrand(root: string, id?: string): Brand
export function runtimeBrand(brand: Brand): RuntimeBrand
export function brandCss(brand: Brand): string
export function brandManifest(brand: Brand): Record<string, unknown>
export function brandPlugin(brand: Brand, options?: { siteUrl?: string }): Plugin
