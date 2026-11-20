import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { rolePermissions as seedRolePermissions } from '../data/seed'
import { fetchRolePermissions } from '../lib/permissionsRepository'
import { fetchMyPermissions } from '../lib/userPermissionsRepository'
import { useAuth } from './useAuth'
import { archiveActivity, updateActivityBody, createCall, createMeeting, createNote, loadLastActivity, type ActivityTarget, type CallInput, type MeetingInput } from '../lib/activityRepository'
import {
  archivePipeline, archiveStage, createDeal, createPipeline, createStage, importDeals as importDealRows, loadPipelines,
  renamePipeline, updateDeal, updateStage, type DealImportRow, type DealInput,
} from '../lib/dealRepository'
import { archiveAttachment, uploadAttachment, type Attachment } from '../lib/attachments'
import { archiveLink, createLink, type AssociableType, type LinkableType } from '../lib/associationRepository'
import {
  TaskSetupError, addAssignees, archiveAssignees, archiveTask, createTask, deriveTaskProgress, loadTaskTypes, loadTasksByIds, setOwnPart, updateTask,
  type NewTask, type TaskPatch,
} from '../lib/taskRepository'
import { archiveFieldGroup, createFieldGroup, loadFieldGroups, renameFieldGroup as saveFieldGroupName, updateFieldGroupOf } from '../lib/fieldGroupRepository'
import { archiveProduct, createProduct, loadProducts, updateProduct, type ProductInput } from '../lib/productRepository'
import { setContactPhoto as saveContactPhoto } from '../lib/contactPhotos'
import { normalizeDomain } from '../lib/domain'
import { createCompany, importCompanies as importCompanyRows, updateCompanyDetails, updateCompanyOwner, type CompanyImportRow } from '../lib/companyRepository'
import { loadRecordsByIds, type RecordOf } from '../lib/recordQueries'
import { importTimeline as importTimelineRows } from '../lib/timelineImport'
import type { ImportRow } from '../lib/recordExcel'
import { archiveContact, archiveCustomField, createContact, createCustomField, loadCustomFields, loadOrganizationUsers, saveFieldValue, updateContactDetails, updateContactOwner, importContacts as importContactRows, type ContactImportRow } from '../lib/contactRepository'
import type {
  Activity,
  Company,
  Contact,
  CustomField,
  CustomFieldGroup,
  CustomValues,
  Deal,
  ObjectType,
  Pipeline,
  PipelineStage,
  StageOutcome,
  ObjectPermission,
  PermissionSet,
  Product,
  Role,
  Task,
  TaskType,
  User,
} from '../types'


