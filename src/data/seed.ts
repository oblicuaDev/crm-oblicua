import type {
  Activity,
  Comment,
  Company,
  Contact,
  CustomField,
  CustomValues,
  Deal,
  PermissionSet,
  Product,
  Quote,
  Role,
  Task,
  User,
} from '../types'

export const users: User[] = [
  { id: 'u1', name: 'Nestor Goyes', initials: 'NG', email: 'nestor@oblicua.co', role: 'admin', active: true, jobTitle: 'Director comercial', phone: '+57 (310) 1112233' },
  { id: 'u2', name: 'Angelica Chavez', initials: 'AC', email: 'angelica@oblicua.co', role: 'manager', active: true, jobTitle: 'Gerente de cuentas', phone: '+57 (310) 4455667' },
  { id: 'u3', name: 'Mario Forero', initials: 'MF', email: 'mario@oblicua.co', role: 'sales', active: true, jobTitle: 'Ejecutivo comercial', phone: '+57 (320) 7788990' },
  { id: 'u4', name: 'Rocio Quintero', initials: 'RQ', email: 'rocio@oblicua.co', role: 'sales', active: false, jobTitle: 'Ejecutiva comercial', phone: '+57 (314) 2233445' },
]

export const rolePermissions: Record<Role, PermissionSet> = {
  admin: { contact: 'delete', company: 'delete', deal: 'delete', canManageTeam: true, canExport: true },
  manager: { contact: 'edit', company: 'edit', deal: 'delete', canManageTeam: false, canExport: true },
  sales: { contact: 'edit', company: 'view', deal: 'edit', canManageTeam: false, canExport: false },
}

export const companies: Company[] = [
  { id: 'co1', name: 'Sucroal S.A.', domain: 'sucroal.com.co', industry: 'Manufactura', phone: '+57 (2) 6912000', city: 'Palmira', employees: 850, ownerId: 'u1', lifecycleStage: 'Cliente', createdAt: '2026-05-12' },
  { id: 'co2', name: 'Clínica Longevidad', domain: 'clinicalongevidad.co', industry: 'Salud', phone: '+57 (601) 7451200', city: 'Bogotá', employees: 45, ownerId: 'u1', lifecycleStage: 'Oportunidad', createdAt: '2026-07-02' },
  { id: 'co3', name: 'INPERPLAS', domain: 'inperplas.com', industry: 'Plásticos', phone: '+57 (4) 4441122', city: 'Medellín', employees: 120, ownerId: 'u2', lifecycleStage: 'Lead calificado por ventas', createdAt: '2026-06-18' },
  { id: 'co4', name: 'Papelería Cartagena', domain: 'papeleriacartagena.co', industry: 'Retail', phone: '+57 (5) 6601199', city: 'Cartagena', employees: 30, ownerId: 'u3', lifecycleStage: 'Cliente', createdAt: '2026-03-25' },
  { id: 'co5', name: 'Medio de Contención Producciones', domain: 'mediodecontencion.com', industry: 'Medios', phone: '+57 (601) 3320088', city: 'Bogotá', employees: 18, ownerId: 'u2', lifecycleStage: 'Lead', createdAt: '2026-08-01' },
]

