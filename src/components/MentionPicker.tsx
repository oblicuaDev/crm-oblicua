import { useCallback, useState, type KeyboardEvent, type RefObject } from 'react'
import { useCrm } from '../context/CrmContext'
import type { User } from '../types'

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

type Open = { query: string; range: Range; index: number; top: number; left: number }

/**
 * Menciones con @ en un editor contentEditable: al escribir «@» seguido de letras
 * aparece la lista del equipo; flechas y Enter (o clic) eligen a la persona. La
 * mención queda como <span data-mention="<id>">@Nombre</span>; la base notifica
 * a quien se menciona al guardar la actividad.
 */
export function useMentions(editorRef: RefObject<HTMLDivElement | null>, onInserted?: () => void) {
  const { users, currentUser } = useCrm()
  const [open, setOpen] = useState<Open | null>(null)

  const candidates = (query: string): User[] => {
    const q = normalize(query)
    // Cada quien puede mencionarse a sí mismo (recordatorios personales); va al final de la lista.
    return users
      .filter((user) => user.active)
      .filter((user) => !q || normalize(user.name).split(/\s+/).some((word) => word.startsWith(q)) || normalize(user.name).includes(q))
      .sort((a, b) => Number(a.id === currentUser.id) - Number(b.id === currentUser.id))
      .slice(0, 6)
  }

  /** Mira el texto antes del cursor: «@ana» abre (o filtra) la lista. */
  const detect = useCallback(() => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!selection || !selection.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !editorRef.current?.contains(node)) { setOpen(null); return }
    const before = (node.textContent ?? '').slice(0, selection.anchorOffset)
    const match = /(?:^|[\s (])@([^\s @]{0,30})$/u.exec(before)
    if (!match) { setOpen(null); return }
    const range = document.createRange()
    range.setStart(node, selection.anchorOffset - match[1].length - 1)
    range.setEnd(node, selection.anchorOffset)
    const box = range.getBoundingClientRect()
    setOpen((prev) => ({ query: match[1], range, index: prev && prev.query === match[1] ? prev.index : 0,
      top: Math.min(box.bottom + 4, window.innerHeight - 260), left: Math.min(box.left, window.innerWidth - 272) }))
  }, [editorRef])

  function insert(user: User) {
    if (!open) return
    const selection = window.getSelection()
    editorRef.current?.focus()
    selection?.removeAllRanges()
    selection?.addRange(open.range)
    document.execCommand('insertHTML', false, `<span data-mention="${user.id}" contenteditable="false">@${escapeHtml(user.name)}</span>&nbsp;`)
    setOpen(null)
    onInserted?.()
  }

  const list = open ? candidates(open.query) : []

  /** Devuelve true si la tecla la usó la lista (el editor no debe procesarla). */
  function onKeyDown(event: KeyboardEvent) {
    if (!open || !list.length) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setOpen({ ...open, index: (open.index + step + list.length) % list.length })
      return true
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      insert(list[Math.min(open.index, list.length - 1)])
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(null)
      return true
    }
    return false
  }

  const picker = open && list.length > 0 ? (
    <ul role="listbox" aria-label="Mencionar a una persona del equipo" style={{ top: open.top, left: open.left }}
      className="fixed z-[70] w-64 bg-card border border-border-light rounded-lg shadow-lg py-1 max-h-60 overflow-y-auto">
      {list.map((user, index) => (
        <li key={user.id} role="option" aria-selected={index === open.index}>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => insert(user)}
            className={`w-full text-left px-3 py-1.5 ${index === open.index ? 'bg-canvas' : 'hover:bg-canvas'}`}>
            <span className="block text-sm text-navy-700">{user.name}{user.id === currentUser.id && <span className="text-navy-500"> (tú)</span>}</span>
            {(user.jobTitle || user.email) && <span className="block text-xs text-navy-500 truncate">{user.jobTitle || user.email}</span>}
          </button>
        </li>
      ))}
    </ul>
  ) : null

  return { detect, onKeyDown, picker, close: () => setOpen(null) }
}
