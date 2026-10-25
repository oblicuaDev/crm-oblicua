import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Button, Input, Label, Modal, Select, Textarea } from './ui'
import type { ObjectType } from '../types'
import NewContactDrawer from './NewContactDrawer'
import NewCompanyDrawer from './NewCompanyDrawer'
import NewDealDrawer from './NewDealDrawer'
import { useRecordSearch } from '../hooks/useRecordData'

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
          className="w-9 h-9 rounded-full border border-white/50 bg-transparent text-white hover:bg-chrome-dark flex items-center justify-center"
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

      {creating === 'contact' && <NewContactDrawer open onClose={() => setCreating(null)} />}
      {creating === 'company' && <NewCompanyDrawer open onClose={() => setCreating(null)} />}
      {creating === 'deal' && <NewDealDrawer open onClose={() => setCreating(null)} />}
      {creating === 'task' && <TaskForm onClose={() => setCreating(null)} />}
    </>
  )
}

function TaskForm({ onClose }: { onClose: () => void }) {
  const { addTask, users, currentUser } = useCrm()
  // Prototipo: opciones de los primeros 200 por nombre (los registros ya no se cargan todos).
  const contacts = useRecordSearch('contact', '', 200).records
  const companies = useRecordSearch('company', '', 200).records
  const deals = useRecordSearch('deal', '', 200).records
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