export const contacts: Contact[] = [
  { id: 'c1', firstName: 'Paola', lastName: 'Parra', email: 'doctorapaolaparra@gmail.com', phone: '+57 (310) 5566778', jobTitle: 'Directora médica', companyId: 'co2', ownerId: 'u1', lifecycleStage: 'Lead calificado por ventas', leadStatus: 'En proceso', createdAt: '2026-08-21', lastContacted: '2026-08-21', city: 'Bogotá' },
  { id: 'c2', firstName: 'Nubia', lastName: 'Velasquez', email: 'nubia.velasquez@sucroal.com.co', phone: '+57 (310) 7778404', jobTitle: 'Jefe de compras', companyId: 'co1', ownerId: 'u1', lifecycleStage: 'Cliente', leadStatus: 'Conectado', createdAt: '2026-08-20', lastContacted: '2026-08-19', city: 'Palmira' },
  { id: 'c3', firstName: 'Carlos Yecid', lastName: 'Rivera', email: 'carlos.rivera@inperplas.com', phone: '+57 (320) 6935012', jobTitle: 'Gerente de operaciones', companyId: 'co3', ownerId: 'u2', lifecycleStage: 'Oportunidad', leadStatus: 'Abierto', createdAt: '2026-08-20', lastContacted: '2026-08-18', city: 'Medellín' },
  { id: 'c4', firstName: 'Daniel', lastName: 'Valencia', email: 'daniel.valencia@papeleriacartagena.co', phone: '+57 (312) 4541124', jobTitle: 'Coordinador TI', companyId: 'co4', ownerId: 'u3', lifecycleStage: 'Lead', leadStatus: 'Nuevo', createdAt: '2026-08-19', city: 'Cartagena' },
  { id: 'c5', firstName: 'Hector', lastName: 'Ulloque', email: 'hector@mediodecontencion.com', phone: '+57 (314) 2513079', jobTitle: 'Productor ejecutivo', companyId: 'co5', ownerId: 'u2', lifecycleStage: 'Lead', leadStatus: 'En proceso', createdAt: '2026-08-19', lastContacted: '2026-08-21', city: 'Bogotá' },
  { id: 'c6', firstName: 'Maria Camila', lastName: 'Gutierrez', email: 'mcamila@sucroal.com.co', phone: '+57 (314) 5127322', jobTitle: 'Analista de mercadeo', companyId: 'co1', ownerId: 'u1', lifecycleStage: 'Cliente', leadStatus: 'Conectado', createdAt: '2026-08-18', lastContacted: '2026-08-20', city: 'Palmira' },
  { id: 'c7', firstName: 'Alejandro', lastName: 'Castro', email: 'alejandro@papeleriacartagena.co', phone: '+57 (310) 2548625', jobTitle: 'Gerente general', companyId: 'co4', ownerId: 'u3', lifecycleStage: 'Cliente', leadStatus: 'Conectado', createdAt: '2026-08-15', lastContacted: '2026-08-22', city: 'Cartagena' },
  { id: 'c8', firstName: 'Rocio', lastName: 'Quintero', email: 'rocio.q@inperplas.com', phone: '+57 (315) 9087766', jobTitle: 'Directora administrativa', companyId: 'co3', ownerId: 'u2', lifecycleStage: 'Lead calificado por ventas', leadStatus: 'Sin interés', createdAt: '2026-08-10', city: 'Medellín' },
]

export const deals: Deal[] = [
  { id: 'd1', name: 'Nuevo sitio web Sucroal', amount: 11500000, stage: 'Bloqueado', closeDate: '2026-09-30', ownerId: 'u1', companyId: 'co1', contactIds: ['c2', 'c6'], createdAt: '2026-06-01', priority: 'Alta' },
  { id: 'd2', name: 'Clínica Longevidad - Portal de pacientes', amount: 13500000, stage: 'Presentación programada', closeDate: '2026-09-15', ownerId: 'u1', companyId: 'co2', contactIds: ['c1'], createdAt: '2026-07-05', priority: 'Alta' },
  { id: 'd3', name: 'INPERPLAS - Control de inventarios', amount: 18200000, stage: 'Exploración', closeDate: '2026-10-20', ownerId: 'u2', companyId: 'co3', contactIds: ['c3', 'c8'], createdAt: '2026-06-20', priority: 'Media' },
  { id: 'd4', name: 'Papelería Cartagena - Funciones adicionales', amount: 4725000, stage: 'En seguimiento', closeDate: '2026-09-05', ownerId: 'u3', companyId: 'co4', contactIds: ['c7', 'c4'], createdAt: '2026-08-01', priority: 'Media' },
  { id: 'd5', name: 'Medio de Contención - Acompañamiento IA', amount: 9800000, stage: 'En seguimiento', closeDate: '2026-10-01', ownerId: 'u2', companyId: 'co5', contactIds: ['c5'], createdAt: '2026-08-05', priority: 'Alta' },
  { id: 'd6', name: 'Sucroal - Mantenimiento anual', amount: 32000000, stage: 'Cierre ganado', closeDate: '2026-08-10', ownerId: 'u1', companyId: 'co1', contactIds: ['c2'], createdAt: '2026-05-15', priority: 'Alta' },
  { id: 'd7', name: 'Papelería Cartagena - Migración ERP', amount: 6400000, stage: 'Cierre perdido', closeDate: '2026-07-28', ownerId: 'u3', companyId: 'co4', contactIds: ['c7'], createdAt: '2026-05-30', priority: 'Baja' },
  { id: 'd8', name: 'Clínica Longevidad - App móvil', amount: 21000000, stage: 'Exploración', closeDate: '2026-11-15', ownerId: 'u1', companyId: 'co2', contactIds: ['c1'], createdAt: '2026-08-12', priority: 'Media' },
]

