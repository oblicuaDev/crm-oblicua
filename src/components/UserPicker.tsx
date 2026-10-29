import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { User } from '../types'

const normalize = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Selector de usuario con búsqueda; escala a cuentas con muchos usuarios. */
export default function UserPicker({
  users,
  value,
  onChange,
  disabled = false,
  className = '',
  inline = false,
  placeholder = 'Elegir usuario',
}: {
  users: User[]
  value: string
  onChange: (userId: string) => void
  disabled?: boolean
  className?: string
  /** Edición en línea: se ve como texto y muestra el control al pasar el mouse. */
  inline?: boolean
  /** Texto del botón cuando no hay usuario elegido (p. ej. para agregar uno a una lista). */
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [position, setPosition] = useState({ top: 0, left: 0, width: 260, maxHeight: 320 })
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const selected = users.find((user) => user.id === value)

  const results = useMemo(() => {
    const q = normalize(query.trim())
    if (!q) return users
    return users.filter((user) => normalize(`${user.name} ${user.email} ${user.jobTitle ?? ''}`).includes(q))
  }, [users, query])

  // Posición fija calculada desde el botón: así una tabla con overflow no recorta el panel.
  // El panel se dibuja en <body> (portal): dentro de un Drawer, su `translate` haría que
  // `position: fixed` se midiera desde el Drawer y la lista quedaría fuera de la pantalla.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    const width = Math.max(rect.width, 260)
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const openUp = spaceBelow < 220 && rect.top > spaceBelow
    const maxHeight = Math.min(320, openUp ? rect.top - 8 : spaceBelow)
    setPosition({
      left: Math.min(rect.left, window.innerWidth - width - 8),
      top: openUp ? rect.top - maxHeight - 4 : rect.bottom + 4,
      width,
      maxHeight,
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    function close(event: MouseEvent) {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false)
    }
    function onScroll(event: Event) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', () => setOpen(false), { once: true })
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  function choose(userId: string) {
    setOpen(false)
    setQuery('')
    if (userId !== value) onChange(userId)
    buttonRef.current?.focus()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={(event) => { event.stopPropagation(); setOpen((v) => !v); setHighlight(0) }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`group flex items-center justify-between gap-2 rounded-md py-1.5 text-sm text-navy-700 text-left disabled:opacity-60 ${inline ? `border ${open ? 'border-link-500 bg-white' : 'border-transparent hover:border-border-light hover:bg-white'} px-2 -mx-2 transition-colors` : 'bg-white border border-border-light px-2.5 hover:border-border'} ${className}`}
      >
        <span className={`truncate ${!value ? 'text-navy-500' : ''}`}>{selected?.name ?? (value ? 'Usuario no disponible' : placeholder)}</span>
        <span className={`text-navy-500 text-xs ${inline && !open ? 'opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100' : ''}`}>▾</span>
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          onClick={(event) => event.stopPropagation()}
          style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }}
          className="fixed z-[55] flex flex-col bg-white border border-border-light rounded-lg shadow-lg overflow-hidden"
        >
          <div className="p-2 border-b border-border-light">
            <div className="flex items-center gap-2 border border-border-light rounded-full px-3 py-1.5 focus-within:border-link-500">
              <input
                autoFocus
                value={query}
                onChange={(event) => { setQuery(event.target.value); setHighlight(0) }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') { event.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)) }
                  else if (event.key === 'ArrowUp') { event.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)) }
                  else if (event.key === 'Enter' && results[highlight]) { event.preventDefault(); choose(results[highlight].id) }
                  // Escape cierra solo la lista, no el Drawer que la contiene.
                  else if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); buttonRef.current?.focus() }
                }}
                placeholder="Buscar"
                aria-label="Buscar usuario"
                className="flex-1 min-w-0 text-sm text-navy-700 placeholder:text-navy-500 focus:outline-none"
              />
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4 text-navy-500 shrink-0">
                <circle cx="11" cy="11" r="7" /><path d="m20 20-3-3" strokeLinecap="round" />
              </svg>
            </div>
          </div>
          <ul role="listbox" className="overflow-y-auto py-1">
            {results.length === 0 && <li className="px-3 py-3 text-sm text-navy-500">Sin resultados</li>}
            {results.map((user, index) => (
              <li
                key={user.id}
                role="option"
                aria-selected={user.id === value}
                onMouseEnter={() => setHighlight(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(user.id)}
                className={`px-3 py-2 cursor-pointer ${index === highlight ? 'bg-canvas' : ''} ${user.id === value ? 'border-l-2 border-link-500' : 'border-l-2 border-transparent'}`}
              >
                <p className="text-sm text-navy-700 truncate">{user.name}</p>
                {(user.email || user.jobTitle) && <p className="text-xs text-navy-500 truncate">{user.email || user.jobTitle}</p>}
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </>
  )
}
