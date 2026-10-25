import { supabase } from './supabase'
import type { ActivityTarget } from './activityRepository'
import type { ImportConfig, ImportRow, ParsedImport } from './recordExcel'

const TYPES: Record<string, 'note' | 'call' | 'meeting' | 'whatsapp'> = {
  nota: 'note', llamada: 'call', reunion: 'meeting', whatsapp: 'whatsapp',
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const fold = (value: string) => value.trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')
const emailsOf = (value: string) => value.split(/[,;\s]+/).map((email) => email.trim().toLowerCase()).filter(Boolean)

/** «AAAA-MM-DD HH:MM» o «DD/MM/AAAA HH:MM» (hora opcional) en la hora local del usuario → ISO. */
function parseDateTime(value: string): string | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/)
  const local = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/)
  const [year, month, day, hour, minute] = iso
    ? [iso[1], iso[2], iso[3], iso[4], iso[5]]
    : local ? [local[3], local[2], local[1], local[4], local[5]] : []
  if (!year) return null
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour ?? 0), Number(minute ?? 0))
  if (Number.isNaN(date.getTime()) || date.getDate() !== Number(day)) return null
  return date.toISOString()
}

/** Texto plano de la celda «Notas» como HTML seguro (un párrafo por línea). */
function notesHtml(text: string) {
  const escape = (line: string) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text.trim() ? text.trim().split(/\r?\n/).map((line) => `<p>${escape(line) || '<br>'}</p>`).join('') : ''
}

/**
 * Plantilla para importar la cronología de un registro: una fila por nota,
 * llamada, reunión o WhatsApp. Los contactos se indican por correo y deben
 * existir en el CRM (se comprueba en la base antes de importar).
 */
export const TIMELINE_IMPORT: ImportConfig = {
  sheetName: 'Cronología',
  fileName: 'plantilla-cronologia.xlsx',
  plural: 'actividades',
  note: 'Todas las actividades quedan en el registro desde el que importas, a nombre de quien importa y con la fecha de la fila.',
  columns: [
    { key: 'type', label: 'Tipo de actividad', choices: ['Nota', 'Llamada', 'Reunión', 'WhatsApp'],
      normalize: (v) => TYPES[fold(v)],
      validate: (v) => (TYPES[fold(v)] ? null : 'Tipo de actividad: Nota, Llamada, Reunión o WhatsApp'),
      help: 'Nota, Llamada, Reunión o WhatsApp.' },
    { key: 'date', label: 'Fecha y hora',
      normalize: (v) => parseDateTime(v) ?? v,
      validate: (v) => (parseDateTime(v) ? null : 'Fecha y hora: usa AAAA-MM-DD HH:MM'),
      help: 'AAAA-MM-DD HH:MM en tu hora local (por ejemplo 2026-10-30 15:30). Sin hora, se toma las 00:00.' },
    { key: 'title', label: 'Título de la reunión', optional: true,
      validate: (v, row) => (row.type === 'meeting' && !v ? 'Las reuniones necesitan título' : v.length > 200 ? 'Título de máximo 200 caracteres' : null),
      help: 'Obligatorio en reuniones. En los demás tipos se ignora.' },
    { key: 'contacts', label: 'Correo del contacto', optional: true,
      validate: (v, row) => {
        const emails = emailsOf(v)
        if ((row.type === 'call' || row.type === 'whatsapp') && emails.length !== 1) return 'Llamadas y WhatsApp necesitan el correo de un contacto'
        if (emails.some((email) => !EMAIL.test(email))) return 'Correo del contacto inválido'
        if (emails.length > 100) return 'Máximo 100 participantes'
        return null
      },
      help: 'Llamada y WhatsApp: el correo de un contacto. Reunión: los participantes, separados por coma (opcional). Deben existir en el CRM.' },
    { key: 'direction', label: 'Entrante o saliente', optional: true, choices: ['Saliente', 'Entrante'],
      normalize: (v) => (fold(v) === 'entrante' ? 'inbound' : 'outbound'),
      validate: (v) => (!v || ['entrante', 'saliente'].includes(fold(v)) ? null : 'Sentido: Entrante o Saliente'),
      help: 'Llamada y WhatsApp: Entrante o Saliente. Vacío = Saliente.' },
    { key: 'notes', label: 'Notas', optional: true,
      validate: (v, row) => (row.type === 'note' && !v.trim() ? 'Las notas necesitan texto' : v.length > 15000 ? 'Notas demasiado largas' : null),
      help: 'Texto de la nota (obligatorio en notas) o notas de la llamada, reunión o WhatsApp.' },
  ],
  // Los correos deben ser contactos del CRM: se consultan todos de una vez.
  resolve: async (parsed: ParsedImport) => {
    const emails = [...new Set(parsed.rows.flatMap((row) => emailsOf(row.base.contacts)))]
    const ids = new Map<string, string>()
    for (let start = 0; start < emails.length; start += 100) {
      const { data, error } = await supabase.from('contacts').select('id,email').in('email', emails.slice(start, start + 100)).is('deleted_at', null)
      if (error) throw error
      for (const row of data as { id: string; email: string }[]) ids.set(row.email.toLowerCase(), row.id)
    }
    const rows: ImportRow[] = []
    const errors = [...parsed.errors]
    for (const row of parsed.rows) {
      const missing = emailsOf(row.base.contacts).filter((email) => !ids.has(email))
      if (missing.length) errors.push({ row: row.rowNumber ?? 0, message: `Contacto no encontrado en el CRM: ${missing.join(', ')}` })
      else rows.push({ ...row, base: { ...row.base, contacts: [...new Set(emailsOf(row.base.contacts).map((email) => ids.get(email)!))].join(',') } })
    }
    return { ...parsed, rows, errors: errors.sort((a, b) => a.row - b.row) }
  },
}

/** Inserta las actividades en lotes en el registro; devuelve los contactos tocados para refrescarlos. */
export async function importTimeline(organizationId: string, userId: string, target: ActivityTarget, rows: ImportRow[], onProgress?: (done: number) => void) {
  let done = 0
  const contacts = new Set<string>()
  for (let start = 0; start < rows.length; start += 200) {
    const chunk = rows.slice(start, start + 200)
    const { error } = await supabase.from('activities').insert(chunk.map(({ base }) => {
      const type = base.type as 'note' | 'call' | 'meeting' | 'whatsapp'
      const participants = base.contacts ? base.contacts.split(',') : []
      participants.forEach((id) => contacts.add(id))
      return {
        organization_id: organizationId, created_by: userId, activity_type: type,
        [`${target.objectType}_id`]: target.id, body_html: notesHtml(base.notes),
        // La fecha de la fila ordena la cronología como ocurrió.
        created_at: base.date,
        occurred_at: type === 'note' ? null : base.date,
        title: type === 'meeting' ? base.title.trim() : null,
        call_direction: type === 'call' || type === 'whatsapp' ? base.direction : null,
        participant_contact_ids: type === 'note' ? [] : participants,
      }
    }))
    if (error) throw error
    done += chunk.length
    onProgress?.(done)
  }
  return { count: done, contacts: [...contacts] }
}
