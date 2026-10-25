import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { rolePermissions as seedRolePermissions } from '../data/seed'
import { useAuth } from './AuthContext'
import { archiveActivity, createNote, loadActivities, type ActivityTarget } from '../lib/activityRepository'
import { createCompany, importCompanies as importCompanyRows, loadCompanies, loadContactCompanies, updateCompanyOwner, type CompanyImportRow, type ContactCompanyLink } from '../lib/companyRepository'
import { archiveCustomField, createContact, createCustomField, loadContactModule, loadOrganizationUsers, saveFieldValue, updateContactOwner, importContacts as importContactRows, type ContactImportRow } from '../lib/contactRepository'
import type {
  Activity,
  Comment,
  Company,
  Contact,
  CustomField,
  CustomValues,
  Deal,
  DealStage,
  ObjectType,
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
  contactCompanyLinks: ContactCompanyLink[]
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
  addNote: (target: ActivityTarget, bodyHtml: string) => Promise<void>
  deleteActivity: (activityId: string) => Promise<void>
  addComment: (activityId: string, body: string) => void
  updateComment: (id: string, body: string) => void
  deleteComment: (id: string) => void
  commentsFor: (activityId: string) => Comment[]
  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => void
  addContact: (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => Promise<string>
  setRecordOwner: (objectType: 'contact' | 'company', id: string, ownerId: string) => Promise<void>
  importContacts: (rows: ContactImportRow[], onProgress?: (done: number) => void) => Promise<number>
  addCompany: (c: Pick<Company, 'name' | 'domain'>) => Promise<string>
  importCompanies: (rows: CompanyImportRow[], onProgress?: (done: number) => void) => Promise<number>
  addDeal: (d: Omit<Deal, 'id' | 'createdAt'>) => string
  search: (query: string) => SearchResult[]
  updateTask: (id: string, patch: Partial<Task>) => void
  moveDeal: (dealId: string, stage: DealStage) => void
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
  const [contactCompanyLinks, setContactCompanyLinks] = useState<ContactCompanyLink[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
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
      void loadContactCompanies(organization.id).then((links) => { if (!cancelled) setContactCompanyLinks(links) }).catch(() => undefined)
      void loadActivities(organization.id).then((loaded) => { if (!cancelled) setActivities(loaded) }).catch(() => undefined)
      void loadOrganizationUsers(organization.id).then((loadedUsers) => { if (!cancelled && loadedUsers.length) setUsers(loadedUsers) }).catch(() => undefined)
    }).catch(() => {
      if (!cancelled) {
        setContactError('No se pudieron cargar los contactos. Revisa la conexión con Supabase.')
        setCompanyLoading(false)
      }
    }).finally(() => { if (!cancelled) setContactLoading(false) })
    return () => { cancelled = true }
  }, [organization])
  const addActivity = useCallback((a: Omit<Activity, 'id' | 'createdAt'>) => {
    setActivities((prev) => [
      { ...a, id: `a${Date.now()}`, createdAt: new Date().toISOString() },
      ...prev,
    ])
  }, [])

  const touchLastActivity = useCallback((objectType: 'contact' | 'company', id: string, value: string | undefined) => {
    if (objectType === 'contact') setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, lastActivityAt: value } : c)))
    else setCompanies((prev) => prev.map((c) => (c.id === id ? { ...c, lastActivityAt: value } : c)))
  }, [])

  const addNote = useCallback(async (target: ActivityTarget, bodyHtml: string) => {
    if (!organization) throw new Error('No hay empresa activa')
    const note = await createNote(organization.id, currentUserId, target, bodyHtml)
    setActivities((prev) => [note, ...prev])
    // Refleja lo que la base ya calculó: la nota es ahora la actividad más reciente.
    touchLastActivity(target.objectType, target.id, note.createdAt)
  }, [organization, currentUserId, touchLastActivity])

  const deleteActivity = useCallback(async (activityId: string) => {
    const removed = activities.find((a) => a.id === activityId)
    await archiveActivity(activityId, currentUserId)
    setActivities((prev) => prev.filter((a) => a.id !== activityId))
    if (removed && (removed.objectType === 'contact' || removed.objectType === 'company')) {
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

  const moveDeal = useCallback((dealId: string, stage: DealStage) => {
    setDeals((prev) => prev.map((d) => (d.id === dealId ? { ...d, stage } : d)))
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
    const [{ companies: loadedCompanies, values }, links] = await Promise.all([
      loadCompanies(organization.id, fieldKeys), loadContactCompanies(organization.id),
    ])
    setCompanies(loadedCompanies)
    setCustomValues((prev) => ({ ...prev, ...values }))
    setContactCompanyLinks(links)
  }, [organization, customFields])

  const addContact = useCallback(async (c: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>) => {
    if (!organization) throw new Error('No hay empresa activa')
    const created = await createContact(organization.id, currentUserId, c)
    setContacts((prev) => [created, ...prev])
    await refreshCompanies().catch(() => undefined)
    return created.id
  }, [organization, currentUserId, refreshCompanies])

  // Cambio optimista del propietario; si falla se revierte.
  const setRecordOwner = useCallback(async (objectType: 'contact' | 'company', id: string, ownerId: string) => {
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
  }, [contacts, companies])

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

  const addDeal = useCallback((d: Omit<Deal, 'id' | 'createdAt'>) => {
    const id = `d${Date.now()}`
    setDeals((prev) => [{ ...d, id, createdAt: new Date().toISOString().slice(0, 10) }, ...prev])
    return id
  }, [])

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
        .filter((d) => normalize([d.name, d.stage].join(' ')).includes(q))
        .map((d) => ({
          objectType: 'deal' as const,
          id: d.id,
          title: d.name,
          subtitle: d.stage,
          to: `/deals/${d.id}`,
        }))

      return [...contactHits, ...companyHits, ...dealHits]
    },
    [contacts, companies, deals],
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
    if (f.objectType === 'contact' || f.objectType === 'company') {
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
    if (field?.objectType === 'contact' || field?.objectType === 'company') await archiveCustomField(id, currentUserId)
    setCustomFields((prev) => prev.filter((f) => f.id !== id))
  }, [customFields, currentUserId])

  const setCustomValue = useCallback(
    async (objectType: ObjectType, id: string, key: string, value: string) => {
      if (objectType === 'contact' || objectType === 'company') {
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

  const companiesForContact = useCallback((contactId: string) => {
    const ids = new Set(contactCompanyLinks.filter((link) => link.contactId === contactId).map((link) => link.companyId))
    return companies.filter((company) => ids.has(company.id))
  }, [contactCompanyLinks, companies])

  const contactsForCompany = useCallback((companyId: string) => {
    const ids = new Set(contactCompanyLinks.filter((link) => link.companyId === companyId).map((link) => link.contactId))
    return contacts.filter((contact) => ids.has(contact.id))
  }, [contactCompanyLinks, contacts])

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
      contactCompanyLinks,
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
      users, contacts, contactLoading, contactError, companies, companyLoading, companyError, contactCompanyLinks, companiesForContact, contactsForCompany, deals, activities, tasks, customFields, customValues,
      comments, addComment, updateComment, deleteComment, commentsFor,
      products, quotes, addQuote, updateQuote, deleteQuote, setQuoteStatus, quotesForDeal,
      rolePermissions, currentUser, logout, addActivity, addNote, deleteActivity, addTask,
      addContact, setRecordOwner, importContacts, addCompany, importCompanies, addDeal, search,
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
