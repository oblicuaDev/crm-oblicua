import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { rolePermissions as seedRolePermissions } from '../data/seed'
import { useAuth } from './AuthContext'
import { archiveActivity, createNote, loadActivities, type ActivityTarget } from '../lib/activityRepository'
import {
  archivePipeline, archiveStage, createDeal, createPipeline, createStage, importDeals as importDealRows, loadDealModule,
  renamePipeline, updateDeal, updateStage, type DealImportRow, type DealInput,
} from '../lib/dealRepository'
import { archiveAttachment, loadAttachments, uploadAttachment, type Attachment } from '../lib/attachments'
import { archiveLink, createLink, loadLinks, type AssociableType, type Link } from '../lib/associationRepository'
import { createCompany, importCompanies as importCompanyRows, loadCompanies, updateCompanyOwner, type CompanyImportRow } from '../lib/companyRepository'
import { archiveCustomField, createContact, createCustomField, loadContactModule, loadOrganizationUsers, saveFieldValue, updateContactOwner, importContacts as importContactRows, type ContactImportRow } from '../lib/contactRepository'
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
  contacts: Contact[]
  contactLoading: boolean
  contactError: string
  companies: Company[]
  companyLoading: boolean
  links: Link[]
  attachments: Attachment[]
  attachmentsFor: (type: AssociableType, id: string) => Attachment[]
  attachmentsForActivity: (activityId: string) => Attachment[]
  addAttachment: (type: AssociableType, id: string, file: File) => Promise<Attachment>
  removeAttachment: (attachmentId: string) => Promise<void>
  /** Registros de `targetType` asociados a un registro. */
  relatedTo: (type: AssociableType, id: string, targetType: AssociableType) => string[]
  associate: (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => Promise<void>
  dissociate: (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => Promise<void>
  contactsForContact: (contactId: string) => Contact[]
  companiesForContact: (contactId: string) => Company[]
  contactsForCompany: (companyId: string) => Contact[]
  companyError: string
  deals: Deal[]
  activities: Activity[]
  comments: Comment[]
  tasks: Task[]
  customFields: CustomField[]
  customValues: CustomValues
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
  deleteActivity: (activityId: string) => Promise<void>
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
  dealLoading: boolean
  dealError: string
  pipelines: Pipeline[]
  stages: PipelineStage[]
  stagesFor: (pipelineId: string) => PipelineStage[]
  stageById: (stageId: string) => PipelineStage | undefined
  pipelineById: (pipelineId: string) => Pipeline | undefined
  contactsForDeal: (dealId: string) => Contact[]
  companiesForDeal: (dealId: string) => Company[]
  dealsForContact: (contactId: string) => Deal[]
  dealsForCompany: (companyId: string) => Deal[]
  addPipeline: (name: string, stages: { name: string; outcome: StageOutcome }[]) => Promise<void>
  renamePipelineById: (id: string, name: string) => Promise<void>
  removePipeline: (id: string) => Promise<void>
  addStage: (pipelineId: string, name: string, outcome: StageOutcome) => Promise<void>
  editStage: (id: string, patch: Partial<Pick<PipelineStage, 'name' | 'outcome'>>) => Promise<void>
  moveStage: (id: string, direction: -1 | 1) => Promise<void>
  removeStage: (id: string) => Promise<void>
  search: (query: string) => SearchResult[]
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

export type SearchResult = {
  objectType: ObjectType
  id: string
  title: string
  subtitle: string
  to: string
}

/** Conserva el orden de la lista original. */
function byIds<T extends { id: string }>(records: T[], ids: string[]) {
  const wanted = new Set(ids)
  return records.filter((record) => wanted.has(record.id))
}

const CrmContext = createContext<CrmState | null>(null)

export function CrmProvider({ children }: { children: ReactNode }) {
  const { currentUser: authenticatedUser, organization, logout } = useAuth()
  if (!authenticatedUser) throw new Error('Se requiere una cuenta con empresa activa')
  const currentUser = authenticatedUser
  const currentUserId = currentUser.id
  const [users, setUsers] = useState<User[]>([currentUser])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [contactLoading, setContactLoading] = useState(true)
  const [contactError, setContactError] = useState('')
  const [companies, setCompanies] = useState<Company[]>([])
  const [companyLoading, setCompanyLoading] = useState(true)
  const [companyError, setCompanyError] = useState('')
  const [links, setLinks] = useState<Link[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [dealLoading, setDealLoading] = useState(true)
  const [dealError, setDealError] = useState('')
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

  useEffect(() => {
    if (!organization) return
    let cancelled = false
    void loadContactModule(organization.id).then(({ contacts: loadedContacts, fields, values }) => {
      if (cancelled) return
      setContacts(loadedContacts)
      setCustomFields(fields)
      setCustomValues(values)
      setContactError('')
      const fieldKeys = new Map(fields.map((field) => [field.id, field.key]))
      void loadCompanies(organization.id, fieldKeys).then(({ companies: loadedCompanies, values: companyValues }) => {
        if (cancelled) return
        setCompanies(loadedCompanies)
        setCustomValues((prev) => ({ ...prev, ...companyValues }))
        setCompanyError('')
      }).catch(() => {
        if (!cancelled) setCompanyError('No se pudieron cargar las empresas. Revisa la conexión con Supabase.')
      }).finally(() => { if (!cancelled) setCompanyLoading(false) })
      void loadDealModule(organization.id, fieldKeys).then((module) => {
        if (cancelled) return
        setPipelines(module.pipelines)
        setStages(module.stages)
        setDeals(module.deals)
        setCustomValues((prev) => ({ ...prev, ...module.values }))
        setDealError('')
      }).catch(() => {
        if (!cancelled) setDealError('No se pudieron cargar los negocios. Revisa la conexión con Supabase.')
      }).finally(() => { if (!cancelled) setDealLoading(false) })
      void loadLinks(organization.id).then((loaded) => { if (!cancelled) setLinks(loaded) }).catch(() => undefined)
      void loadAttachments(organization.id).then((loaded) => { if (!cancelled) setAttachments(loaded) }).catch(() => undefined)
      void loadActivities(organization.id).then((loaded) => { if (!cancelled) setActivities(loaded) }).catch(() => undefined)
      void loadOrganizationUsers(organization.id).then((loadedUsers) => { if (!cancelled && loadedUsers.length) setUsers(loadedUsers) }).catch(() => undefined)
    }).catch(() => {
      if (!cancelled) {
        setContactError('No se pudieron cargar los contactos. Revisa la conexión con Supabase.')
        setCompanyLoading(false)
        setDealLoading(false)
      }
    }).finally(() => { if (!cancelled) setContactLoading(false) })
    return () => { cancelled = true }
  }, [organization])
  const touchLastActivity = useCallback((objectType: 'contact' | 'company' | 'deal', id: string, value: string | undefined) => {
    if (objectType === 'contact') setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, lastActivityAt: value } : c)))
    else if (objectType === 'company') setCompanies((prev) => prev.map((c) => (c.id === id ? { ...c, lastActivityAt: value } : c)))
    else setDeals((prev) => prev.map((d) => (d.id === id ? { ...d, lastActivityAt: value } : d)))
  }, [])

  // La base registra actividades al asociar y adjuntar: se recargan para verlas al instante.
  const reloadActivities = useCallback(async () => {
    if (!organization) return
    setActivities(await loadActivities(organization.id))
  }, [organization])

  // Vínculos en ambos sentidos: A↔B se lee igual desde A o desde B.
  const relatedTo = useCallback((type: AssociableType, id: string, targetType: AssociableType) => {
    const ids: string[] = []
    for (const link of links) {
      if (link.aType === type && link.aId === id && link.bType === targetType) ids.push(link.bId)
      else if (link.bType === type && link.bId === id && link.aType === targetType) ids.push(link.aId)
    }
    return ids
  }, [links])

  const associate = useCallback(async (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    if (type === targetType && id === targetId) throw new Error('Un registro no se asocia consigo mismo')
    if (relatedTo(type, id, targetType).includes(targetId)) return
    await createLink(organization.id, currentUserId, type, id, targetType, targetId)
    setLinks((prev) => [...prev, { aType: type, aId: id, bType: targetType, bId: targetId }])
    const now = new Date().toISOString()
    touchLastActivity(type, id, now)
    touchLastActivity(targetType, targetId, now)
    await reloadActivities().catch(() => undefined)
  }, [organization, currentUserId, relatedTo, reloadActivities, touchLastActivity])

  const dissociate = useCallback(async (type: AssociableType, id: string, targetType: AssociableType, targetId: string) => {
    await archiveLink(currentUserId, type, id, targetType, targetId)
    const matches = (link: Link) =>
      (link.aType === type && link.aId === id && link.bType === targetType && link.bId === targetId) ||
      (link.bType === type && link.bId === id && link.aType === targetType && link.aId === targetId)
    setLinks((prev) => prev.filter((link) => !matches(link)))
  }, [currentUserId])

  const attachmentsFor = useCallback((type: AssociableType, id: string) =>
    attachments.filter((a) => a.objectType === type && a.objectId === id), [attachments])

  const attachmentsForActivity = useCallback((activityId: string) =>
    attachments.filter((a) => a.activityId === activityId), [attachments])

  const addAttachment = useCallback(async (type: AssociableType, id: string, file: File) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await uploadAttachment(organization.id, currentUserId, type, id, file)
    setAttachments((prev) => [created, ...prev])
    touchLastActivity(type, id, created.createdAt)
    await reloadActivities().catch(() => undefined)
    return created
  }, [organization, currentUserId, reloadActivities, touchLastActivity])

  const removeAttachment = useCallback(async (attachmentId: string) => {
    await archiveAttachment(attachmentId, currentUserId)
    setAttachments((prev) => prev.filter((a) => a.id !== attachmentId))
  }, [currentUserId])

  const addActivity = useCallback((a: Omit<Activity, 'id' | 'createdAt'>) => {
    setActivities((prev) => [
      { ...a, id: `a${Date.now()}`, createdAt: new Date().toISOString() },
      ...prev,
    ])
  }, [])


  const addNote = useCallback(async (target: ActivityTarget, bodyHtml: string, files: File[] = []) => {
    if (!organization) throw new Error('No hay empresa activa')
    const note = await createNote(organization.id, currentUserId, target, bodyHtml)
    setActivities((prev) => [note, ...prev])
    // Los adjuntos de la nota quedan también en el registro (misma fila, con su nota de origen).
    const failed: string[] = []
    for (const file of files) {
      try {
        const created = await uploadAttachment(organization.id, currentUserId, target.objectType, target.id, file, note.id)
        setAttachments((prev) => [created, ...prev])
      } catch { failed.push(file.name) }
    }
    // Refleja lo que la base ya calculó: la nota es ahora la actividad más reciente.
    touchLastActivity(target.objectType, target.id, note.createdAt)
    return { failed }
  }, [organization, currentUserId, touchLastActivity])

  const deleteActivity = useCallback(async (activityId: string) => {
    const removed = activities.find((a) => a.id === activityId)
    await archiveActivity(activityId, currentUserId)
    setActivities((prev) => prev.filter((a) => a.id !== activityId))
    if (removed && (removed.objectType === 'contact' || removed.objectType === 'company' || removed.objectType === 'deal')) {
      // Recalcula igual que la base: la más reciente de las que quedan.
      const latest = activities
        .filter((a) => a.id !== activityId && a.objectType === removed.objectType && a.objectId === removed.objectId)
        .reduce<string | undefined>((max, a) => (!max || a.createdAt > max ? a.createdAt : max), undefined)
      touchLastActivity(removed.objectType, removed.objectId, latest)
    }
  }, [currentUserId, activities, touchLastActivity])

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
  // del correo): se recargan para reflejarlo sin recargar la página.
  const refreshCompanies = useCallback(async () => {
    if (!organization) return
    const fieldKeys = new Map(customFields.map((field) => [field.id, field.key]))
    const [{ companies: loadedCompanies, values }, loadedLinks] = await Promise.all([
      loadCompanies(organization.id, fieldKeys), loadLinks(organization.id),
    ])
    setCompanies(loadedCompanies)
    setCustomValues((prev) => ({ ...prev, ...values }))
    setLinks(loadedLinks)
    await reloadActivities().catch(() => undefined)
  }, [organization, customFields, reloadActivities])

  const addContact = useCallback(async (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createContact(organization.id, currentUserId, c)
    setContacts((prev) => [created, ...prev])
    await refreshCompanies().catch(() => undefined)
    return created.id
  }, [organization, currentUserId, refreshCompanies])

  // Cambio optimista del propietario; si falla se revierte.
  const setRecordOwner = useCallback(async (objectType: 'contact' | 'company' | 'deal', id: string, ownerId: string) => {
    if (objectType === 'deal') {
      const previous = deals.find((d) => d.id === id)?.ownerId
      setDeals((prev) => prev.map((d) => (d.id === id ? { ...d, ownerId } : d)))
      try { await updateDeal(id, { ownerId }) } catch (cause) {
        if (previous) setDeals((prev) => prev.map((d) => (d.id === id ? { ...d, ownerId: previous } : d)))
        throw cause
      }
      return
    }
    if (objectType === 'contact') {
      const previous = contacts.find((c) => c.id === id)?.ownerId
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, ownerId } : c)))
      try { await updateContactOwner(id, ownerId) } catch (cause) {
        if (previous) setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, ownerId: previous } : c)))
        throw cause
      }
      return
    }
    const previous = companies.find((c) => c.id === id)?.ownerId
    setCompanies((prev) => prev.map((c) => (c.id === id ? { ...c, ownerId } : c)))
    try { await updateCompanyOwner(id, ownerId) } catch (cause) {
      if (previous) setCompanies((prev) => prev.map((c) => (c.id === id ? { ...c, ownerId: previous } : c)))
      throw cause
    }
  }, [contacts, companies, deals])

  const importContacts = useCallback(async (rows: ContactImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importContactRows(organization.id, currentUserId, rows, onProgress)
    await refreshCompanies().catch(() => undefined)
    const keyById = new Map(customFields.filter((f) => f.objectType === 'contact').map((f) => [f.id, f.key]))
    setContacts((prev) => [...created, ...prev])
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
  }, [organization, currentUserId, customFields, refreshCompanies])

  const addCompany = useCallback(async (c: Pick<Company, 'name' | 'domain'>) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createCompany(organization.id, currentUserId, c)
    setCompanies((prev) => [created, ...prev])
    return created.id
  }, [organization, currentUserId])

  const importCompanies = useCallback(async (rows: CompanyImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importCompanyRows(organization.id, currentUserId, rows, onProgress)
    const keyById = new Map(customFields.filter((f) => f.objectType === 'company').map((f) => [f.id, f.key]))
    setCompanies((prev) => [...created, ...prev])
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
  }, [organization, currentUserId, customFields])

  const addDeal = useCallback(async (input: DealInput) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createDeal(organization.id, currentUserId, input)
    setDeals((prev) => [created, ...prev])
    return created.id
  }, [organization, currentUserId])

  // Cambio optimista de cualquier campo base del negocio; si falla se revierte.
  const updateDealFields = useCallback(async (id: string, patch: Partial<DealInput>) => {
    const previous = deals.find((d) => d.id === id)
    if (!previous) return
    setDeals((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))
    try { await updateDeal(id, patch) } catch (cause) {
      setDeals((prev) => prev.map((d) => (d.id === id ? previous : d)))
      throw cause
    }
  }, [deals])

  const moveDeal = useCallback((dealId: string, stageId: string) => {
    const stage = stages.find((item) => item.id === stageId)
    return updateDealFields(dealId, stage ? { stageId, pipelineId: stage.pipelineId } : { stageId })
  }, [stages, updateDealFields])

  const importDeals = useCallback(async (rows: DealImportRow[], onProgress?: (done: number) => void) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await importDealRows(organization.id, currentUserId, rows, onProgress)
    const keyById = new Map(customFields.filter((f) => f.objectType === 'deal').map((f) => [f.id, f.key]))
    setDeals((prev) => [...created, ...prev])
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
  }, [organization, currentUserId, customFields])

  const stagesFor = useCallback((pipelineId: string) =>
    stages.filter((stage) => stage.pipelineId === pipelineId).sort((a, b) => a.position - b.position), [stages])
  const stageById = useCallback((stageId: string) => stages.find((stage) => stage.id === stageId), [stages])
  const pipelineById = useCallback((pipelineId: string) => pipelines.find((pipeline) => pipeline.id === pipelineId), [pipelines])
  const contactsForDeal = useCallback((dealId: string) => byIds(contacts, relatedTo('deal', dealId, 'contact')), [contacts, relatedTo])
  const companiesForDeal = useCallback((dealId: string) => byIds(companies, relatedTo('deal', dealId, 'company')), [companies, relatedTo])
  const dealsForContact = useCallback((contactId: string) => byIds(deals, relatedTo('contact', contactId, 'deal')), [deals, relatedTo])
  const dealsForCompany = useCallback((companyId: string) => byIds(deals, relatedTo('company', companyId, 'deal')), [deals, relatedTo])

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

  const search = useCallback(
    (query: string): SearchResult[] => {
      // Sin acentos ni mayúsculas: "clinica" debe encontrar "Clínica".
      const normalize = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
      const q = normalize(query.trim())
      if (!q) return []

      const contactHits: SearchResult[] = contacts
        .filter((c) =>
          normalize([`${c.firstName} ${c.lastName}`, c.email, c.phone, c.jobTitle].join(' ')).includes(
            q,
          ),
        )
        .map((c) => ({
          objectType: 'contact' as const,
          id: c.id,
          title: `${c.firstName} ${c.lastName}`,
          subtitle: c.email,
          to: `/contacts/${c.id}`,
        }))

      const companyHits: SearchResult[] = companies
        .filter((c) => normalize([c.name, c.domain].join(' ')).includes(q))
        .map((c) => ({
          objectType: 'company' as const,
          id: c.id,
          title: c.name,
          subtitle: c.domain,
          to: `/companies/${c.id}`,
        }))

      const dealHits: SearchResult[] = deals
        .filter((d) => normalize([d.name, stages.find((st) => st.id === d.stageId)?.name ?? ''].join(' ')).includes(q))
        .map((d) => ({
          objectType: 'deal' as const,
          id: d.id,
          title: d.name,
          subtitle: stages.find((st) => st.id === d.stageId)?.name ?? '',
          to: `/deals/${d.id}`,
        }))

      return [...contactHits, ...companyHits, ...dealHits]
    },
    [contacts, companies, deals, stages],
  )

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
    },
    [customFields, organization, currentUserId],
  )

  const fieldsFor = useCallback(
    (objectType: ObjectType) => customFields.filter((f) => f.objectType === objectType),
    [customFields],
  )

  const valuesFor = useCallback(
    (objectType: ObjectType, id: string) => customValues[`${objectType}:${id}`] ?? {},
    [customValues],
  )

  const companiesForContact = useCallback((contactId: string) => byIds(companies, relatedTo('contact', contactId, 'company')), [companies, relatedTo])
  const contactsForCompany = useCallback((companyId: string) => byIds(contacts, relatedTo('company', companyId, 'contact')), [contacts, relatedTo])
  const contactsForContact = useCallback((contactId: string) => byIds(contacts, relatedTo('contact', contactId, 'contact')), [contacts, relatedTo])

  const userById = useCallback((id: string) => users.find((u) => u.id === id), [users])

  const objectLabel = useCallback(
    (type: ObjectType, id: string) => {
      if (type === 'contact') {
        const c = contacts.find((x) => x.id === id)
        return c ? `${c.firstName} ${c.lastName}` : '—'
      }
      if (type === 'company') return companies.find((x) => x.id === id)?.name ?? '—'
      return deals.find((x) => x.id === id)?.name ?? '—'
    },
    [contacts, companies, deals],
  )

  const value = useMemo<CrmState>(
    () => ({
      users,
      contacts,
      contactLoading,
      contactError,
      companies,
      companyLoading,
      companyError,
      links,
      attachments,
      attachmentsFor,
      attachmentsForActivity,
      addAttachment,
      removeAttachment,
      relatedTo,
      associate,
      dissociate,
      contactsForContact,
      companiesForContact,
      contactsForCompany,
      deals,
      activities,
      comments,
      addComment,
      updateComment,
      deleteComment,
      commentsFor,
      tasks,
      customFields,
      customValues,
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
      dealLoading,
      dealError,
      pipelines,
      stages,
      stagesFor,
      stageById,
      pipelineById,
      contactsForDeal,
      companiesForDeal,
      dealsForContact,
      dealsForCompany,
      addPipeline,
      renamePipelineById,
      removePipeline,
      addStage,
      editStage,
      moveStage,
      removeStage,
      search,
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
      users, contacts, contactLoading, contactError, companies, companyLoading, companyError, links, attachments, attachmentsFor, attachmentsForActivity, addAttachment, removeAttachment, relatedTo, associate, dissociate, contactsForContact, companiesForContact, contactsForCompany, deals, activities, tasks, customFields, customValues,
      comments, addComment, updateComment, deleteComment, commentsFor,
      products, quotes, addQuote, updateQuote, deleteQuote, setQuoteStatus, quotesForDeal,
      rolePermissions, currentUser, logout, addActivity, addNote, deleteActivity, addTask,
      addContact, setRecordOwner, importContacts, addCompany, importCompanies, addDeal, updateDealFields, importDeals, dealLoading, dealError, pipelines, stages,
      stagesFor, stageById, pipelineById, contactsForDeal, companiesForDeal, dealsForContact, dealsForCompany,
      addPipeline, renamePipelineById, removePipeline, addStage, editStage, moveStage, removeStage, search,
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
