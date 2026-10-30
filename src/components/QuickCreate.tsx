import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ObjectType } from '../types'
import NewContactDrawer from './NewContactDrawer'
import NewCompanyDrawer from './NewCompanyDrawer'
import NewDealDrawer from './NewDealDrawer'
import TaskFormDrawer from './tasks/TaskFormDrawer'
import { Menu, MenuItem } from './ui'
import { PlusIcon } from './icons'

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
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="Crear registro"
          aria-label="Crear registro"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="w-9 h-9 rounded-full border border-header-text/30 bg-transparent text-header-text hover:bg-header-hover flex items-center justify-center"
        >
          <PlusIcon strokeWidth="2" />
        </button>
        <Menu open={menuOpen} onClose={() => setMenuOpen(false)} className="left-0 top-11 w-48">
          <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-navy-500">
            Crear
          </p>
          {(Object.keys(typeLabels) as CreateType[]).map((t) => (
            <MenuItem
              key={t}
              onClick={() => {
                setMenuOpen(false)
                // La cotización tiene su propio editor por pasos.
                if (t === 'quote') navigate('/quotes/new')
                else setCreating(t)
              }}
            >
              {typeLabels[t]}
            </MenuItem>
          ))}
        </Menu>
      </div>

      {creating === 'contact' && <NewContactDrawer open onClose={() => setCreating(null)} />}
      {creating === 'company' && <NewCompanyDrawer open onClose={() => setCreating(null)} />}
      {creating === 'deal' && <NewDealDrawer open onClose={() => setCreating(null)} />}
      {creating === 'task' && <TaskFormDrawer open onClose={() => setCreating(null)} />}
    </>
  )
}
