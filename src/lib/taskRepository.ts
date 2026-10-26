import { supabase } from './supabase'
import type { AssociableType } from './associationRepository'
import type { Task, TaskAssignee, TaskStatus, TaskType } from '../types'

type TaskTypeRow = { id: string; name: string; system_key: TaskType['systemKey'] | null; position: number }
type LinkRow = { deleted_at: string | null }
type TaskRow = {
  id: string; title: string; description: string | null; task_type_id: string; status: TaskStatus
  progress: number | string; due_at: string | null; completed_at: string | null; created_by: string; created_at: string
  task_assignees: (LinkRow & { user_id: string; is_completed: boolean; completed_at: string | null })[]
  task_contacts: (LinkRow & { contact_id: string })[]
  task_companies: (LinkRow & { company_id: string })[]
  task_deals: (LinkRow & { deal_id: string })[]
}

// Los responsables y las asociaciones vienen con la tarea; los archivados se descartan al leer.
const TASK_COLUMNS = 'id,title,description,task_type_id,status,progress,due_at,completed_at,created_by,created_at,'
  + 'task_assignees(user_id,is_completed,completed_at,deleted_at),task_contacts(contact_id,deleted_at),'
  + 'task_companies(company_id,deleted_at),task_deals(deal_id,deleted_at)'

const active = <T extends LinkRow>(rows: T[] | null | undefined) => (rows ?? []).filter((row) => !row.deleted_at)

function taskFromRow(row: TaskRow): Task {
  return {
    id: row.id, title: row.title, description: row.description ?? undefined, typeId: row.task_type_id,
    status: row.status, progress: Number(row.progress), dueAt: row.due_at ?? undefined,
    completedAt: row.completed_at ?? undefined, createdBy: row.created_by, createdAt: row.created_at,
    assignees: active(row.task_assignees).map((a) => ({ userId: a.user_id, isCompleted: a.is_completed, completedAt: a.completed_at ?? undefined })),
    contactIds: active(row.task_contacts).map((l) => l.contact_id),
    companyIds: active(row.task_companies).map((l) => l.company_id),
    dealIds: active(row.task_deals).map((l) => l.deal_id),
  }
}

/**
 * Progreso y estado que calculará la base, para mostrarlos al instante.
 * Réplica de oblicua_private.sync_task_progress (migración 20261103090000_task_module.sql):
 * con responsables, el 100 % se reparte entre ellos y la tarea termina cuando todos completan;
 * sin responsables, el estado es manual y el progreso es 0 o 100.
 */
export function deriveTaskProgress(assignees: TaskAssignee[], status: TaskStatus): { progress: number; status: TaskStatus } {
  if (!assignees.length) return { progress: status === 'done' ? 100 : 0, status }
  const completed = assignees.filter((a) => a.isCompleted).length
  return {
    progress: Math.round((completed * 10000) / assignees.length) / 100,
    status: completed === assignees.length ? 'done' : 'todo',
  }
}

/** Mensaje legible para los errores de la base en tareas. */
export function taskErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (message.includes('Solo el responsable')) return 'Solo cada responsable puede marcar su parte.'
  if (message.includes('todos sus responsables')) return 'Con responsables asignados, la tarea se termina cuando todos completan su parte.'
  if (message.includes('tipo de tarea no está activo')) return 'El tipo de tarea ya no está disponible. Elige otro.'
  if (message.includes('responsable debe ser')) return 'Uno de los responsables ya no es un usuario activo de la cuenta.'
  if (message.includes('archivad')) return 'La tarea o el registro ya no está disponible.'
  if (error?.code === '42501') return 'No tienes permiso para hacer este cambio.'
  return 'No se pudo guardar la tarea. Revisa los datos y la conexión.'
}

/** Tipos de tarea de la cuenta (configuración, no registros): los base y los personalizados. */
export async function loadTaskTypes(organizationId: string) {
  const { data, error } = await supabase.from('task_types').select('id,name,system_key,position')
    .eq('organization_id', organizationId).is('deleted_at', null).order('position').order('created_at')
  if (error) throw error
  return (data as TaskTypeRow[]).map((row): TaskType => ({
    id: row.id, name: row.name, systemKey: row.system_key ?? undefined, position: row.position,
  }))
}

export type TaskDue = 'overdue' | 'today' | 'upcoming' | 'none'

/** Búsqueda, filtros y orden de la lista de tareas; se resuelven en la base. */
export type TaskQuery = {
  search?: string
  status?: TaskStatus
  typeId?: string
  assigneeId?: string
  due?: TaskDue
  /** Tareas asociadas a un registro. */
  record?: { type: 'contact' | 'company' | 'deal'; id: string }
  sort?: 'dueAt' | 'title' | 'progress' | 'createdAt'
  desc?: boolean
}

const SORT_COLUMNS = { dueAt: 'due_at', title: 'title', progress: 'progress', createdAt: 'created_at' } as const
const LINK_TABLES = {
  contact: { table: 'task_contacts', column: 'contact_id' },
  company: { table: 'task_companies', column: 'company_id' },
  deal: { table: 'task_deals', column: 'deal_id' },
} as const

/** Límites del día de hoy en la hora local del usuario. */
function todayRange() {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { start: start.toISOString(), end: end.toISOString() }
}

