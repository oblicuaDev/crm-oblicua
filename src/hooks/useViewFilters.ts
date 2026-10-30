import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { loadViewFilters, saveViewFilters } from '../lib/viewFiltersRepository'

const NO_FIELDS: string[] = []

/**
 * Campos que el usuario agregó como filtros a una vista. Se guardan en la base:
 * lo acompañan en cualquier navegador. Los cambios son optimistas.
 */
export function useViewFilters(viewKey: string) {
  const { organization } = useAuth()
  const { currentUser } = useCrm()
  const toast = useToast()
  const [state, setState] = useState<{ viewKey: string; fieldIds: string[] }>({ viewKey: '', fieldIds: [] })

  useEffect(() => {
    let cancelled = false
    loadViewFilters(viewKey)
      .then((fieldIds) => { if (!cancelled) setState({ viewKey, fieldIds }) })
      .catch(() => { if (!cancelled) setState({ viewKey, fieldIds: [] }) })
    return () => { cancelled = true }
  }, [viewKey])

  // Mientras llega la vista elegida no se muestran los filtros de la anterior.
  const fieldIds = state.viewKey === viewKey ? state.fieldIds : NO_FIELDS

  const save = useCallback(async (next: string[]) => {
    if (!organization) return
    const previous = fieldIds
    setState({ viewKey, fieldIds: next })
    try {
      await saveViewFilters(organization.id, currentUser.id, viewKey, next)
    } catch {
      setState({ viewKey, fieldIds: previous })
      toast.error('No se pudo guardar el filtro', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    }
  }, [organization, currentUser.id, viewKey, fieldIds, toast])

  return { fieldIds, save }
}
