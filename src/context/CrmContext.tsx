import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { rolePermissions as seedRolePermissions } from '../data/seed'
import { useAuth } from './AuthContext'
import { archiveActivity, createCall, createMeeting, createNote, loadLastActivity, type ActivityTarget, type CallInput, type MeetingInput } from '../lib/activityRepository'
import {
  archivePipeline, archiveStage, createDeal, createPipeline, createStage, importDeals as importDealRows, loadPipelines,
  renamePipeline, updateDeal, updateStage, type DealImportRow, type DealInput,
} from '../lib/dealRepository'
import { archiveAttachment, uploadAttachment, type Attachment } from '../lib/attachments'
import { archiveLink, createLink, type AssociableType } from '../lib/associationRepository'
import { createCompany, importCompanies as importCompanyRows, updateCompanyOwner, type CompanyImportRow } from '../lib/companyRepository'
import { loadRecordsByIds, type RecordOf } from '../lib/recordQueries'
import { importTimeline as importTimelineRows } from '../lib/timelineImport'
import type { ImportRow } from '../lib/recordExcel'
import { archiveCustomField, createContact, createCustomField, loadCustomFields, loadOrganizationUsers, saveFieldValue, updateContactOwner, importContacts as importContactRows, type ContactImportRow } from '../lib/contactRepository'
import type {
  Activity,
  Comment,
  Company,
  Contact,
  CustomField,
  CustomValues,
  Deal,
  ObjectType,
  Pipeline,
  PipelineStage,
  StageOutcome,
  PermissionSet,
  Product,
  Quote,
  QuoteStatus,
  Role,
  Task,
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
  revisionOf: (type: AssociableType, id: string) => number
  addAttachment: (type: AssociableType, id: string, file: File) => Promise<Attachment>
  removeAttachment: (attachment: Attachment) => Promise<void>
  associate: (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => Promise<void>
  dissociate: (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => Promise<void>
  activities: Activity[]
  comments: Comment[]
  tasks: Task[]
  customFields: CustomField[]
  products: Product[]
  quotes: Quote[]
  rolePermissions: Record<Role, PermissionSet>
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
  addComment: (activityId: string, body: string) => void
  updateComment: (id: string, body: string) => void
  deleteComment: (id: string) => void
  commentsFor: (activityId: string) => Comment[]
  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => void
  addContact: (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => Promise<string>
  setRecordOwner: (objectType: 'contact' | 'company' | 'deal', id: string, ownerId: string) => Promise<void>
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
  updateTask: (id: string, patch: Partial<Task>) => void
  moveDeal: (dealId: string, stageId: string) => Promise<void>
  updateUser: (id: string, patch: Partial<User>) => void
  setRolePermission: (role: Role, key: keyof PermissionSet, value: never) => void
  addQuote: (q: Omit<Quote, 'id' | 'number' | 'createdAt'>) => string
  updateQuote: (id: string, patch: Partial<Quote>) => void
  deleteQuote: (id: string) => void
  setQuoteStatus: (id: string, status: QuoteStatus) => void
  quotesForDeal: (dealId: string) => Quote[]
  addCustomField: (f: Omit<CustomField, 'id' | 'createdAt'>) => Promise<void>
  updateCustomField: (id: string, patch: Partial<CustomField>) => void
  deleteCustomField: (id: string) => Promise<void>
  setCustomValue: (objectType: ObjectType, id: string, key: string, value: string) => Promise<void>
  fieldsFor: (objectType: ObjectType) => CustomField[]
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
  const [activities, setActivities] = useState<Activity[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [products] = useState<Product[]>([])
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [customFields, setCustomFields] = useState<CustomField[]>([])
  const [customValues, setCustomValues] = useState<CustomValues>({})
  const [rolePermissions, setRolePermissions] =
    useState<Record<Role, PermissionSet>>(seedRolePermissions)

  // Al entrar solo se carga la configuración de la cuenta, no sus registros.
  useEffect(() => {
    if (!organization) return
    let cancelled = false
    void Promise.all([loadCustomFields(organization.id), loadPipelines(organization.id)]).then(([fields, module]) => {
      if (cancelled) return
      setCustomFields(fields)
      setPipelines(module.pipelines)
      setStages(module.stages)
      setConfigError('')
    }).catch(() => {
      if (!cancelled) setConfigError('No se pudo cargar la configuración de la cuenta. Revisa la conexión con Supabase.')
    }).finally(() => { if (!cancelled) setConfigLoading(false) })
    void loadOrganizationUsers(organization.id).then((loadedUsers) => { if (!cancelled && loadedUsers.length) setUsers(loadedUsers) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [organization])

  const fieldKeys = useMemo(() => new Map(customFields.map((field) => [field.id, field.key])), [customFields])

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
    const { records, values } = await loadRecordsByIds(type, unique, fieldKeys)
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
  }, [fieldKeys, putRecords])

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
  const bump = useCallback((...records: [AssociableType, string][]) => {
    setRevisions((prev) => {
      const next = { ...prev }
      for (const [type, id] of records) next[`${type}:${id}`] = (next[`${type}:${id}`] ?? 0) + 1
      return next
    })
  }, [])
  const revisionOf = useCallback((type: AssociableType, id: string) => revisions[`${type}:${id}`] ?? 0, [revisions])

  // Lee la fecha que calculó la base tras crear o archivar algo del registro.
  const syncLastActivity = useCallback(async (type: AssociableType, id: string) => {
    touchLastActivity(type, id, await loadLastActivity(type, id))
  }, [touchLastActivity])

  const associate = useCallback(async (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    if (type === targetType && id === targetId) throw new Error('Un registro no se asocia consigo mismo')
    await createLink(organization.id, currentUserId, type, id, targetType, targetId)
    const now = new Date().toISOString()
    touchLastActivity(type, id, now)
    touchLastActivity(targetType, targetId, now)
    bump([type, id], [targetType, targetId])
  }, [organization, currentUserId, touchLastActivity, bump])

  const dissociate = useCallback(async (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => {
    await archiveLink(currentUserId, type, id, targetType, targetId)
    bump([type, id], [targetType, targetId])
  }, [currentUserId, bump])

  const addAttachment = useCallback(async (type: AssociableType, id: string, file: File) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await uploadAttachment(organization.id, currentUserId, type, id, file)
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

  const addComment = useCallback(
    (activityId: string, body: string) => {
      setComments((prev) => [
        ...prev,
        {
          id: `cm${Date.now()}`,
          activityId,
          authorId: currentUserId,
          body,
          createdAt: new Date().toISOString(),
        },
      ])
    },
    [currentUserId],
  )

  const updateComment = useCallback((id: string, body: string) => {
    setComments((prev) => prev.map((c) => (c.id === id ? { ...c, body } : c)))
  }, [])

  const deleteComment = useCallback((id: string) => {
    setComments((prev) => prev.filter((c) => c.id !== id))
  }, [])

  const commentsFor = useCallback(
    (activityId: string) =>
      comments
        .filter((c) => c.activityId === activityId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [comments],
  )

  const addTask = useCallback((t: Omit<Task, 'id' | 'createdAt'>) => {
    setTasks((prev) => [
      { ...t, id: `t${Date.now()}`, createdAt: new Date().toISOString().slice(0, 10) },
      ...prev,
    ])
  }, [])

  const updateTask = useCallback((id: string, patch: Partial<Task>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }, [])

  const updateUser = useCallback((id: string, patch: Partial<User>) => {
    setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  }, [])

  const setRolePermission = useCallback(
    (role: Role, key: keyof PermissionSet, value: never) => {
      setRolePermissions((prev) => ({ ...prev, [role]: { ...prev[role], [key]: value } }))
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

  const addQuote = useCallback((q: Omit<Quote, 'id' | 'number' | 'createdAt'>) => {
    const id = `q${Date.now()}`
    setQuotes((prev) => {
      const next = String(prev.length + 12).padStart(3, '0')
      return [
        {
          ...q,
          id,
          number: `COT-2026-${next}`,
          createdAt: new Date().toISOString().slice(0, 10),
        },
        ...prev,
      ]
    })
    return id
  }, [])

  const updateQuote = useCallback((id: string, patch: Partial<Quote>) => {
    setQuotes((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)))
  }, [])

  const deleteQuote = useCallback((id: string) => {
    setQuotes((prev) => prev.filter((q) => q.id !== id))
  }, [])

  const setQuoteStatus = useCallback((id: string, status: QuoteStatus) => {
    const today = new Date().toISOString().slice(0, 10)
    setQuotes((prev) =>
      prev.map((q) =>
        q.id === id
          ? {
              ...q,
              status,
              sentAt: status === 'Enviada' ? today : q.sentAt,
              decidedAt: status === 'Aceptada' || status === 'Rechazada' ? today : q.decidedAt,
            }
          : q,
      ),
    )
  }, [])

  const quotesForDeal = useCallback(
    (dealId: string) => quotes.filter((q) => q.dealId === dealId),
    [quotes],
  )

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
      comments,
      addComment,
      updateComment,
      deleteComment,
      commentsFor,
      tasks,
      customFields,
      products,
      quotes,
      addQuote,
      updateQuote,
      deleteQuote,
      setQuoteStatus,
      quotesForDeal,
      rolePermissions,
      currentUser,
      logout,
      addActivity,
      addNote,
      addMeeting,
      addCall,
      importTimeline,
      deleteActivity,
      addTask,
      addContact,
      setRecordOwner,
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
      updateTask,
      moveDeal,
      updateUser,
      setRolePermission,
      addCustomField,
      updateCustomField,
      deleteCustomField,
      setCustomValue,
      fieldsFor,
      valuesFor,
      objectLabel,
      userById,
    }),
    [
      users, recordOf, fetchRecords, requestRecords, isMissing, listVersion, revisionOf, addAttachment, removeAttachment, associate, dissociate, activities, tasks, customFields,
      comments, addComment, updateComment, deleteComment, commentsFor,
      products, quotes, addQuote, updateQuote, deleteQuote, setQuoteStatus, quotesForDeal,
      rolePermissions, currentUser, logout, addActivity, addNote, addMeeting, addCall, importTimeline, deleteActivity, addTask,
      addContact, setRecordOwner, importContacts, addCompany, importCompanies, addDeal, updateDealFields, importDeals, configLoading, configError, pipelines, stages,
      stagesFor, stageById, pipelineById,
      addPipeline, renamePipelineById, removePipeline, addStage, editStage, moveStage, removeStage,
      updateTask, moveDeal, updateUser, setRolePermission, addCustomField, updateCustomField,
      deleteCustomField, setCustomValue, fieldsFor, valuesFor, objectLabel, userById,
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