export const activities: Activity[] = [
  { id: 'a1', type: 'email', objectType: 'contact', objectId: 'c1', authorId: 'u1', createdAt: '2026-08-21T18:36:00', subject: 'Re: Portal de pacientes', body: 'Le comparto la propuesta ajustada con el alcance de la fase 1 y los tiempos estimados.', direction: 'saliente' },
  { id: 'a2', type: 'call', objectType: 'contact', objectId: 'c1', authorId: 'u1', createdAt: '2026-08-20T10:15:00', outcome: 'Conectado', durationMin: 18, body: 'Revisamos requerimientos del portal. Confirma presentación para la próxima semana.' },
  { id: 'a3', type: 'note', objectType: 'contact', objectId: 'c1', authorId: 'u2', createdAt: '2026-08-18T09:00:00', body: 'La doctora prefiere reuniones en la mañana. Decisor final es el comité médico.' },
  { id: 'a4', type: 'meeting', objectType: 'deal', objectId: 'd2', authorId: 'u1', createdAt: '2026-08-22T15:00:00', subject: 'Demo portal de pacientes', durationMin: 45, body: 'Demo del portal con el equipo médico. Asistieron 4 personas.' },
  { id: 'a5', type: 'whatsapp', objectType: 'contact', objectId: 'c5', authorId: 'u2', createdAt: '2026-08-21T21:33:00', body: '¿Qué tal miércoles en la mañana o bien tarde para agendar?', direction: 'saliente' },
  { id: 'a6', type: 'email', objectType: 'contact', objectId: 'c5', authorId: 'u2', createdAt: '2026-08-19T08:54:00', subject: 'Acompañamientos Pedagógicos con IA', body: 'Gracias Nestor. Ando fuera descansando con la familia y vuelvo el lunes.', direction: 'entrante' },
  { id: 'a7', type: 'note', objectType: 'company', objectId: 'co1', authorId: 'u1', createdAt: '2026-08-15T11:20:00', body: 'Cuenta estratégica. Renovación de mantenimiento cada agosto.' },
  { id: 'a8', type: 'call', objectType: 'deal', objectId: 'd1', authorId: 'u1', createdAt: '2026-08-14T16:00:00', outcome: 'Buzón de voz', durationMin: 1, body: 'Sin respuesta, se deja mensaje.' },
  { id: 'a9', type: 'meeting', objectType: 'company', objectId: 'co3', authorId: 'u2', createdAt: '2026-08-12T09:30:00', subject: 'Levantamiento de procesos', durationMin: 90, body: 'Recorrido por planta y levantamiento del proceso de inventarios.' },
  { id: 'a10', type: 'email', objectType: 'deal', objectId: 'd4', authorId: 'u3', createdAt: '2026-08-22T10:05:00', subject: 'Cotización funciones adicionales', body: 'Adjunto la cotización de las funciones adicionales solicitadas para agosto.', direction: 'saliente' },
]

