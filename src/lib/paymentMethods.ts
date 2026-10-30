import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from './supabase'

/** Método de pago de la cuenta (al crear la factura y al registrar el pago). */
export type PaymentMethod = { id: string; name: string; isActive: boolean; position: number }

type MethodRow = { id: string; name: string; is_active: boolean; position: number }

export async function loadPaymentMethods() {
  const { data, error } = await supabase.from('payment_methods').select('id,name,is_active,position').is('deleted_at', null)
    .order('position').order('name')
  if (error) throw error
  return (data as MethodRow[]).map((row): PaymentMethod => ({ id: row.id, name: row.name, isActive: row.is_active, position: row.position }))
}

/** Crea o actualiza un método (solo administradores). */
export async function savePaymentMethod(organizationId: string, method: Omit<PaymentMethod, 'id'> & { id: string | null }) {
  const row = { name: method.name.trim(), is_active: method.isActive, position: method.position }
  const { error } = method.id
    ? await supabase.from('payment_methods').update(row).eq('id', method.id)
    : await supabase.from('payment_methods').insert({ ...row, organization_id: organizationId })
  if (error) throw error
}

/** Elimina un método (borrado lógico): las facturas que lo usan lo conservan. */
export async function archivePaymentMethod(id: string, userId: string) {
  const { error } = await supabase.from('payment_methods').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

export function paymentMethodErrorMessage(cause: unknown) {
  const error = cause as { code?: string }
  if (error?.code === '23505') return 'Ya hay un método de pago con ese nombre.'
  if (error?.code === '42501') return 'Solo un administrador cambia los métodos de pago.'
  return 'Revisa los datos y la conexión.'
}

/** Métodos de pago de la cuenta (activos e inactivos, para mostrar los ya usados). */
export function usePaymentMethods(version = 0) {
  const { organization } = useAuth()
  const organizationId = organization?.id
  const key = `${organizationId}:${version}`
  const [state, setState] = useState<{ methods: PaymentMethod[]; key: string }>({ methods: [], key: '' })
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false
    loadPaymentMethods()
      .then((methods) => { if (!cancelled) setState({ methods, key }) })
      .catch(() => { if (!cancelled) setState({ methods: [], key }) })
    return () => { cancelled = true }
  }, [organizationId, key])
  return { methods: state.key === key ? state.methods : [], loading: Boolean(organizationId) && state.key !== key }
}

/** Opciones de un selector: los activos más el ya elegido aunque esté inactivo. */
export function paymentMethodOptions(methods: PaymentMethod[], selected?: string) {
  return methods.filter((method) => method.isActive || method.id === selected)
    .map((method) => ({ value: method.id, label: method.isActive ? method.name : `${method.name} (inactivo)` }))
}
