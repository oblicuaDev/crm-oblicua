import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { loadTableColumns, loadViewFilters, saveTableColumns, saveViewFilters, type TableColumns } from '../lib/viewFiltersRepository'

const NO_FIELDS: string[] = []
const NO_COLUMNS: TableColumns = { fieldIds: [], order: [] }

/**
 * Configuración de vista del usuario guardada en la base: lo acompaña en
 * cualquier navegador. Los cambios son optimistas.
 */
function useSavedConfig<T>(
  key: string,
  empty: T,
  errorTitle: string,
  load: (key: string) => Promise<T>,
  persist: (organizationId: string, userId: string, key: string, config: T) => Promise<void>,
) {
  const { organization } = useAuth()
  const { currentUser } = useCrm()
  const toast = useToast()
  const [state, setState] = useState<{ key: string; config: T }>({ key: '', config: empty })

  useEffect(() => {
    let cancelled = false
    load(key)
      .then((config) => { if (!cancelled) setState({ key, config }) })
      .catch(() => { if (!cancelled) setState({ key, config: empty }) })
    return () => { cancelled = true }
  }, [key, load, empty])

  // Mientras llega la configuración elegida no se muestra la anterior.
  const config = state.key === key ? state.config : empty

  const save = useCallback(async (next: T) => {
    if (!organization) return
    const previous = config
    setState({ key, config: next })
    try {
      await persist(organization.id, currentUser.id, key, next)
    } catch {
      setState({ key, config: previous })
      toast.error(errorTitle, { description: 'Revisa la conexión e inténtalo de nuevo.' })
    }
  }, [organization, currentUser.id, key, config, toast, errorTitle, persist])

  return { config, save }
}

/** Campos que el usuario agregó como filtros a una vista (pestaña). */
export function useViewFilters(viewKey: string) {
  const { config, save } = useSavedConfig(viewKey, NO_FIELDS, 'No se pudo guardar el filtro', loadViewFilters, saveViewFilters)
  return { fieldIds: config, save }
}

/** Columnas agregadas y orden de la tabla de un tipo de registro, por usuario. */
export function useTableColumns(objectType: string) {
  const { config, save } = useSavedConfig(objectType, NO_COLUMNS, 'No se pudo guardar la columna', loadTableColumns, saveTableColumns)
  return { ...config, save: (fieldIds: string[]) => save({ ...config, fieldIds }), saveOrder: (order: string[]) => save({ ...config, order }) }
}