export const tasks: Task[] = [
  { id: 't1', title: 'Enviar propuesta ajustada a Clínica Longevidad', dueDate: '2026-08-24', status: 'Pendiente', priority: 'Alta', assigneeId: 'u1', objectType: 'deal', objectId: 'd2', createdAt: '2026-08-21', notes: 'Incluir alcance fase 2 como opcional.' },
  { id: 't2', title: 'Llamar a Carlos Rivera para confirmar visita', dueDate: '2026-08-23', status: 'Pendiente', priority: 'Alta', assigneeId: 'u2', objectType: 'contact', objectId: 'c3', createdAt: '2026-08-20' },
  { id: 't3', title: 'Actualizar datos de la cuenta Sucroal', dueDate: '2026-08-28', status: 'En progreso', priority: 'Media', assigneeId: 'u1', objectType: 'company', objectId: 'co1', createdAt: '2026-08-18' },
  { id: 't4', title: 'Preparar demo para Papelería Cartagena', dueDate: '2026-08-26', status: 'Pendiente', priority: 'Media', assigneeId: 'u3', objectType: 'deal', objectId: 'd4', createdAt: '2026-08-19' },
  { id: 't5', title: 'Seguimiento a Hector Ulloque', dueDate: '2026-08-22', status: 'Pendiente', priority: 'Alta', assigneeId: 'u2', objectType: 'contact', objectId: 'c5', createdAt: '2026-08-15' },
  { id: 't6', title: 'Cerrar acta de mantenimiento anual', dueDate: '2026-08-15', status: 'Completada', priority: 'Media', assigneeId: 'u1', objectType: 'deal', objectId: 'd6', createdAt: '2026-08-05' },
  { id: 't7', title: 'Revisar requerimientos de app móvil', dueDate: '2026-09-02', status: 'Pendiente', priority: 'Baja', assigneeId: 'u1', objectType: 'deal', objectId: 'd8', createdAt: '2026-08-12' },
]

export const customFields: CustomField[] = [
  { id: 'f1', objectType: 'contact', label: 'Canal de origen', key: 'canal_origen', type: 'select', options: ['Referido', 'Sitio web', 'LinkedIn', 'Evento', 'Llamada en frío'], required: false, description: 'Cómo llegó el contacto a Oblicua.', createdAt: '2026-06-01' },
  { id: 'f2', objectType: 'contact', label: 'Acepta WhatsApp', key: 'acepta_whatsapp', type: 'checkbox', required: false, createdAt: '2026-06-10' },
  { id: 'f3', objectType: 'company', label: 'NIT', key: 'nit', type: 'text', required: true, description: 'Número de identificación tributaria.', createdAt: '2026-05-20' },
  { id: 'f4', objectType: 'company', label: 'Facturación anual (COP)', key: 'facturacion_anual', type: 'number', required: false, createdAt: '2026-06-15' },
  { id: 'f5', objectType: 'deal', label: 'Tipo de contrato', key: 'tipo_contrato', type: 'select', options: ['Proyecto cerrado', 'Bolsa de horas', 'Retainer mensual'], required: false, createdAt: '2026-07-01' },
  { id: 'f6', objectType: 'deal', label: 'Fecha de kickoff', key: 'fecha_kickoff', type: 'date', required: false, createdAt: '2026-07-12' },
]

export const customValues: CustomValues = {
  'contact:c1': { canal_origen: 'Referido', acepta_whatsapp: 'true' },
  'contact:c2': { canal_origen: 'Evento', acepta_whatsapp: 'false' },
  'contact:c5': { canal_origen: 'LinkedIn', acepta_whatsapp: 'true' },
  'company:co1': { nit: '890.303.093-4', facturacion_anual: '48000000000' },
  'company:co2': { nit: '901.221.887-1', facturacion_anual: '6200000000' },
  'deal:d2': { tipo_contrato: 'Proyecto cerrado', fecha_kickoff: '2026-09-22' },
  'deal:d4': { tipo_contrato: 'Bolsa de horas' },
}

export const products: Product[] = [
  { id: 'p1', name: 'Diseño UX/UI', description: 'Diseño de interfaz y experiencia por pantalla.', unitPrice: 850000, unit: 'pantalla', active: true },
  { id: 'p2', name: 'Desarrollo frontend', description: 'Implementación de interfaz en React.', unitPrice: 180000, unit: 'hora', active: true },
  { id: 'p3', name: 'Desarrollo backend', description: 'API, integraciones y base de datos.', unitPrice: 200000, unit: 'hora', active: true },
  { id: 'p4', name: 'Agente IA a la medida', description: 'Diseño e implementación de agente conversacional.', unitPrice: 12000000, unit: 'proyecto', active: true },
  { id: 'p5', name: 'Soporte mensual', description: 'Mesa de ayuda y mantenimiento correctivo.', unitPrice: 2400000, unit: 'mes', active: true },
  { id: 'p6', name: 'Capacitación al equipo', description: 'Sesión de formación para usuarios finales.', unitPrice: 1200000, unit: 'sesión', active: true },
  { id: 'p7', name: 'Hosting y monitoreo', description: 'Infraestructura administrada.', unitPrice: 950000, unit: 'mes', active: false },
]

