import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGlobalSearch } from '../hooks/useRecordData'
import type { ObjectType } from '../types'
import { Avatar } from './ui'

const typeLabels: Record<ObjectType, string> = {
  contact: 'Contactos',
  company: 'Empresas',
  deal: 'Negocios',
}

export default function GlobalSearch() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = 'global-search-results'

  const { hits: results, loading } = useGlobalSearch(query, 5)

  // Atajo "/" para enfocar el buscador, como en HubSpot.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (e.key === '/' && !typing) {
        e.preventDefault()
        inputRef.current?.focus()
      }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function go(index: number) {
    const hit = results[index]
    if (!hit) return
    navigate(hit.to)
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const grouped = useMemo(() => {
    const groups: { type: ObjectType; items: typeof results }[] = []
    for (const type of ['contact', 'company', 'deal'] as ObjectType[]) {
      const items = results.filter((r) => r.objectType === type)
      if (items.length) groups.push({ type, items })
    }
    return groups
  }, [results])

  return (
    <div className="relative min-w-0 flex-1 max-w-96">
      <div className="flex items-center gap-2 bg-transparent border border-header-text/25 rounded-full px-4 py-1.5 hover:border-header-text/40 focus-within:border-header-text/60">
        <SearchIcon className="w-4 h-4 text-header-text/60 shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
            setHighlight(0)
          }}
          onFocus={() => setOpen(true)}
          role="combobox"
          aria-label="Buscar en todo el CRM"
          aria-autocomplete="list"
          aria-expanded={open && Boolean(query.trim())}
          aria-controls={listId}
          aria-activedescendant={open && results[highlight] ? `${listId}-${highlight}` : undefined}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setHighlight((h) => Math.min(h + 1, results.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHighlight((h) => Math.max(h - 1, 0))
            } else if (e.key === 'Enter') {
              go(highlight)
            }
          }}
          placeholder="Buscar en todo el CRM"
          className="flex-1 min-w-0 bg-transparent text-sm text-header-text placeholder:text-header-text/50 focus:outline-none"
        />
        {!query && (
          <kbd className="hidden sm:inline-block text-[10px] text-header-text/60 border border-header-text/25 rounded px-1.5 py-0.5 bg-transparent">
            /
          </kbd>
        )}
      </div>

      {open && query.trim() && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div id={listId} role="listbox" aria-label="Resultados de búsqueda" className="absolute left-0 right-0 top-11 z-20 bg-card border border-border-light rounded-lg shadow-lg py-1 max-h-96 overflow-y-auto">
            {results.length === 0 && loading ? (
              <p className="px-3 py-4 text-sm text-navy-500 text-center">Buscando…</p>
            ) : results.length === 0 ? (
              <p className="px-3 py-4 text-sm text-navy-500 text-center">
                Sin resultados para «{query}»
              </p>
            ) : (
              grouped.map((group) => (
                <div key={group.type} role="group" aria-label={typeLabels[group.type]}>
                  <p aria-hidden="true" className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-navy-500">
                    {typeLabels[group.type]}
                  </p>
                  {group.items.map((r) => {
                    const index = results.indexOf(r)
                    return (
                      <button
                        key={`${r.objectType}-${r.id}`}
                        id={`${listId}-${index}`}
                        role="option"
                        aria-selected={highlight === index}
                        tabIndex={-1}
                        type="button"
                        onMouseEnter={() => setHighlight(index)}
                        onClick={() => go(index)}
                        className={`w-full text-left flex items-center gap-2 px-3 py-2 ${
                          highlight === index ? 'bg-canvas' : ''
                        }`}
                      >
                        <Avatar initials={r.title.slice(0, 2).toUpperCase()} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm text-navy-700 truncate">{r.title}</p>
                          <p className="text-xs text-navy-500 truncate">{r.subtitle}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

function SearchIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3-3" strokeLinecap="round" />
    </svg>
  )
}
