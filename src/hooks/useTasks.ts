import { useEffect, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { listTaskIds, type TaskQuery } from '../lib/taskRepository'
import type { Task } from '../types'

/**
 * Una página de la lista de tareas resuelta en la base: búsqueda, filtros,
 * orden y total. Trae las tareas de la página a la caché y se recarga cuando
 * se crean, editan o eliminan tareas.
 */
export function useTaskList(query: TaskQuery, offset: number, limit: number, enabled = true) {
  const { fetchTasks, taskListVersion } = useCrm()
  const signature = JSON.stringify(query)
  // Consulta completa (filtros, página y versión): carga mientras no coincida con la última terminada.
  const key = JSON.stringify([signature, offset, limit, taskListVersion])
  const [state, setState] = useState<{ ids: string[]; total: number; error: string; signature: string; key: string }>({
    ids: [], total: 0, error: '', signature: '', key: '',
  })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void (async () => {
      try {
        const page = await listTaskIds(JSON.parse(signature) as TaskQuery, offset, limit)
        await fetchTasks(page.ids)
        if (!cancelled) setState({ ...page, error: '', signature, key })
      } catch {
        if (!cancelled) setState((prev) => ({ ...prev, error: 'No se pudieron cargar las tareas. Revisa la conexión.', key }))
      }
    })()
    return () => { cancelled = true }
  }, [signature, offset, limit, key, enabled, fetchTasks])
  return { ...state, loading: enabled && state.key !== key }
}

/** Tareas por id desde la caché; pide a la base las que falten. */
export function useTasksById(ids: string[]) {
  const { taskOf, requestTasks, isTaskMissing } = useCrm()
  const key = ids.join(',')
  useEffect(() => { if (key) requestTasks(key.split(',')) }, [key, requestTasks])
  const tasks = ids.map((id) => taskOf(id)).filter((task): task is Task => Boolean(task))
  const loading = ids.some((id) => !taskOf(id) && !isTaskMissing(id))
  return { tasks, loading }
}

/** Una tarea (ficha): de la caché o consultada por id. */
export function useTask(id: string | undefined) {
  const { tasks, loading } = useTasksById(id ? [id] : [])
  return { task: tasks[0], loading }
}