/** Ids de una página y el total de tareas que cumplen la consulta. */
export async function listTaskIds(query: TaskQuery, offset: number, limit: number) {
  // Los filtros por responsable o registro exigen la fila puente activa (!inner).
  const embeds: string[] = []
  if (query.assigneeId) embeds.push('task_assignees!inner(user_id)')
  if (query.record) embeds.push(`${LINK_TABLES[query.record.type].table}!inner(${LINK_TABLES[query.record.type].column})`)
  let request = supabase.from('tasks').select(['id', ...embeds].join(','), { count: 'exact' }).is('deleted_at', null)
  if (query.assigneeId) request = request.eq('task_assignees.user_id', query.assigneeId).is('task_assignees.deleted_at', null)
  if (query.record) {
    const { table, column } = LINK_TABLES[query.record.type]
    request = request.eq(`${table}.${column}`, query.record.id).is(`${table}.deleted_at`, null)
  }
  const search = query.search?.trim()
  if (search) request = request.ilike('title', `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
  if (query.status) request = request.eq('status', query.status)
  if (query.typeId) request = request.eq('task_type_id', query.typeId)
  const { start, end } = todayRange()
  if (query.due === 'overdue') request = request.eq('status', 'todo').lt('due_at', new Date().toISOString())
  else if (query.due === 'today') request = request.gte('due_at', start).lt('due_at', end)
  else if (query.due === 'upcoming') request = request.gte('due_at', end)
  else if (query.due === 'none') request = request.is('due_at', null)
  // Sin fecha de vencimiento, al final en cualquier sentido.
  const { data, error, count } = await request
    .order(SORT_COLUMNS[query.sort ?? 'dueAt'], { ascending: !(query.desc ?? false), nullsFirst: false }).order('id')
    .range(offset, offset + limit - 1)
  if (error) throw error
  return { ids: (data as unknown as { id: string }[]).map((row) => row.id), total: count ?? 0 }
}

/** Tareas por id con sus responsables y asociaciones (las archivadas no vuelven). */
export async function loadTasksByIds(ids: string[]) {
  const tasks: Task[] = []
  // Lotes para no exceder el largo de la URL.
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await supabase.from('tasks').select(TASK_COLUMNS).in('id', ids.slice(start, start + 100)).is('deleted_at', null)
    if (error) throw error
    tasks.push(...(data as unknown as TaskRow[]).map(taskFromRow))
  }
  return tasks
}

export type TaskInput = {
  title: string
  description?: string
  typeId: string
  /** ISO; vacío = sin fecha de vencimiento. */
  dueAt?: string
}

export async function createTask(organizationId: string, userId: string, input: TaskInput) {
  const { data, error } = await supabase.from('tasks').insert({
    organization_id: organizationId, created_by: userId, title: input.title.trim(),
    description: input.description?.trim() || null, task_type_id: input.typeId, due_at: input.dueAt || null,
  }).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

/** Tarea nueva con sus responsables y los registros a los que queda asociada. */
export type NewTask = TaskInput & { assigneeIds: string[]; links: { type: AssociableType; id: string }[] }

/** La tarea se creó, pero no se guardaron todos sus responsables o asociaciones. */
export class TaskSetupError extends Error {
  readonly taskId: string
  constructor(taskId: string, cause: unknown) {
    super('La tarea se creó parcialmente', { cause })
    this.taskId = taskId
  }
}

export type TaskPatch = Partial<TaskInput & { status: TaskStatus }>

export async function updateTask(taskId: string, patch: TaskPatch) {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title.trim()
  if (patch.description !== undefined) row.description = patch.description.trim() || null
  if (patch.typeId !== undefined) row.task_type_id = patch.typeId
  if (patch.dueAt !== undefined) row.due_at = patch.dueAt || null
  if (patch.status !== undefined) row.status = patch.status
  const { data, error } = await supabase.from('tasks').update(row).eq('id', taskId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo actualizar la tarea')
}

export async function archiveTask(taskId: string, userId: string) {
  const { error, count } = await supabase.from('tasks')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', taskId).is('deleted_at', null)
  if (error) throw error
  if (!count) throw new Error('No se pudo eliminar la tarea')
}

export async function addAssignees(organizationId: string, userId: string, taskId: string, userIds: string[]) {
  if (!userIds.length) return
  const { error } = await supabase.from('task_assignees').insert(userIds.map((assignee) => ({
    organization_id: organizationId, created_by: userId, task_id: taskId, user_id: assignee,
  })))
  if (error) throw error
}

/** Quitar responsables es borrado lógico; la base recalcula el progreso. */
export async function archiveAssignees(userId: string, taskId: string, userIds: string[]) {
  if (!userIds.length) return
  const { error } = await supabase.from('task_assignees')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('task_id', taskId).in('user_id', userIds).is('deleted_at', null)
  if (error) throw error
}

/** Marca o desmarca la parte del usuario en sesión (la base solo se lo permite a él). */
export async function setOwnPart(taskId: string, userId: string, done: boolean) {
  const { error, count } = await supabase.from('task_assignees').update({ is_completed: done }, { count: 'exact' })
    .eq('task_id', taskId).eq('user_id', userId).is('deleted_at', null)
  if (error) throw error
  if (!count) throw new Error('No eres responsable de esta tarea')
}
