import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ObjectType } from '../types'
import NewContactDrawer from './NewContactDrawer'
import NewCompanyDrawer from './NewCompanyDrawer'
import NewDealDrawer from './NewDealDrawer'
import TaskFormDrawer from './tasks/TaskFormDrawer'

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
          onClick={() => setMenuOpen((v) => !v)}
          title="Crear registro"
          className="w-9 h-9 rounded-full border border-header-text/30 bg-transparent text-header-text hover:bg-header-hover flex items-center justify-center"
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
      {creating === 'task' && <TaskFormDrawer open onClose={() => setCreating(null)} />}
    </>
  )
}
