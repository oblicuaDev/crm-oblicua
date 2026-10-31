export type ObjectType = 'contact' | 'company' | 'deal'

/** `association` y `attachment` las registra la base al asociar o adjuntar. */
export type ActivityType = 'note' | 'call' | 'meeting' | 'email' | 'whatsapp' | 'association' | 'attachment'

export type Role = 'admin' | 'manager' | 'sales'

/** Alcance de un permiso: sin acceso, solo registros propios, o todos. */
export type ScopeLevel = 'none' | 'own' | 'all'

/** Permisos granulares para un tipo de objeto (contacto, empresa, negocio). */
export type ObjectPermission = {
  viewScope:   ScopeLevel
  canCreate:   boolean
  editScope:   ScopeLevel
  deleteScope: ScopeLevel
}

export type User = {
  id: string
  name: string
  initials: string
  email: string
  role: Role
  active: boolean
  phone?: string
  jobTitle?: string
}

export type PermissionSet = Record<ObjectType, ObjectPermission> & {
  canManageTeam: boolean
  canExport: boolean
}

export type Contact = {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  jobTitle: string
  companyId?: string
  ownerId: string
  lifecycleStage: LifecycleStage
  leadStatus: LeadStatus
  createdAt: string
  /** La mantiene la base al crear o archivar actividades. */
  lastActivityAt?: string
  lastContacted?: string
  city?: string
}

export type LifecycleStage =
  | 'Suscriptor'
  | 'Lead'
  | 'Lead calificado por ventas'
  | 'Oportunidad'
  | 'Cliente'

export type LeadStatus = 'Nuevo' | 'En proceso' | 'Conectado' | 'Abierto' | 'Sin interés'

/** Empresa comercial (cliente o prospecto). Los demás atributos son campos personalizados. */
export type Company = {
  id: string
  name: string
  /** Dominio web normalizado, p. ej. «acme.com». */
  domain: string
  ownerId: string
  createdAt: string
  /** La mantiene la base al crear o archivar actividades. */
  lastActivityAt?: string
}

/** Proceso de venta configurable por cuenta (p. ej. «Ventas», «Renovaciones»). */
export type Pipeline = {
  id: string
  name: string
  position: number
}

/** Resultado de una etapa: en curso, cierre ganado o cierre perdido. */
export type StageOutcome = 'open' | 'won' | 'lost'

export type PipelineStage = {
  id: string
  pipelineId: string
  name: string
  position: number
  outcome: StageOutcome
}

export type Deal = {
  id: string
  name: string
  /** Valor entero en la moneda de la cuenta (COP). */
  amount: number
  pipelineId: string
  stageId: string
  ownerId: string
  createdAt: string
  /** La mantiene la base al crear o archivar actividades. */
  lastActivityAt?: string
}

export type Activity = {
  id: string
  type: ActivityType
  objectType: ObjectType
  objectId: string
  authorId: string
  createdAt: string
  body: string
  /** call / meeting metadata */
  outcome?: string
  durationMin?: number
  subject?: string
  direction?: 'entrante' | 'saliente'
  /** El cuerpo es HTML saneado (texto enriquecido). */
  html?: boolean
  /** Registro o adjunto relacionado (actividades de asociación y adjunto). */
  relatedType?: 'contact' | 'company' | 'deal' | 'attachment'
  relatedId?: string
  /** Reuniones: título, fecha y hora de la reunión y contactos que participaron. */
  title?: string
  occurredAt?: string
  participantIds?: string[]
  /** Llamadas y WhatsApp: entrante o saliente (el contacto va en participantIds). */
  callDirection?: 'inbound' | 'outbound'
}

export type QuoteStatus = 'Borrador' | 'Enviada' | 'Aceptada' | 'Rechazada' | 'Vencida'

export const QUOTE_STATUSES: QuoteStatus[] = [
  'Borrador',
  'Enviada',
  'Aceptada',
  'Rechazada',
  'Vencida',
]

/** Catálogo de productos y servicios de la cuenta, usado en facturas y cotizaciones. */
export type Product = {
  id: string
  name: string
  /** Código o referencia interna. */
  code?: string
  description?: string
  /** Precio unitario antes de IVA (COP). */
  unitPrice: number
  unit: string
  /** IVA sugerido para las líneas, en porcentaje. */
  taxRate: number
  /** Inactivo: no se ofrece en documentos nuevos. */
  active: boolean
}

/** Estados fijos para todas las cuentas. */
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled'

/** Con los nombres de HubSpot: una emitida pendiente de pago está «Abierto». */
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Borrador',
  issued: 'Abierto',
  paid: 'Pagado',
  cancelled: 'Anulado',
}

export type InvoiceItem = {
  productId?: string
  name: string
  description?: string
  unit?: string
  quantity: number
  unitPrice: number
  discountPct: number
  taxRate: number
}

/** Datos de la factura que pueden ir en su documento junto al número y las fechas. */
export type DocumentField = 'client_document' | 'client_contact_info' | 'seller_name' | 'point_of_sale' | 'owner' | 'deal'

