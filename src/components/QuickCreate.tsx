import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Button, Input, Label, Modal, Select, Textarea } from './ui'
import { DEAL_STAGES, type DealStage, type ObjectType } from '../types'

type CreateType = ObjectType | 'task' | 'quote'

const typeLabels: Record<CreateType, string> = {
  contact: 'Contacto',
  company: 'Empresa',
  deal: 'Negocio',
  quote: 'Cotización',
  task: 'Tarea',
}

export default function QuickCreate() {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [creating, setCreating] = useState<CreateType | null>(null)

  return (
    <>
      <div className="relative">
        <button
          onClick={() => setMenuOpen((v) => !v)}
          title="Crear registro"
          className="w-9 h-9 rounded-md border border-border-light bg-white text-navy-700 hover:bg-canvas flex items-center justify-center"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
        </button>
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
            <div className="absolute left-0 top-11 z-20 w-48 bg-white border border-border-light rounded-lg shadow-lg py-1">
              <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-navy-500">
                Crear
              </p>
              {(Object.keys(typeLabels) as CreateType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setMenuOpen(false)
                    // La cotización tiene su propio editor por pasos.
                    if (t === 'quote') navigate('/quotes/new')
                    else setCreating(t)
                  }}
                  className="w-full text-left px-3 py-2 text-sm text-navy-700 hover:bg-canvas"
                >
                  {typeLabels[t]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {creating === 'contact' && <ContactForm onClose={() => setCreating(null)} />}
      {creating === 'company' && <CompanyForm onClose={() => setCreating(null)} />}
      {creating === 'deal' && <DealForm onClose={() => setCreating(null)} />}
      {creating === 'task' && <TaskForm onClose={() => setCreating(null)} />}
    </>
  )
}

function ContactForm({ onClose }: { onClose: () => void }) {
  const { addContact, companies, users, currentUser } = useCrm()
  const navigate = useNavigate()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [ownerId, setOwnerId] = useState(currentUser.id)

  return (
    <Modal open title="Crear contacto" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Nombre</Label>
            <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
          <div>
            <Label>Apellido</Label>
            <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
        </div>
        <div>
          <Label>Correo</Label>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Teléfono</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Cargo</Label>
            <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Empresa</Label>
            <Select
              value={companyId}
              onChange={setCompanyId}
              options={[
                { value: '', label: 'Sin empresa' },
                ...companies.map((c) => ({ value: c.id, label: c.name })),
              ]}
              className="w-full"
            />
          </div>
          <div>
            <Label>Propietario</Label>
            <Select
              value={ownerId}
              onChange={setOwnerId}
              options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
              className="w-full"
            />
          </div>
        </div>
        <FormActions
          onClose={onClose}
          disabled={!firstName.trim() || !lastName.trim()}
          onSubmit={() => {
            const id = addContact({
              firstName: firstName.trim(),
              lastName: lastName.trim(),
              email: email.trim(),
              phone: phone.trim(),
              jobTitle: jobTitle.trim(),
              companyId: companyId || undefined,
              ownerId,
              lifecycleStage: 'Lead',
              leadStatus: 'Nuevo',
            })
            onClose()
            navigate(`/contacts/${id}`)
          }}
        />
      </div>
    </Modal>
  )
}

function CompanyForm({ onClose }: { onClose: () => void }) {
  const { addCompany, users, currentUser } = useCrm()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [domain, setDomain] = useState('')
  const [industry, setIndustry] = useState('')
  const [city, setCity] = useState('')
  const [phone, setPhone] = useState('')
  const [employees, setEmployees] = useState('')
  const [ownerId, setOwnerId] = useState(currentUser.id)

  return (
    <Modal open title="Crear empresa" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label>Nombre de la empresa</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Dominio</Label>
            <Input value={domain} onChange={(e) => setDomain(e.target.value)} />
          </div>
          <div>
            <Label>Industria</Label>
            <Input value={industry} onChange={(e) => setIndustry(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label>Ciudad</Label>
            <Input value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <Label>Teléfono</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Empleados</Label>
            <Input type="number" value={employees} onChange={(e) => setEmployees(e.target.value)} />
          </div>
        </div>
        <div>
          <Label>Propietario</Label>
          <Select
            value={ownerId}
            onChange={setOwnerId}
            options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
            className="w-full"
          />
        </div>
        <FormActions
          onClose={onClose}
          disabled={!name.trim()}
          onSubmit={() => {
            const id = addCompany({
              name: name.trim(),
              domain: domain.trim(),
              industry: industry.trim() || 'Sin definir',
              city: city.trim(),
              phone: phone.trim(),
              employees: Number(employees) || 0,
              ownerId,
              lifecycleStage: 'Lead',
            })
            onClose()
            navigate(`/companies/${id}`)
          }}
        />
      </div>
    </Modal>
  )
}

function DealForm({ onClose }: { onClose: () => void }) {
  const { addDeal, companies, users, currentUser } = useCrm()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [stage, setStage] = useState<DealStage>('Exploración')
  const [closeDate, setCloseDate] = useState('2026-09-30')
  const [companyId, setCompanyId] = useState('')
  const [priority, setPriority] = useState<'Baja' | 'Media' | 'Alta'>('Media')
  const [ownerId, setOwnerId] = useState(currentUser.id)

  return (
    <Modal open title="Crear negocio" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label>Nombre del negocio</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Valor (COP)</Label>
            <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label>Fecha de cierre</Label>
            <Input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Etapa</Label>
            <Select
              value={stage}
              onChange={(v) => setStage(v as DealStage)}
              options={DEAL_STAGES.map((s) => ({ value: s, label: s }))}
              className="w-full"
            />
          </div>
          <div>
            <Label>Prioridad</Label>
            <Select
              value={priority}
              onChange={(v) => setPriority(v as 'Baja' | 'Media' | 'Alta')}
              options={['Baja', 'Media', 'Alta'].map((p) => ({ value: p, label: p }))}
              className="w-full"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Empresa</Label>
            <Select
              value={companyId}
              onChange={setCompanyId}
              options={[
                { value: '', label: 'Sin empresa' },
                ...companies.map((c) => ({ value: c.id, label: c.name })),
              ]}
              className="w-full"
            />
          </div>
          <div>
            <Label>Propietario</Label>
            <Select
              value={ownerId}
              onChange={setOwnerId}
              options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
              className="w-full"
            />
          </div>
        </div>
        <FormActions
          onClose={onClose}
          disabled={!name.trim()}
          onSubmit={() => {
            const id = addDeal({
              name: name.trim(),
              amount: Number(amount) || 0,
              stage,
              closeDate,
              ownerId,
              companyId: companyId || undefined,
              contactIds: [],
              priority,
            })
            onClose()
            navigate(`/deals/${id}`)
          }}
        />
      </div>
    </Modal>
  )
}

function TaskForm({ onClose }: { onClose: () => void }) {
  const { addTask, users, currentUser, contacts, companies, deals } = useCrm()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('2026-08-23')
  const [assigneeId, setAssigneeId] = useState(currentUser.id)
  const [priority, setPriority] = useState<'Baja' | 'Media' | 'Alta'>('Media')
  const [objectType, setObjectType] = useState<'none' | ObjectType>('none')
  const [objectId, setObjectId] = useState('')
  const [notes, setNotes] = useState('')

  const objectOptions =
    objectType === 'contact'
      ? contacts.map((c) => ({ value: c.id, label: `${c.firstName} ${c.lastName}` }))
      : objectType === 'company'
        ? companies.map((c) => ({ value: c.id, label: c.name }))
        : objectType === 'deal'
          ? deals.map((d) => ({ value: d.id, label: d.name }))
          : []

  return (
    <Modal open title="Crear tarea" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label>Título</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Fecha de caducidad</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div>
            <Label>Prioridad</Label>
            <Select
              value={priority}
              onChange={(v) => setPriority(v as 'Baja' | 'Media' | 'Alta')}
              options={['Baja', 'Media', 'Alta'].map((p) => ({ value: p, label: p }))}
              className="w-full"
            />
          </div>
        </div>
        <div>
          <Label>Usuario responsable</Label>
          <Select
            value={assigneeId}
            onChange={setAssigneeId}
            options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
            className="w-full"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Tipo de objeto</Label>
            <Select
              value={objectType}
              onChange={(v) => {
                setObjectType(v as 'none' | ObjectType)
                setObjectId('')
              }}
              options={[
                { value: 'none', label: 'Sin relación' },
                { value: 'contact', label: 'Contacto' },
                { value: 'company', label: 'Empresa' },
                { value: 'deal', label: 'Negocio' },
              ]}
              className="w-full"
            />
          </div>
          {objectType !== 'none' && (
            <div>
              <Label>Registro relacionado</Label>
              <Select
                value={objectId}
                onChange={setObjectId}
                options={[{ value: '', label: 'Selecciona…' }, ...objectOptions]}
                className="w-full"
              />
            </div>
          )}
        </div>
        <div>
          <Label>Notas</Label>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <FormActions
          onClose={onClose}
          disabled={!title.trim()}
          onSubmit={() => {
            addTask({
              title: title.trim(),
              dueDate,
              status: 'Pendiente',
              priority,
              assigneeId,
              objectType: objectType === 'none' ? undefined : objectType,
              objectId: objectType === 'none' ? undefined : objectId || undefined,
              notes: notes.trim() || undefined,
            })
            onClose()
            navigate('/tasks')
          }}
        />
      </div>
    </Modal>
  )
}

function FormActions({
  onClose,
  onSubmit,
  disabled,
}: {
  onClose: () => void
  onSubmit: () => void
  disabled: boolean
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button onClick={onClose}>Cancelar</Button>
      <Button variant="primary" onClick={onSubmit} disabled={disabled}>
        Crear
      </Button>
    </div>
  )
}