type CrmState = {
  users: User[]
  /**
   * Registros ya consultados (caché). Nada se carga de una vez: las listas
   * piden su página y las fichas, previas y asociaciones piden sus ids.
   */
  recordOf: <T extends AssociableType>(type: T, id: string) => RecordOf<T> | undefined
  /** Trae (o vuelve a traer) estos registros con sus campos personalizados. */
  fetchRecords: (type: AssociableType, ids: string[]) => Promise<void>
  /** Pide los que aún no están en la caché; se agrupan en una sola consulta. */
  requestRecords: (type: AssociableType, ids: string[]) => void
  /** Id ya consultado que no existe o fue archivado. */
  isMissing: (type: AssociableType, id: string) => boolean
  /** Versión de las listas de un tipo: cambia al crear, importar o editar registros. */
  listVersion: (type: AssociableType) => number
  /** Versión de un registro: cambia cuando se le agregan o quitan notas, asociaciones o adjuntos. */
  revisionOf: (type: LinkableType, id: string) => number
  addAttachment: (type: AssociableType, id: string, file: File, customFieldId?: string) => Promise<Attachment>
  removeAttachment: (attachment: Attachment) => Promise<void>
  associate: (type: LinkableType, id: string, targetType: LinkableType, targetId: string) => Promise<void>
  dissociate: (type: LinkableType, id: string, targetType: LinkableType, targetId: string) => Promise<void>
  activities: Activity[]
  /* tareas */
  /** Tipos de tarea de la cuenta (base y personalizados), cargados con la configuración. */
  taskTypes: TaskType[]
  taskTypeById: (id: string) => TaskType | undefined
  /** Tareas ya consultadas (caché por id, como los registros). */
  taskOf: (id: string) => Task | undefined
  fetchTasks: (ids: string[]) => Promise<void>
  /** Pide las que aún no están en la caché; se agrupan en una sola consulta. */
  requestTasks: (ids: string[]) => void
  isTaskMissing: (id: string) => boolean
  /** Cambia al crear, editar o eliminar tareas: las listas se vuelven a consultar. */
  taskListVersion: number
  addTask: (task: NewTask) => Promise<string>
  /** Cambios optimistas: se ven al instante y se revierten si la base los rechaza. */
  updateTaskFields: (id: string, patch: TaskPatch) => Promise<void>
  setTaskAssignees: (id: string, userIds: string[]) => Promise<void>
  /** Marca o desmarca la parte del usuario en sesión. */
  setMyTaskPart: (id: string, done: boolean) => Promise<void>
  removeTask: (id: string) => Promise<void>
  customFields: CustomField[]
  /** Catálogo de productos de la cuenta (activos e inactivos), cargado con la configuración. */
  products: Product[]
  productById: (id: string) => Product | undefined
  /** Solo administradores (lo exige la RLS). */
  addProduct: (input: ProductInput) => Promise<Product>
  editProduct: (id: string, patch: Partial<ProductInput>) => Promise<void>
  removeProduct: (id: string) => Promise<void>
  /** Cambia al crear, editar o eliminar facturas: listas y cajas se vuelven a consultar. */
  invoiceVersion: number
  bumpInvoices: () => void
  /** Cambia al guardar, enviar o eliminar cotizaciones: las listas y fichas se recargan. */
  quoteVersion: number
  bumpQuotes: () => void
  rolePermissions: Record<Role, PermissionSet>
  /** Permisos efectivos del usuario actual: override individual o permisos del rol. */
  effectivePermissions: PermissionSet
  currentUser: User
  /* auth */
  logout: () => Promise<void>
  /* mutations */
  addActivity: (a: Omit<Activity, 'id' | 'createdAt'>) => void
  /** Crea la nota y sube sus adjuntos; devuelve cuántos adjuntos fallaron. */
  addNote: (target: ActivityTarget, bodyHtml: string, files?: File[]) => Promise<{ failed: string[] }>
  /** Registra una reunión (título, fecha, participantes y notas opcionales) con sus adjuntos. */
  addMeeting: (target: ActivityTarget, meeting: MeetingInput, bodyHtml: string, files?: File[]) => Promise<{ failed: string[] }>
  /** Registra una llamada o un mensaje de WhatsApp (contacto, entrante o saliente, fecha y notas opcionales) con sus adjuntos. */
  addCall: (target: ActivityTarget, call: CallInput, bodyHtml: string, files?: File[]) => Promise<{ failed: string[] }>
  /** Importa filas de la plantilla de cronología al registro; devuelve cuántas actividades creó. */
  importTimeline: (target: ActivityTarget, rows: ImportRow[], onProgress?: (done: number) => void) => Promise<number>
  deleteActivity: (activity: Activity) => Promise<void>
  /** Cambia el texto (HTML saneado) de una nota, llamada, reunión o WhatsApp. */
  editActivity: (activity: Activity, bodyHtml: string) => Promise<void>
  addContact: (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => Promise<string>
  setRecordOwner: (objectType: 'contact' | 'company' | 'deal', id: string, ownerId: string) => Promise<void>
  /** Cambia la foto del contacto (`null` la quita). */
  updateContactPhoto: (contactId: string, file: File | null) => Promise<void>
  /** Guarda nombre, apellido, correo y teléfono del contacto. */
  updateContactFields: (contactId: string, patch: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => Promise<void>
  /** Elimina (borrado lógico) un contacto; la base exige permiso de eliminar. */
  removeContact: (contactId: string) => Promise<void>
  /** Guarda nombre y dominio de la empresa. */
  updateCompanyFields: (companyId: string, patch: Pick<Company, 'name' | 'domain'>) => Promise<void>
  importContacts: (rows: ContactImportRow[], onProgress?: (done: number) => void) => Promise<number>
  addCompany: (c: Pick<Company, 'name' | 'domain'>) => Promise<string>
  importCompanies: (rows: CompanyImportRow[], onProgress?: (done: number) => void) => Promise<number>
  addDeal: (input: DealInput) => Promise<string>
  updateDealFields: (id: string, patch: Partial<DealInput>) => Promise<void>
  importDeals: (rows: DealImportRow[], onProgress?: (done: number) => void) => Promise<number>
  /** Configuración de la cuenta (pipelines y campos) en carga. */
  configLoading: boolean
  configError: string
  pipelines: Pipeline[]
  stages: PipelineStage[]
  stagesFor: (pipelineId: string) => PipelineStage[]
  stageById: (stageId: string) => PipelineStage | undefined
  pipelineById: (pipelineId: string) => Pipeline | undefined
  addPipeline: (name: string, stages: { name: string; outcome: StageOutcome }[]) => Promise<void>
  renamePipelineById: (id: string, name: string) => Promise<void>
  removePipeline: (id: string) => Promise<void>
  addStage: (pipelineId: string, name: string, outcome: StageOutcome) => Promise<void>
  editStage: (id: string, patch: Partial<Pick<PipelineStage, 'name' | 'outcome'>>) => Promise<void>
  moveStage: (id: string, direction: -1 | 1) => Promise<void>
  removeStage: (id: string) => Promise<void>
  moveDeal: (dealId: string, stageId: string) => Promise<void>
  updateUser: (id: string, patch: Partial<User>) => void
  setRolePermission: (role: Role, patch: Partial<PermissionSet & { contact: ObjectPermission; company: ObjectPermission; deal: ObjectPermission }>) => void
  addCustomField: (f: Omit<CustomField, 'id' | 'createdAt'>) => Promise<void>
  updateCustomField: (id: string, patch: Partial<CustomField>) => void
  deleteCustomField: (id: string) => Promise<void>
  setCustomValue: (objectType: ObjectType, id: string, key: string, value: string) => Promise<void>
  fieldsFor: (objectType: ObjectType) => CustomField[]
  fieldGroupsFor: (objectType: ObjectType) => CustomFieldGroup[]
  addFieldGroup: (objectType: ObjectType, name: string) => Promise<void>
  renameFieldGroup: (id: string, name: string) => Promise<void>
  /** Sus campos vuelven a «Información clave». */
  removeFieldGroup: (id: string) => Promise<void>
  setFieldGroup: (fieldId: string, groupId: string | undefined) => Promise<void>
  valuesFor: (objectType: ObjectType, id: string) => Record<string, string>
  /* lookups */
  objectLabel: (type: ObjectType, id: string) => string
  userById: (id: string) => User | undefined
}

const CrmContext = createContext<CrmState | null>(null)

export function CrmProvider({ children }: { children: ReactNode }) {
  const { currentUser: authenticatedUser, organization, logout } = useAuth()
  if (!authenticatedUser) throw new Error('Se requiere una cuenta con empresa activa')
  const currentUser = authenticatedUser
  const currentUserId = currentUser.id
  const [users, setUsers] = useState<User[]>([currentUser])
  const [cache, setCache] = useState<{ contact: Record<string, Contact>; company: Record<string, Company>; deal: Record<string, Deal> }>({ contact: {}, company: {}, deal: {} })
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const [versions, setVersions] = useState<Record<AssociableType, number>>({ contact: 0, company: 0, deal: 0 })
  const [configLoading, setConfigLoading] = useState(true)
  const [configError, setConfigError] = useState('')
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [stages, setStages] = useState<PipelineStage[]>([])
  const [taskTypes, setTaskTypes] = useState<TaskType[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [invoiceVersion, setInvoiceVersion] = useState(0)
  const [quoteVersion, setQuoteVersion] = useState(0)
  const [customFields, setCustomFields] = useState<CustomField[]>([])
  const [fieldGroups, setFieldGroups] = useState<CustomFieldGroup[]>([])
  const [customValues, setCustomValues] = useState<CustomValues>({})
  const [rolePermissions, setRolePermissions] =
    useState<Record<Role, PermissionSet>>(seedRolePermissions)
  const [effectivePermissions, setEffectivePermissions] =
    useState<PermissionSet>(seedRolePermissions.sales)

  // Los valores personalizados llegan con el id del campo y su clave sale de la
  // configuración. Una ficha abierta antes de que esta cargara los traducía con
  // el mapa vacío y los perdía: fetchRecords espera a fieldsReady y lee el mapa
  // vigente en latestFieldKeys, no el de cuando se agendó la carga.
  const [fieldsReady] = useState(() => {
    let resolve!: () => void
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
  })
  const latestFieldKeys = useRef(new Map<string, string>())

  // Al entrar solo se carga la configuración de la cuenta, no sus registros.
  useEffect(() => {
    if (!organization) return
    let cancelled = false
    void Promise.all([
      loadCustomFields(organization.id),
      loadFieldGroups(organization.id),
      loadPipelines(organization.id),
      loadTaskTypes(organization.id),
      loadProducts(organization.id),
      fetchRolePermissions(),
      fetchMyPermissions(),
    ]).then(([fields, groups, module, types, catalog, perms, myOverride]) => {
      if (cancelled) return
      latestFieldKeys.current = new Map(fields.map((field) => [field.id, field.key]))
      fieldsReady.resolve()
      setCustomFields(fields)
      setFieldGroups(groups)
      setPipelines(module.pipelines)
      setStages(module.stages)
      setTaskTypes(types)
      setProducts(catalog)
      setRolePermissions(perms)
      setEffectivePermissions(myOverride ?? perms[currentUser.role])
      setConfigError('')
    }).catch(() => {
      if (!cancelled) setConfigError('No se pudo cargar la configuración de la cuenta. Revisa la conexión con Supabase.')
    }).finally(() => {
      if (cancelled) return
      // Sin configuración tampoco hay claves: los valores no se traducen, pero las fichas cargan.
      fieldsReady.resolve()
      setConfigLoading(false)
    })
    void loadOrganizationUsers(organization.id).then((loadedUsers) => { if (!cancelled && loadedUsers.length) setUsers(loadedUsers) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [organization, currentUser.role, fieldsReady])

  const fieldKeys = useMemo(() => new Map(customFields.map((field) => [field.id, field.key])), [customFields])
  useEffect(() => { latestFieldKeys.current = fieldKeys }, [fieldKeys])

  const putRecords = useCallback(<T extends AssociableType>(type: T, records: RecordOf<T>[]) => {
    if (!records.length) return
    setCache((prev) => {
      const next = { ...prev[type] } as Record<string, RecordOf<T>>
      for (const record of records) next[record.id] = record
      return { ...prev, [type]: next }
    })
  }, [])

  const patchRecord = useCallback(<T extends AssociableType>(type: T, id: string, patch: Partial<RecordOf<T>>) => {
    setCache((prev) => {
      const current = prev[type][id]
      return current ? { ...prev, [type]: { ...prev[type], [id]: { ...current, ...patch } } } : prev
    })
  }, [])

  const bumpList = useCallback((...types: AssociableType[]) => {
    setVersions((prev) => {
      const next = { ...prev }
      for (const type of types) next[type] += 1
      return next
    })
  }, [])

  const fetchRecords = useCallback(async (type: AssociableType, ids: string[]) => {
    const unique = [...new Set(ids)]
    if (!unique.length) return
    await fieldsReady.promise
    const { records, values } = await loadRecordsByIds(type, unique, latestFieldKeys.current)
    putRecords(type, records)
    setCustomValues((prev) => {
      const next = { ...prev }
      // Reemplaza los valores de los traídos (un valor borrado no debe quedar).
      for (const record of records) next[`${type}:${record.id}`] = values[`${type}:${record.id}`] ?? {}
      return next
    })
    const found = new Set(records.map((record) => record.id))
    setMissing((prev) => {
      const next = new Set(prev)
      for (const id of unique) {
        if (found.has(id)) next.delete(`${type}:${id}`)
        else next.add(`${type}:${id}`)
      }
      return next
    })
  }, [fieldsReady, putRecords])

  // Pedidos de varios componentes en el mismo instante: una consulta por tipo.
  const pending = useRef<Record<AssociableType, Set<string>>>({ contact: new Set(), company: new Set(), deal: new Set() })
  const requested = useRef<Set<string>>(new Set())
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestRecords = useCallback((type: AssociableType, ids: string[]) => {
    let added = false
    for (const id of ids) {
      const key = `${type}:${id}`
      if (!id || cache[type][id] || requested.current.has(key)) continue
      requested.current.add(key)
      pending.current[type].add(id)
      added = true
    }
    if (!added || flushTimer.current) return
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null
      for (const type of ['contact', 'company', 'deal'] as AssociableType[]) {
        const batch = [...pending.current[type]]
        pending.current[type].clear()
        if (batch.length) void fetchRecords(type, batch).catch(() => {
          // Se podrá volver a pedir.
          for (const id of batch) requested.current.delete(`${type}:${id}`)
        })
      }
    }, 0)
  }, [cache, fetchRecords])

  const recordOf = useCallback(<T extends AssociableType>(type: T, id: string) => cache[type][id] as RecordOf<T> | undefined, [cache])
  const isMissing = useCallback((type: AssociableType, id: string) => missing.has(`${type}:${id}`), [missing])
  const listVersion = useCallback((type: AssociableType) => versions[type], [versions])

  const touchLastActivity = useCallback((objectType: AssociableType, id: string, value: string | undefined) => {
    patchRecord(objectType, id, { lastActivityAt: value })
  }, [patchRecord])

  // Cronología, asociaciones y adjuntos se cargan por registro (ver hooks/useRecordData).
  // Cada cambio sube la versión de los registros afectados para que recarguen solo ellos.
  const [revisions, setRevisions] = useState<Record<string, number>>({})
  const bump = useCallback((...records: [LinkableType, string][]) => {
    setRevisions((prev) => {
      const next = { ...prev }
      for (const [type, id] of records) next[`${type}:${id}`] = (next[`${type}:${id}`] ?? 0) + 1
      return next
    })
  }, [])
  const revisionOf = useCallback((type: LinkableType, id: string) => revisions[`${type}:${id}`] ?? 0, [revisions])

  // ─── Tareas: caché por id y versión de las listas ───
  const [taskCache, setTaskCache] = useState<Record<string, Task>>({})
  // Copia síncrona: las mutaciones encadenadas (crear y luego asignar) leen el último valor.
  const taskCacheRef = useRef<Record<string, Task>>({})
  const [missingTasks, setMissingTasks] = useState<Set<string>>(new Set())
  const [taskListVersion, setTaskListVersion] = useState(0)
  const bumpTasks = useCallback(() => setTaskListVersion((v) => v + 1), [])

  const writeTasks = useCallback((update: (previous: Record<string, Task>) => Record<string, Task>) => {
    taskCacheRef.current = update(taskCacheRef.current)
    setTaskCache(taskCacheRef.current)
  }, [])

  const fetchTasks = useCallback(async (ids: string[]) => {
    const unique = [...new Set(ids)]
    if (!unique.length) return
    const loaded = await loadTasksByIds(unique)
    writeTasks((previous) => {
      const next = { ...previous }
      for (const task of loaded) next[task.id] = task
      return next
    })
    const found = new Set(loaded.map((task) => task.id))
    setMissingTasks((previous) => {
      const next = new Set(previous)
      for (const id of unique) {
        if (found.has(id)) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }, [writeTasks])

  const pendingTasks = useRef<Set<string>>(new Set())
  const requestedTasks = useRef<Set<string>>(new Set())
  const taskTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestTasks = useCallback((ids: string[]) => {
    let added = false
    for (const id of ids) {
      if (!id || taskCacheRef.current[id] || requestedTasks.current.has(id)) continue
      requestedTasks.current.add(id)
      pendingTasks.current.add(id)
      added = true
    }
    if (!added || taskTimer.current) return
    taskTimer.current = setTimeout(() => {
      taskTimer.current = null
      const batch = [...pendingTasks.current]
      pendingTasks.current.clear()
      void fetchTasks(batch).catch(() => {
        // Se podrán volver a pedir.
        for (const id of batch) requestedTasks.current.delete(id)
      })
    }, 0)
  }, [fetchTasks])

  const taskOf = useCallback((id: string) => (missingTasks.has(id) ? undefined : taskCache[id]), [taskCache, missingTasks])
  const isTaskMissing = useCallback((id: string) => missingTasks.has(id), [missingTasks])
  const taskTypeById = useCallback((id: string) => taskTypes.find((type) => type.id === id), [taskTypes])

  // Cambio optimista: se muestra al instante y después se lee lo que calculó la base
  // (progreso, estado y fechas). Si falla, se revierte y se vuelve a leer la tarea.
  const optimisticTask = useCallback(async (id: string, change: (task: Task) => Task, save: () => Promise<void>) => {
    const previous = taskCacheRef.current[id]
    if (!previous) throw new Error('Tarea no disponible')
    writeTasks((current) => ({ ...current, [id]: change(current[id] ?? previous) }))
    try {
      await save()
    } catch (cause) {
      writeTasks((current) => ({ ...current, [id]: previous }))
      void fetchTasks([id]).catch(() => undefined)
      throw cause
    }
    bumpTasks()
    await fetchTasks([id]).catch(() => undefined)
  }, [writeTasks, fetchTasks, bumpTasks])

  const addTask = useCallback(async ({ assigneeIds, links, ...input }: NewTask) => {
    if (!organization) throw new Error('No hay empresa activa')
    const id = await createTask(organization.id, currentUserId, input)
    try {
      await addAssignees(organization.id, currentUserId, id, [...new Set(assigneeIds)])
      for (const link of links) await createLink(organization.id, currentUserId, 'task', id, link.type, link.id)
    } catch (cause) {
      throw new TaskSetupError(id, cause)
    } finally {
      await fetchTasks([id]).catch(() => undefined)
      bumpTasks()
      bump(...links.map((link): [LinkableType, string] => [link.type, link.id]))
    }
    return id
  }, [organization, currentUserId, fetchTasks, bumpTasks, bump])

  const updateTaskFields = useCallback((id: string, patch: TaskPatch) => optimisticTask(id, (task) => {
    const next: Task = {
      ...task,
      ...(patch.title !== undefined && { title: patch.title.trim() }),
      ...(patch.description !== undefined && { description: patch.description.trim() || undefined }),
      ...(patch.typeId !== undefined && { typeId: patch.typeId }),
      ...(patch.dueAt !== undefined && { dueAt: patch.dueAt || undefined }),
      ...(patch.status !== undefined && { status: patch.status }),
    }
    return { ...next, ...deriveTaskProgress(next.assignees, next.status) }
  }, () => updateTask(id, patch)), [optimisticTask])

  // Agrega los nuevos y quita (borrado lógico) los que ya no están.
  const setTaskAssignees = useCallback(async (id: string, userIds: string[]) => {
    if (!organization) throw new Error('No hay empresa activa')
    const current = taskCacheRef.current[id]?.assignees.map((assignee) => assignee.userId) ?? []
    const wanted = [...new Set(userIds)]
    const added = wanted.filter((userId) => !current.includes(userId))
    const removed = current.filter((userId) => !wanted.includes(userId))
    if (!added.length && !removed.length) return
    await optimisticTask(id, (task) => {
      const assignees = [
        ...task.assignees.filter((assignee) => wanted.includes(assignee.userId)),
        ...added.map((userId) => ({ userId, isCompleted: false })),
      ]
      return { ...task, assignees, ...deriveTaskProgress(assignees, task.status) }
    }, async () => {
      await addAssignees(organization.id, currentUserId, id, added)
      await archiveAssignees(currentUserId, id, removed)
    })
  }, [organization, currentUserId, optimisticTask])

  const setMyTaskPart = useCallback((id: string, done: boolean) => optimisticTask(id, (task) => {
    const assignees = task.assignees.map((assignee) => assignee.userId === currentUserId
      ? { ...assignee, isCompleted: done, completedAt: done ? new Date().toISOString() : undefined }
      : assignee)
    return { ...task, assignees, ...deriveTaskProgress(assignees, task.status) }
  }, () => setOwnPart(id, currentUserId, done)), [optimisticTask, currentUserId])

  // Eliminar es borrado lógico: la tarea desaparece al instante y vuelve si la base lo rechaza.
  const removeTask = useCallback(async (id: string) => {
    setMissingTasks((previous) => new Set(previous).add(id))
    try {
      await archiveTask(id, currentUserId)
    } catch (cause) {
      setMissingTasks((previous) => {
        const next = new Set(previous)
        next.delete(id)
        return next
      })
      throw cause
    }
    const task = taskCacheRef.current[id]
    bumpTasks()
    if (task) bump(...[...task.contactIds.map((x): [LinkableType, string] => ['contact', x]),
      ...task.companyIds.map((x): [LinkableType, string] => ['company', x]), ...task.dealIds.map((x): [LinkableType, string] => ['deal', x])])
  }, [currentUserId, bumpTasks, bump])

  // Lee la fecha que calculó la base tras crear o archivar algo del registro.
  const syncLastActivity = useCallback(async (type: AssociableType, id: string) => {
    touchLastActivity(type, id, await loadLastActivity(type, id))
  }, [touchLastActivity])

  // Las asociaciones de una tarea no son actividad: no cambian la última actividad del registro,
  // pero sí la tarea en caché (la lista muestra sus registros asociados).
  const associate = useCallback(async (type: LinkableType, id: string, targetType: LinkableType, targetId: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    if (type === targetType && id === targetId) throw new Error('Un registro no se asocia consigo mismo')
    await createLink(organization.id, currentUserId, type, id, targetType, targetId)
    if (type === 'task' || targetType === 'task') {
      await fetchTasks([type === 'task' ? id : targetId]).catch(() => undefined)
    } else {
      const now = new Date().toISOString()
      touchLastActivity(type, id, now)
      touchLastActivity(targetType, targetId, now)
    }
    bump([type, id], [targetType, targetId])
  }, [organization, currentUserId, touchLastActivity, bump, fetchTasks])

  const dissociate = useCallback(async (type: LinkableType, id: string, targetType: LinkableType, targetId: string) => {
    await archiveLink(currentUserId, type, id, targetType, targetId)
    if (type === 'task' || targetType === 'task') await fetchTasks([type === 'task' ? id : targetId]).catch(() => undefined)
    bump([type, id], [targetType, targetId])
  }, [currentUserId, bump, fetchTasks])

  const addAttachment = useCallback(async (type: AssociableType, id: string, file: File, customFieldId?: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await uploadAttachment(organization.id, currentUserId, type, id, file, undefined, customFieldId)
    touchLastActivity(type, id, created.createdAt)
    bump([type, id])
    return created
  }, [organization, currentUserId, touchLastActivity, bump])

  const removeAttachment = useCallback(async (attachment: Attachment) => {
    await archiveAttachment(attachment.id, currentUserId)
    bump([attachment.objectType, attachment.objectId])
  }, [currentUserId, bump])

  // Solo para pantallas de prototipo (cotizaciones): no se guarda en la base.
  const addActivity = useCallback((a: Omit<Activity, 'id' | 'createdAt'>) => {
    setActivities((prev) => [
      { ...a, id: `a${Date.now()}`, createdAt: new Date().toISOString() },
      ...prev,
    ])
  }, [])

  const addNote = useCallback(async (target: ActivityTarget, bodyHtml: string, files: File[] = []) => {
    if (!organization) throw new Error('No hay empresa activa')
    const note = await createNote(organization.id, currentUserId, target, bodyHtml)
    // Los adjuntos de la nota quedan también en el registro (misma fila, con su nota de origen).
    const failed: string[] = []
    for (const file of files) {
      try {
        await uploadAttachment(organization.id, currentUserId, target.objectType, target.id, file, note.id)
      } catch { failed.push(file.name) }
    }
    touchLastActivity(target.objectType, target.id, note.createdAt)
    bump([target.objectType, target.id])
    return { failed }
  }, [organization, currentUserId, touchLastActivity, bump])

  // Reuniones y llamadas: crea la actividad, sube sus adjuntos y refresca el registro y sus contactos.
  const addLoggedActivity = useCallback(async (target: ActivityTarget, create: (organizationId: string) => Promise<Activity>, files: File[]) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await create(organization.id)
    const failed: string[] = []
    for (const file of files) {
      try {
        await uploadAttachment(organization.id, currentUserId, target.objectType, target.id, file, created.id)
      } catch { failed.push(file.name) }
    }
    // La base calcula la última actividad (con la fecha de la reunión) del registro y de los participantes.
    const touched: [AssociableType, string][] = [[target.objectType, target.id], ...(created.participantIds ?? []).map((id): [AssociableType, string] => ['contact', id])]
    bump(...touched)
    await Promise.all(touched.map(([type, id]) => syncLastActivity(type, id).catch(() => undefined)))
    return { failed }
  }, [organization, currentUserId, bump, syncLastActivity])

  const addMeeting = useCallback((target: ActivityTarget, meeting: MeetingInput, bodyHtml: string, files: File[] = []) =>
    addLoggedActivity(target, (organizationId) => createMeeting(organizationId, currentUserId, target, meeting, bodyHtml), files),
  [addLoggedActivity, currentUserId])

  const addCall = useCallback((target: ActivityTarget, call: CallInput, bodyHtml: string, files: File[] = []) =>
    addLoggedActivity(target, (organizationId) => createCall(organizationId, currentUserId, target, call, bodyHtml), files),
  [addLoggedActivity, currentUserId])

  const importTimeline = useCallback(async (target: ActivityTarget, rows: ImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const result = await importTimelineRows(organization.id, currentUserId, target, rows, onProgress)
    const touched: [AssociableType, string][] = [[target.objectType, target.id], ...result.contacts.map((id): [AssociableType, string] => ['contact', id])]
    bump(...touched)
    await syncLastActivity(target.objectType, target.id).catch(() => undefined)
    return result.count
  }, [organization, currentUserId, bump, syncLastActivity])

  const deleteActivity = useCallback(async (activity: Activity) => {
    await archiveActivity(activity.id, currentUserId)
    if (activity.objectType === 'contact' || activity.objectType === 'company' || activity.objectType === 'deal') {
      const touched: [AssociableType, string][] = [[activity.objectType, activity.objectId], ...(activity.participantIds ?? []).map((id): [AssociableType, string] => ['contact', id])]
      bump(...touched)
      await Promise.all(touched.map(([type, id]) => syncLastActivity(type, id).catch(() => undefined)))
    }
  }, [currentUserId, bump, syncLastActivity])

  const editActivity = useCallback(async (activity: Activity, bodyHtml: string) => {
    await updateActivityBody(activity.id, bodyHtml)
    if (activity.objectType === 'contact' || activity.objectType === 'company' || activity.objectType === 'deal') {
      bump([activity.objectType, activity.objectId], ...(activity.participantIds ?? []).map((id): [AssociableType, string] => ['contact', id]))
    }
  }, [bump])

  const updateUser = useCallback((id: string, patch: Partial<User>) => {
    setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  }, [])

  const setRolePermission = useCallback(
    (role: Role, patch: Partial<PermissionSet>) => {
      setRolePermissions((prev) => ({ ...prev, [role]: { ...prev[role], ...patch } }))
    },
    [],
  )

  // Crear contactos puede crear empresas y asociaciones en la base (por dominio
  // del correo): la lista de empresas se vuelve a consultar.
  const addContact = useCallback(async (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createContact(organization.id, currentUserId, c)
    putRecords('contact', [created])
    bumpList('contact', 'company')
    return created.id
  }, [organization, currentUserId, putRecords, bumpList])

  // Cambio optimista del propietario; si falla se revierte.
  const setRecordOwner = useCallback(async (objectType: AssociableType, id: string, ownerId: string) => {
    const previous = cache[objectType][id]?.ownerId
    patchRecord(objectType, id, { ownerId })
    try {
      if (objectType === 'deal') await updateDeal(id, { ownerId })
      else if (objectType === 'contact') await updateContactOwner(id, ownerId)
      else await updateCompanyOwner(id, ownerId)
      bumpList(objectType)
    } catch (cause) {
      if (previous) patchRecord(objectType, id, { ownerId: previous })
      throw cause
    }
  }, [cache, patchRecord, bumpList])

  const updateContactPhoto = useCallback(async (contactId: string, file: File | null) => {
    if (!organization) throw new Error('No hay empresa activa')
    const previous = cache.contact[contactId]?.photoPath
    const path = await saveContactPhoto(organization.id, contactId, file, previous)
    patchRecord('contact', contactId, { photoPath: path ?? undefined })
    bumpList('contact')
  }, [organization, cache, patchRecord, bumpList])

  const updateContactFields = useCallback(async (contactId: string, patch: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => {
    await updateContactDetails(contactId, patch)
    patchRecord('contact', contactId, { firstName: patch.firstName.trim(), lastName: patch.lastName.trim(), email: patch.email.trim(), phone: patch.phone.trim() })
    bumpList('contact')
  }, [patchRecord, bumpList])

  // Eliminar es borrado lógico: el contacto desaparece al instante y vuelve si la base lo rechaza.
  const removeContact = useCallback(async (contactId: string) => {
    setMissing((prev) => new Set(prev).add(`contact:${contactId}`))
    try {
      await archiveContact(contactId, currentUserId)
    } catch (cause) {
      setMissing((prev) => {
        const next = new Set(prev)
        next.delete(`contact:${contactId}`)
        return next
      })
      throw cause
    }
    bumpList('contact')
  }, [currentUserId, bumpList])

  const updateCompanyFields = useCallback(async (companyId: string, patch: Pick<Company, 'name' | 'domain'>) => {
    await updateCompanyDetails(companyId, patch)
    patchRecord('company', companyId, { name: patch.name.trim(), domain: normalizeDomain(patch.domain) })
    bumpList('company')
  }, [patchRecord, bumpList])

  const importContacts = useCallback(async (rows: ContactImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importContactRows(organization.id, currentUserId, rows, onProgress)
    bumpList('contact', 'company')
    const keyById = new Map(customFields.filter((f) => f.objectType === 'contact').map((f) => [f.id, f.key]))
    putRecords('contact', created)
    setCustomValues((prev) => {
      const next = { ...prev }
      created.forEach((contact, index) => {
        const record: Record<string, string> = {}
        for (const [fieldId, value] of Object.entries(rows[index].values)) {
          const key = keyById.get(fieldId)
          if (key && value !== '') record[key] = value
        }
        next[`contact:${contact.id}`] = record
      })
      return next
    })
    return created.length
  }, [organization, currentUserId, customFields, putRecords, bumpList])

  const addCompany = useCallback(async (c: Pick<Company, 'name' | 'domain'>) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createCompany(organization.id, currentUserId, c)
    putRecords('company', [created])
    bumpList('company')
    return created.id
  }, [organization, currentUserId, putRecords, bumpList])

  const importCompanies = useCallback(async (rows: CompanyImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importCompanyRows(organization.id, currentUserId, rows, onProgress)
    const keyById = new Map(customFields.filter((f) => f.objectType === 'company').map((f) => [f.id, f.key]))
    putRecords('company', created)
    bumpList('company')
    setCustomValues((prev) => {
      const next = { ...prev }
      created.forEach((company, index) => {
        const record: Record<string, string> = {}
        for (const [fieldId, value] of Object.entries(rows[index].values)) {
          const key = keyById.get(fieldId)
          if (key && value !== '') record[key] = value
        }
        next[`company:${company.id}`] = record
      })
      return next
    })
    return created.length
  }, [organization, currentUserId, customFields, putRecords, bumpList])

  const addDeal = useCallback(async (input: DealInput) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createDeal(organization.id, currentUserId, input)
    putRecords('deal', [created])
    bumpList('deal')
    return created.id
  }, [organization, currentUserId, putRecords, bumpList])

  // Cambio optimista de cualquier campo base del negocio; si falla se revierte.
  const updateDealFields = useCallback(async (id: string, patch: Partial<DealInput>) => {
    const previous = cache.deal[id]
    if (!previous) return
    patchRecord('deal', id, patch)
    try {
      await updateDeal(id, patch)
      bumpList('deal')
    } catch (cause) {
      putRecords('deal', [previous])
      throw cause
    }
  }, [cache, patchRecord, putRecords, bumpList])

  const moveDeal = useCallback((dealId: string, stageId: string) => {
    const stage = stages.find((item) => item.id === stageId)
    return updateDealFields(dealId, stage ? { stageId, pipelineId: stage.pipelineId } : { stageId })
  }, [stages, updateDealFields])

  const importDeals = useCallback(async (rows: DealImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importDealRows(organization.id, currentUserId, rows, onProgress)
    const keyById = new Map(customFields.filter((f) => f.objectType === 'deal').map((f) => [f.id, f.key]))
    putRecords('deal', created)
    bumpList('deal')
    setCustomValues((prev) => {
      const next = { ...prev }
      created.forEach((deal, index) => {
        const record: Record<string, string> = {}
        for (const [fieldId, value] of Object.entries(rows[index].values)) {
          const key = keyById.get(fieldId)
          if (key && value !== '') record[key] = value
        }
        next[`deal:${deal.id}`] = record
      })
      return next
    })
    return created.length
  }, [organization, currentUserId, customFields, putRecords, bumpList])

  const stagesFor = useCallback((pipelineId: string) =>
    stages.filter((stage) => stage.pipelineId === pipelineId).sort((a, b) => a.position - b.position), [stages])
  const stageById = useCallback((stageId: string) => stages.find((stage) => stage.id === stageId), [stages])
  const pipelineById = useCallback((pipelineId: string) => pipelines.find((pipeline) => pipeline.id === pipelineId), [pipelines])
  // ─── Configuración de pipelines ───
  const addPipeline = useCallback(async (name: string, initialStages: { name: string; outcome: StageOutcome }[]) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createPipeline(organization.id, currentUserId, name, pipelines.length, initialStages)
    setPipelines((prev) => [...prev, created.pipeline])
    setStages((prev) => [...prev, ...created.stages])
  }, [organization, currentUserId, pipelines.length])

  const renamePipelineById = useCallback(async (id: string, name: string) => {
    await renamePipeline(id, name)
    setPipelines((prev) => prev.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)))
  }, [])

  const removePipeline = useCallback(async (id: string) => {
    await archivePipeline(id, currentUserId)
    setPipelines((prev) => prev.filter((p) => p.id !== id))
    setStages((prev) => prev.filter((s) => s.pipelineId !== id))
  }, [currentUserId])

  const addStage = useCallback(async (pipelineId: string, name: string, outcome: StageOutcome) => {
    if (!organization) throw new Error('No hay empresa activa')
    const position = Math.max(-1, ...stages.filter((s) => s.pipelineId === pipelineId).map((s) => s.position)) + 1
    const created = await createStage(organization.id, currentUserId, pipelineId, name, position, outcome)
    setStages((prev) => [...prev, created])
  }, [organization, currentUserId, stages])

  const editStage = useCallback(async (id: string, patch: Partial<Pick<PipelineStage, 'name' | 'outcome'>>) => {
    await updateStage(id, patch)
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }, [])

  // Intercambia la posición con la etapa vecina.
  const moveStage = useCallback(async (id: string, direction: -1 | 1) => {
    const stage = stages.find((s) => s.id === id)
    if (!stage) return
    const ordered = stages.filter((s) => s.pipelineId === stage.pipelineId).sort((a, b) => a.position - b.position)
    const index = ordered.findIndex((s) => s.id === id)
    const neighbor = ordered[index + direction]
    if (!neighbor) return
    // Posiciones explícitas por si había empates.
    const positions = new Map(ordered.map((s, i) => [s.id, i]))
    positions.set(stage.id, index + direction)
    positions.set(neighbor.id, index)
    await Promise.all(ordered.filter((s) => s.position !== positions.get(s.id)).map((s) => updateStage(s.id, { position: positions.get(s.id)! })))
    setStages((prev) => prev.map((s) => (positions.has(s.id) ? { ...s, position: positions.get(s.id)! } : s)))
  }, [stages])

  const removeStage = useCallback(async (id: string) => {
    await archiveStage(id, currentUserId)
    setStages((prev) => prev.filter((s) => s.id !== id))
  }, [currentUserId])

  // ─── Catálogo de productos ───
  const productById = useCallback((id: string) => products.find((product) => product.id === id), [products])
  const sortProducts = (list: Product[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'))

  const addProduct = useCallback(async (input: ProductInput) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createProduct(organization.id, currentUserId, input)
    setProducts((prev) => sortProducts([...prev, created]))
    return created
  }, [organization, currentUserId])

  const editProduct = useCallback(async (id: string, patch: Partial<ProductInput>) => {
    const saved = await updateProduct(id, patch)
    setProducts((prev) => sortProducts(prev.map((product) => (product.id === id ? saved : product))))
  }, [])

  const removeProduct = useCallback(async (id: string) => {
    await archiveProduct(id, currentUserId)
    setProducts((prev) => prev.filter((product) => product.id !== id))
  }, [currentUserId])

  const bumpInvoices = useCallback(() => setInvoiceVersion((v) => v + 1), [])

  const bumpQuotes = useCallback(() => setQuoteVersion((v) => v + 1), [])

  const addCustomField = useCallback(async (f: Omit<CustomField, 'id' | 'createdAt'>) => {
    if (f.objectType === 'contact' || f.objectType === 'company' || f.objectType === 'deal') {
      if (!organization) throw new Error('No hay empresa activa')
      const created = await createCustomField(organization.id, currentUserId, f)
      setCustomFields((prev) => [...prev, created])
      return
    }
    setCustomFields((prev) => [
      ...prev,
      { ...f, id: `f${Date.now()}`, createdAt: new Date().toISOString().slice(0, 10) },
    ])
  }, [organization, currentUserId])

  const updateCustomField = useCallback((id: string, patch: Partial<CustomField>) => {
    setCustomFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const deleteCustomField = useCallback(async (id: string) => {
    const field = customFields.find((item) => item.id === id)
    if (field) await archiveCustomField(id, currentUserId)
    setCustomFields((prev) => prev.filter((f) => f.id !== id))
  }, [customFields, currentUserId])

  const setCustomValue = useCallback(
    async (objectType: ObjectType, id: string, key: string, value: string) => {
      if (objectType === 'contact' || objectType === 'company' || objectType === 'deal') {
        const field = customFields.find((item) => item.objectType === objectType && item.key === key)
        if (!field || !organization) throw new Error('Campo o empresa no disponible')
        await saveFieldValue(objectType, organization.id, currentUserId, id, field.id, value)
      }
      const recordKey = `${objectType}:${id}`
      setCustomValues((prev) => ({
        ...prev,
        [recordKey]: { ...(prev[recordKey] ?? {}), [key]: value },
      }))
      if (objectType === 'contact' || objectType === 'company' || objectType === 'deal') bumpList(objectType)
    },
    [customFields, organization, currentUserId, bumpList],
  )

  const fieldsFor = useCallback(
    (objectType: ObjectType) => customFields.filter((f) => f.objectType === objectType),
    [customFields],
  )

  const fieldGroupsFor = useCallback((objectType: ObjectType) => fieldGroups.filter((group) => group.objectType === objectType), [fieldGroups])

  const addFieldGroup = useCallback(async (objectType: ObjectType, name: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    const position = fieldGroups.filter((group) => group.objectType === objectType).length
    const created = await createFieldGroup(organization.id, currentUserId, objectType, name, position)
    setFieldGroups((prev) => [...prev, created])
  }, [organization, currentUserId, fieldGroups])

  const renameFieldGroup = useCallback(async (id: string, name: string) => {
    await saveFieldGroupName(id, name)
    setFieldGroups((prev) => prev.map((group) => (group.id === id ? { ...group, name: name.trim() } : group)))
  }, [])

  const removeFieldGroup = useCallback(async (id: string) => {
    await archiveFieldGroup(id, currentUserId)
    setFieldGroups((prev) => prev.filter((group) => group.id !== id))
    setCustomFields((prev) => prev.map((field) => (field.groupId === id ? { ...field, groupId: undefined } : field)))
  }, [currentUserId])

  const setFieldGroup = useCallback(async (fieldId: string, groupId: string | undefined) => {
    await updateFieldGroupOf(fieldId, groupId ?? null)
    setCustomFields((prev) => prev.map((field) => (field.id === fieldId ? { ...field, groupId } : field)))
  }, [])

  const valuesFor = useCallback(
    (objectType: ObjectType, id: string) => customValues[`${objectType}:${id}`] ?? {},
    [customValues],
  )

  const userById = useCallback((id: string) => users.find((u) => u.id === id), [users])

  const objectLabel = useCallback(
    (type: ObjectType, id: string) => {
      if (type === 'contact') {
        const c = cache.contact[id]
        return c ? `${c.firstName} ${c.lastName}` : '—'
      }
      return cache[type][id]?.name ?? '—'
    },
    [cache],
  )

  const value = useMemo<CrmState>(
    () => ({
      users,
      recordOf,
      fetchRecords,
      requestRecords,
      isMissing,
      listVersion,
      revisionOf,
      addAttachment,
      removeAttachment,
      associate,
      dissociate,
      activities,
      taskTypes,
      taskTypeById,
      taskOf,
      fetchTasks,
      requestTasks,
      isTaskMissing,
      taskListVersion,
      addTask,
      updateTaskFields,
      setTaskAssignees,
      setMyTaskPart,
      removeTask,
      customFields,
      products,
      productById,
      addProduct,
      editProduct,
      removeProduct,
      invoiceVersion,
      bumpInvoices,
      quoteVersion,
      bumpQuotes,
      rolePermissions,
      effectivePermissions,
      currentUser,
      logout,
      addActivity,
      addNote,
      addMeeting,
      addCall,
      importTimeline,
      deleteActivity,
      editActivity,
      addContact,
      setRecordOwner,
      updateContactPhoto,
      updateContactFields,
      removeContact,
      updateCompanyFields,
      importContacts,
      addCompany,
      importCompanies,
      addDeal,
      updateDealFields,
      importDeals,
      configLoading,
      configError,
      pipelines,
      stages,
      stagesFor,
      stageById,
      pipelineById,
      addPipeline,
      renamePipelineById,
      removePipeline,
      addStage,
      editStage,
      moveStage,
      removeStage,
      moveDeal,
      updateUser,
      setRolePermission,
      addCustomField,
      updateCustomField,
      deleteCustomField,
      setCustomValue,
      fieldsFor,
      fieldGroupsFor,
      addFieldGroup,
      renameFieldGroup,
      removeFieldGroup,
      setFieldGroup,
      valuesFor,
      objectLabel,
      userById,
    }),
    [
      users, recordOf, fetchRecords, requestRecords, isMissing, listVersion, revisionOf, addAttachment, removeAttachment, associate, dissociate, activities, customFields,
      taskTypes, taskTypeById, taskOf, fetchTasks, requestTasks, isTaskMissing, taskListVersion, addTask, updateTaskFields, setTaskAssignees, setMyTaskPart, removeTask,
      products, productById, addProduct, editProduct, removeProduct, invoiceVersion, bumpInvoices, quoteVersion, bumpQuotes,
      rolePermissions, effectivePermissions, currentUser, logout, addActivity, addNote, addMeeting, addCall, importTimeline, deleteActivity, editActivity,
      addContact, setRecordOwner, updateContactPhoto, updateContactFields, removeContact, updateCompanyFields, importContacts, addCompany, importCompanies, addDeal, updateDealFields, importDeals, configLoading, configError, pipelines, stages,
      stagesFor, stageById, pipelineById,
      addPipeline, renamePipelineById, removePipeline, addStage, editStage, moveStage, removeStage,
      moveDeal, updateUser, setRolePermission, addCustomField, updateCustomField,
      deleteCustomField, setCustomValue, fieldsFor, fieldGroupsFor, addFieldGroup, renameFieldGroup, removeFieldGroup, setFieldGroup, valuesFor, objectLabel, userById,
    ],
  )

  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCrm() {
  const ctx = useContext(CrmContext)
  if (!ctx) throw new Error('useCrm debe usarse dentro de CrmProvider')
  return ctx
}