/** Factura registrada en el CRM (la emisión fiscal ocurre fuera). */
export type Invoice = {
  id: string
  number: string
  status: InvoiceStatus
  /** Fechas AAAA-MM-DD. */
  issueDate: string
  dueDate?: string
  paidOn?: string
  /** Asesor comercial (informes y comisiones). */
  ownerId: string
  contactId?: string
  companyId?: string
  dealId?: string
  /** Comentarios de la factura. */
  notes?: string
  /** Datos tal como se capturaron al facturar (como en HubSpot). */
  clientDocument?: string
  clientContactInfo?: string
  sellerName?: string
  pointOfSale?: string
  /** Sede (punto de venta); `pointOfSale` guarda su nombre tal como se facturó. */
  locationId?: string
  /** Método de pago acordado al crear la factura. */
  paymentMethodId?: string
  /** Método con que se pagó (al registrar el pago). */
  paidMethodId?: string
  /** Ajuste preestablecido con que se presenta; sin valor, el predeterminado. */
  presetId?: string
  /** Datos propios de su documento; sin valor usa los del ajuste. */
  documentFields?: DocumentField[]
  /** Los calcula la base a partir de las líneas. */
  subtotal: number
  discountTotal: number
  taxTotal: number
  total: number
  createdBy: string
  createdAt: string
  items: InvoiceItem[]
}

export type QuoteLineItem = {
  id: string
  productId?: string
  name: string
  description?: string
  quantity: number
  unitPrice: number
  /** Descuento porcentual aplicado a la línea. */
  discountPct: number
}

export type Quote = {
  id: string
  number: string
  title: string
  dealId: string
  contactId?: string
  companyId?: string
  ownerId: string
  status: QuoteStatus
  createdAt: string
  expiresAt: string
  lineItems: QuoteLineItem[]
  /** IVA aplicado al subtotal, en porcentaje. */
  taxPct: number
  terms?: string
  notes?: string
  sentAt?: string
  decidedAt?: string
}

export function lineTotal(item: QuoteLineItem) {
  return item.quantity * item.unitPrice * (1 - item.discountPct / 100)
}

export function quoteTotals(quote: Pick<Quote, 'lineItems' | 'taxPct'>) {
  const subtotal = quote.lineItems.reduce((sum, i) => sum + lineTotal(i), 0)
  const listTotal = quote.lineItems.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)
  const discount = listTotal - subtotal
  const tax = subtotal * (quote.taxPct / 100)
  return { listTotal, discount, subtotal, tax, total: subtotal + tax }
}

export type FieldType = 'text' | 'textarea' | 'number' | 'digits' | 'date' | 'select' | 'checkbox' | 'file'

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texto de una línea',
  textarea: 'Texto multilínea',
  number: 'Número',
  digits: 'Solo dígitos (documentos, códigos)',
  date: 'Fecha',
  select: 'Lista desplegable',
  checkbox: 'Casilla de verificación',
  file: 'Archivos adjuntos',
}

export type CustomField = {
  id: string
  objectType: ObjectType
  label: string
  key: string
  type: FieldType
  options?: string[]
  required: boolean
  description?: string
  createdAt: string
  /** Sin grupo se muestra en «Información clave». */
  groupId?: string
  /** Campo y valores visibles solo para superadministrador y administradores (la base lo exige). */
  adminOnly?: boolean
}

/** Grupo de campos personalizados: una caja de la columna izquierda de la ficha. */
export type CustomFieldGroup = {
  id: string
  objectType: ObjectType
  name: string
  position: number
}

/** Valores de campos personalizados: `${objectType}:${recordId}` -> { fieldKey: valor } */
export type CustomValues = Record<string, Record<string, string>>

/** Comentario de un usuario sobre una actividad registrada. */
export type Comment = {
  id: string
  activityId: string
  authorId: string
  body: string
  createdAt: string
}

/** Estados fijos para todas las cuentas: «Por hacer» y «Terminada». */
export type TaskStatus = 'todo' | 'done'

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { todo: 'Por hacer', done: 'Terminada' }

/** Tipo de tarea configurable por cuenta; los tipos base traen `systemKey`. */
export type TaskType = {
  id: string
  name: string
  systemKey?: 'call' | 'email' | 'meeting'
  position: number
}

/** Responsable de una tarea: cada uno marca su parte. */
export type TaskAssignee = {
  userId: string
  isCompleted: boolean
  completedAt?: string
}

export type Task = {
  id: string
  title: string
  description?: string
  typeId: string
  status: TaskStatus
  /** 0–100, lo calcula la base a partir de los responsables. */
  progress: number
  dueAt?: string
  completedAt?: string
  createdBy: string
  createdAt: string
  assignees: TaskAssignee[]
  /** Registros asociados (para mostrarlos en la lista sin otra consulta). */
  contactIds: string[]
  companyIds: string[]
  dealIds: string[]
}
