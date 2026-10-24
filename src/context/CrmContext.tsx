import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  activities as seedActivities,
  comments as seedComments,
  companies as seedCompanies,
  contacts as seedContacts,
  customFields as seedCustomFields,
  customValues as seedCustomValues,
  deals as seedDeals,
  products as seedProducts,
  quotes as seedQuotes,
  rolePermissions as seedRolePermissions,
  tasks as seedTasks,
  users as seedUsers,
} from '../data/seed'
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
  companies: Company[]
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
  isAuthenticated: boolean
  login: (email: string) => void
  logout: () => void
  /* mutations */
  addActivity: (a: Omit<Activity, 'id' | 'createdAt'>) => void
  addComment: (activityId: string, body: string) => void
  updateComment: (id: string, body: string) => void
  deleteComment: (id: string) => void
  commentsFor: (activityId: string) => Comment[]
  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => void
  addContact: (c: Omit<Contact, 'id' | 'createdAt'>) => string
  addCompany: (c: Omit<Company, 'id' | 'createdAt'>) => string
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
  addCustomField: (f: Omit<CustomField, 'id' | 'createdAt'>) => void
  updateCustomField: (id: string, patch: Partial<CustomField>) => void
  deleteCustomField: (id: string) => void
  setCustomValue: (objectType: ObjectType, id: string, key: string, value: string) => void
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
  const [users, setUsers] = useState<User[]>(seedUsers)
  const [contacts, setContacts] = useState<Contact[]>(seedContacts)
  const [companies, setCompanies] = useState<Company[]>(seedCompanies)
  const [deals, setDeals] = useState<Deal[]>(seedDeals)
  const [activities, setActivities] = useState<Activity[]>(seedActivities)
  const [comments, setComments] = useState<Comment[]>(seedComments)
  const [tasks, setTasks] = useState<Task[]>(seedTasks)
  const [products] = useState<Product[]>(seedProducts)
  const [quotes, setQuotes] = useState<Quote[]>(seedQuotes)
  const [customFields, setCustomFields] = useState<CustomField[]>(seedCustomFields)
  const [customValues, setCustomValues] = useState<CustomValues>(seedCustomValues)
  const [rolePermissions, setRolePermissions] =
    useState<Record<Role, PermissionSet>>(seedRolePermissions)
  // Sesión solo para el demo: se guarda en sessionStorage para sobrevivir recargas.
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => sessionStorage.getItem('crm-auth') === '1',
  )
  const [currentUserId, setCurrentUserId] = useState(
    () => sessionStorage.getItem('crm-user') ?? 'u1',
  )

  const currentUser = users.find((u) => u.id === currentUserId) ?? users[0]

  const login = useCallback(
    (email: string) => {
      const match = users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
      if (match) {
        setCurrentUserId(match.id)
        sessionStorage.setItem('crm-user', match.id)
      }
      setIsAuthenticated(true)
      sessionStorage.setItem('crm-auth', '1')
    },
    [users],
  )

  const logout = useCallback(() => {
    setIsAuthenticated(false)
    sessionStorage.removeItem('crm-auth')
  }, [])

  const addActivity = useCallback((a: Omit<Activity, 'id' | 'createdAt'>) => {
    setActivities((prev) => [
      { ...a, id: `a${Date.now()}`, createdAt: new Date().toISOString() },
      ...prev,
    ])
  }, [])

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

  const addContact = useCallback((c: Omit<Contact, 'id' | 'createdAt'>) => {
    const id = `c${Date.now()}`
    setContacts((prev) => [
      { ...c, id, createdAt: new Date().toISOString().slice(0, 10) },
      ...prev,
    ])
    return id
  }, [])

  const addCompany = useCallback((c: Omit<Company, 'id' | 'createdAt'>) => {
    const id = `co${Date.now()}`
    setCompanies((prev) => [
      { ...c, id, createdAt: new Date().toISOString().slice(0, 10) },
      ...prev,
    ])
    return id
  }, [])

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
        .filter((c) => normalize([c.name, c.domain, c.industry, c.city].join(' ')).includes(q))
        .map((c) => ({
          objectType: 'company' as const,
          id: c.id,
          title: c.name,
          subtitle: `${c.industry} · ${c.city}`,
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

  const addCustomField = useCallback((f: Omit<CustomField, 'id' | 'createdAt'>) => {
    setCustomFields((prev) => [
      ...prev,
      { ...f, id: `f${Date.now()}`, createdAt: new Date().toISOString().slice(0, 10) },
    ])
  }, [])

  const updateCustomField = useCallback((id: string, patch: Partial<CustomField>) => {
    setCustomFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const deleteCustomField = useCallback((id: string) => {
    setCustomFields((prev) => prev.filter((f) => f.id !== id))
  }, [])

  const setCustomValue = useCallback(
    (objectType: ObjectType, id: string, key: string, value: string) => {
      const recordKey = `${objectType}:${id}`
      setCustomValues((prev) => ({
        ...prev,
        [recordKey]: { ...(prev[recordKey] ?? {}), [key]: value },
      }))
    },
    [],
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
      companies,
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
      isAuthenticated,
      login,
      logout,
      addActivity,
      addTask,
      addContact,
      addCompany,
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
      users, contacts, companies, deals, activities, tasks, customFields, customValues,
      comments, addComment, updateComment, deleteComment, commentsFor,
      products, quotes, addQuote, updateQuote, deleteQuote, setQuoteStatus, quotesForDeal,
      rolePermissions, currentUser, isAuthenticated, login, logout, addActivity, addTask,
      addContact, addCompany, addDeal, search,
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
