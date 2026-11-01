import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { Avatar, Button, Textarea } from './ui'
import { formatDateTime } from '../lib/format'

export default function CommentThread({ activityId }: { activityId: string }) {
  const { commentsFor, addComment, updateComment, deleteComment, currentUser, userById } = useCrm()
  const comments = commentsFor(activityId)
  const [open, setOpen] = useState(comments.length > 0)
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')

  function submit() {
    if (!draft.trim()) return
    addComment(activityId, draft.trim())
    setDraft('')
    setOpen(true)
  }

  return (
    <div className="mt-3 pt-2 border-t border-border-light">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs text-link-500 hover:text-link-600 font-medium"
      >
        {comments.length === 0
          ? 'Comentar'
          : `${comments.length} ${comments.length === 1 ? 'comentario' : 'comentarios'}`}
        <span className="ml-1 text-navy-500">{open ? '▾' : '▸'}</span>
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
                    <span className="text-xs font-medium text-navy-700">{author?.name}</span>
                    <span className="text-[11px] text-navy-500">
                      {formatDateTime(c.createdAt)}
                    </span>
                    {isMine && !isEditing && (
                      <span className="ml-auto flex gap-2">
                        <button
                          onClick={() => {
                            setEditingId(c.id)
                            setEditDraft(c.body)
                          }}
                          className="text-[11px] text-navy-500 hover:text-link-600"
                        >
                          Editar
                        </button>
                        <button
                          onClick={() => deleteComment(c.id)}
                          className="text-[11px] text-navy-500 hover:text-danger-500"
                        >
                          Eliminar
                        </button>
                      </span>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <Textarea
                        rows={2}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                      />
                      <div className="flex gap-2 justify-end">
                        <Button size="sm" onClick={() => setEditingId(null)}>
                          Cancelar
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            if (editDraft.trim()) updateComment(c.id, editDraft.trim())
                            setEditingId(null)
                          }}
                        >
                          Guardar
                        </Button>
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
              <Textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Cmd/Ctrl + Enter envía el comentario.
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
                }}
                placeholder="Escribe un comentario para el equipo…"
              />
              {draft.trim() && (
                <div className="flex justify-end gap-2">
                  <Button size="sm" onClick={() => setDraft('')}>
                    Cancelar
                  </Button>
                  <Button size="sm" variant="primary" onClick={submit}>
                    Comentar
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
