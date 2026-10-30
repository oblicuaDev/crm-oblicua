import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { loadTableColumns, loadViewFilters, saveTableColumns, saveViewFilters } from '../lib/viewFiltersRepository'

const NO_FIELDS: string[] = []

/**
 * Lista de campos configurada por el usuario y guardada en la base: lo acompaña
 * en cualquier navegador. Los cambios son optimistas.
 */
function useSavedFields(
  key: string,
  errorTitle: string,
  load: (key: string) => Promise<string[]>,
  persist: (organizationId: string, userId: string, key: string, fieldIds: string[]) => Promise<void>,
) {
  const { organization } = useAuth()
  const { currentUser } = useCrm()
  const toast = useToast()
  const [state, setState] = useState<{ key: string; fieldIds: string[] }>({ key: '', fieldIds: [] })

  useEffect(() => {
    let cancelled = false
    load(key)
      .then((fieldIds) => { if (!cancelled) setState({ key, fieldIds }) })
      .catch(() => { if (!cancelled) setState({ key, fieldIds: [] }) })
    return () => { cancelled = true }
  }, [key, load])

  // Mientras llega la configuración elegida no se muestra la anterior.
  const fieldIds = state.key === key ? state.fieldIds : NO_FIELDS

  const save = useCallback(async (next: string[]) => {
    if (!organization) return
    const previous = fieldIds
    setState({ key, fieldIds: next })
    try {
      await persist(organization.id, currentUser.id, key, next)
    } catch {
      setState({ key, fieldIds: previous })
      toast.error(errorTitle, { description: 'Revisa la conexión e inténtalo de nuevo.' })
    }
  }, [organization, currentUser.id, key, fieldIds, toast, errorTitle, persist])

  return { fieldIds, save }
}

/** Campos que el usuario agregó como filtros a una vista (pestaña). */
export function useViewFilters(viewKey: string) {
  return useSavedFields(viewKey, 'No se pudo guardar el filtro', loadViewFilters, saveViewFilters)
}

/** Columnas que el usuario agregó a la tabla de un tipo de registro. */
export function useTableColumns(objectType: string) {
  return useSavedFields(objectType, 'No se pudo guardar la columna', loadTableColumns, saveTableColumns)
}
