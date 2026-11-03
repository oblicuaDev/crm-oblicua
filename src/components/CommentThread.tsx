import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { Avatar, Button, Textarea } from './ui'
import { formatDateTime } from '../lib/format'
import type { Comment } from '../types'

/**
 * Comentarios del equipo bajo una actividad de la cronología. Los datos y las
 * acciones vienen de useActivityComments (una consulta para toda la cronología).
 */
export default function CommentThread({ comments, onAdd, onEdit, onRemove }: {
  comments: Comment[]
  onAdd: (body: string) => Promise<void>
  onEdit: (id: string, body: string) => Promise<void>
  onRemove: (id: string) => Promise<void>
}) {
  const { currentUser, userById } = useCrm()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true)
    try { await action(); return true }
    catch { toast.error(failure); return false }
    finally { setBusy(false) }
  }

  async function submit() {
    if (!draft.trim() || busy) return
    if (await run(() => onAdd(draft.trim()), 'No se pudo guardar el comentario')) setDraft('')
  }

  async function saveEdit(id: string) {
    if (!editDraft.trim() || busy) return
    if (await run(() => onEdit(id, editDraft.trim()), 'No se pudo editar el comentario')) setEditingId(null)
  }

  return (
    <div className="mt-3 pt-2 border-t border-border-light">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-xs text-link-500 hover:text-link-600 font-medium">
        {comments.length === 0 ? 'Comentar' : `${comments.length} ${comments.length === 1 ? 'comentario' : 'comentarios'}`}
        <span aria-hidden="true" className="ml-1 text-navy-500">{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {comments.map((c) => {
            const author = userById(c.authorId)
            const isMine = c.authorId === currentUser.id
            const isEditing = editingId === c.id
            return (
              <div key={c.id} className="flex gap-2">
                <Avatar initials={author?.initials ?? '??'} size="sm" />
                <div className="flex-1 min-w-0 bg-canvas border border-border-light rounded-md px-2.5 py-2">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-xs font-medium text-navy-700">{author?.name ?? 'Usuario no disponible'}</span>
                    <span className="text-[11px] text-navy-500">{formatDateTime(c.createdAt)}</span>
                    {isMine && !isEditing && (
                      <span className="ml-auto flex gap-2">
                        <button type="button" onClick={() => { setEditingId(c.id); setEditDraft(c.body) }} className="text-[11px] text-navy-500 hover:text-link-600">Editar</button>
                        <button type="button" disabled={busy} onClick={() => { void run(() => onRemove(c.id), 'No se pudo eliminar el comentario') }}
                          className="text-[11px] text-navy-500 hover:text-danger-500">Eliminar</button>
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <div className="space-y-2">
                      <Textarea rows={2} maxLength={4000} value={editDraft} onChange={(e) => setEditDraft(e.target.value)} aria-label="Editar comentario" />
                      <div className="flex gap-2 justify-end">
                        <Button size="sm" onClick={() => setEditingId(null)}>Cancelar</Button>
                        <Button size="sm" variant="primary" disabled={busy || !editDraft.trim()} onClick={() => { void saveEdit(c.id) }}>Guardar</Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-navy-700 whitespace-pre-wrap">{c.body}</p>
                  )}
                </div>
              </div>
            )
          })}

          <div className="flex gap-2">
            <Avatar initials={currentUser.initials} size="sm" />
            <div className="flex-1 space-y-2">
              <Textarea rows={2} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Nuevo comentario"
                // Cmd/Ctrl + Enter envía el comentario.
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit() }}
                placeholder="Escribe un comentario para el equipo…" />
              {draft.trim() && (
                <div className="flex justify-end gap-2">
                  <Button size="sm" onClick={() => setDraft('')}>Cancelar</Button>
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => { void submit() }}>{busy ? 'Guardando…' : 'Comentar'}</Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