export const quotes: Quote[] = [
  {
    id: 'q1',
    number: 'COT-2026-014',
    title: 'Portal de pacientes — Fase 1',
    dealId: 'd2',
    contactId: 'c1',
    companyId: 'co2',
    ownerId: 'u1',
    status: 'Enviada',
    createdAt: '2026-08-18',
    expiresAt: '2026-09-18',
    sentAt: '2026-08-21',
    taxPct: 19,
    terms: 'Anticipo del 50% para iniciar. Saldo contra entrega de la fase 1.',
    notes: 'Incluye dos rondas de ajustes por pantalla.',
    lineItems: [
      { id: 'li1', productId: 'p1', name: 'Diseño UX/UI', description: '8 pantallas del portal.', quantity: 8, unitPrice: 850000, discountPct: 0 },
      { id: 'li2', productId: 'p2', name: 'Desarrollo frontend', quantity: 30, unitPrice: 180000, discountPct: 10 },
      { id: 'li3', productId: 'p3', name: 'Desarrollo backend', quantity: 20, unitPrice: 200000, discountPct: 0 },
    ],
  },
  {
    id: 'q2',
    number: 'COT-2026-011',
    title: 'Funciones adicionales agosto',
    dealId: 'd4',
    contactId: 'c7',
    companyId: 'co4',
    ownerId: 'u3',
    status: 'Aceptada',
    createdAt: '2026-08-02',
    expiresAt: '2026-09-02',
    sentAt: '2026-08-03',
    decidedAt: '2026-08-09',
    taxPct: 19,
    terms: 'Pago a 30 días contra factura.',
    lineItems: [
      { id: 'li4', productId: 'p2', name: 'Desarrollo frontend', quantity: 15, unitPrice: 180000, discountPct: 0 },
      { id: 'li5', productId: 'p6', name: 'Capacitación al equipo', quantity: 1, unitPrice: 1200000, discountPct: 0 },
    ],
  },
  {
    id: 'q3',
    number: 'COT-2026-016',
    title: 'Acompañamiento IA — propuesta inicial',
    dealId: 'd5',
    contactId: 'c5',
    companyId: 'co5',
    ownerId: 'u2',
    status: 'Borrador',
    createdAt: '2026-08-20',
    expiresAt: '2026-09-20',
    taxPct: 19,
    lineItems: [
      { id: 'li6', productId: 'p4', name: 'Agente IA a la medida', quantity: 1, unitPrice: 12000000, discountPct: 5 },
      { id: 'li7', productId: 'p5', name: 'Soporte mensual', quantity: 3, unitPrice: 2400000, discountPct: 0 },
    ],
  },
]

export const comments: Comment[] = [
  { id: 'cm1', activityId: 'a2', authorId: 'u2', body: 'Ojo: el comité médico se reúne los martes, conviene agendar la presentación después de esa fecha.', createdAt: '2026-08-20T14:02:00' },
  { id: 'cm2', activityId: 'a2', authorId: 'u1', body: 'Buen punto, ya lo dejé para el miércoles siguiente.', createdAt: '2026-08-20T15:20:00' },
  { id: 'cm3', activityId: 'a1', authorId: 'u2', body: '¿Le adjuntaste el cronograma de la fase 2 o solo el de la fase 1?', createdAt: '2026-08-22T09:10:00' },
  { id: 'cm4', activityId: 'a9', authorId: 'u1', body: 'Confirmar con planta si podemos repetir el recorrido con el equipo técnico.', createdAt: '2026-08-13T08:45:00' },
]
