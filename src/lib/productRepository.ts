import { supabase } from './supabase'
import type { Product } from '../types'

type ProductRow = {
  id: string; name: string; code: string | null; description: string | null
  unit: string; unit_price: number | string; tax_rate: number | string; is_active: boolean
}

const PRODUCT_COLUMNS = 'id,name,code,description,unit,unit_price,tax_rate,is_active'

function productFromRow(row: ProductRow): Product {
  return {
    id: row.id, name: row.name, code: row.code ?? undefined, description: row.description ?? undefined,
    unit: row.unit, unitPrice: Number(row.unit_price), taxRate: Number(row.tax_rate), active: row.is_active,
  }
}

/** Mensaje legible para los errores de la base en el catálogo. */
export function productErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (error?.code === '23505' && message.includes('code')) return 'Ya existe un producto con ese código.'
  if (error?.code === '23505') return 'Ya existe un producto con ese nombre.'
  if (error?.code === '23514') return 'Revisa los datos: el precio no puede ser negativo y el IVA va de 0 a 100 %.'
  if (error?.code === '42501') return 'Solo los administradores de la cuenta pueden administrar el catálogo.'
  return 'No se pudo guardar el producto. Revisa los datos y la conexión.'
}

/** Catálogo de la cuenta (configuración): activos e inactivos, por nombre. */
export async function loadProducts(organizationId: string) {
  const { data, error } = await supabase.from('products').select(PRODUCT_COLUMNS)
    .eq('organization_id', organizationId).is('deleted_at', null).order('name')
  if (error) throw error
  return (data as ProductRow[]).map(productFromRow)
}

export type ProductInput = Omit<Product, 'id'>

function productRow(input: Partial<ProductInput>) {
  const row: Record<string, unknown> = {}
  if (input.name !== undefined) row.name = input.name.trim()
  if (input.code !== undefined) row.code = input.code.trim() || null
  if (input.description !== undefined) row.description = input.description.trim() || null
  if (input.unit !== undefined) row.unit = input.unit.trim() || 'unidad'
  if (input.unitPrice !== undefined) row.unit_price = input.unitPrice
  if (input.taxRate !== undefined) row.tax_rate = input.taxRate
  if (input.active !== undefined) row.is_active = input.active
  return row
}

export async function createProduct(organizationId: string, userId: string, input: ProductInput) {
  const { data, error } = await supabase.from('products')
    .insert({ organization_id: organizationId, created_by: userId, ...productRow(input) })
    .select(PRODUCT_COLUMNS).single()
  if (error) throw error
  return productFromRow(data as ProductRow)
}

export async function updateProduct(id: string, patch: Partial<ProductInput>) {
  const { data, error } = await supabase.from('products').update(productRow(patch)).eq('id', id).select(PRODUCT_COLUMNS).single()
  if (error || !data) throw error ?? new Error('No se pudo actualizar el producto')
  return productFromRow(data as ProductRow)
}

/** Eliminar es borrado lógico: las facturas que lo usan conservan su línea. */
export async function archiveProduct(id: string, userId: string) {
  const { error, count } = await supabase.from('products')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', id).is('deleted_at', null)
  if (error) throw error
  if (!count) throw Object.assign(new Error('No se pudo eliminar el producto'), { code: '42501' })
}
