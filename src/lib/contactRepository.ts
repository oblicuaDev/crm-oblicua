import { supabase } from './supabase'
import type { Contact, CustomField, User } from '../types'

export type ContactRow = {
  id: string; first_name: string; last_name: string; email: string; phone: string
  created_at: string; created_by: string; owner_id: string; last_activity_at: string | null
  photo_path: string | null
}
type FieldRow = {
  id: string; object_type: CustomField['objectType']; field_key: string; label: string
  field_type: CustomField['type']; options: string[]; required: boolean
  description: string | null; created_at: string; group_id: string | null; admin_only: boolean
}
export const CONTACT_COLUMNS = 'id,first_name,last_name,email,phone,created_at,created_by,owner_id,last_activity_at,photo_path'

export function contactFromRow(row: ContactRow): Contact {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at,
    ownerId: row.owner_id,
    lastActivityAt: row.last_activity_at ?? undefined,
    photoPath: row.photo_path ?? undefined,
    jobTitle: '',
    lifecycleStage: 'Lead',
    leadStatus: 'Nuevo',
  }
}

function fieldFromRow(row: FieldRow): CustomField {
  return {
    id: row.id, objectType: row.object_type, key: row.field_key,
    label: row.label, type: row.field_type, options: row.options,
    required: row.required, description: row.description ?? undefined,
    createdAt: row.created_at, groupId: row.group_id ?? undefined, adminOnly: row.admin_only,
  }
}

/** Campos personalizados de la cuenta (configuración, no registros). */
export async function loadCustomFields(organizationId: string) {
  const { data, error } = await supabase.from('custom_fields').select('id,object_type,field_key,label,field_type,options,required,description,created_at,group_id,admin_only')
    .eq('organization_id', organizationId).in('object_type', ['contact', 'company', 'deal']).is('deleted_at', null)
    .order('position', { ascending: true }).order('created_at', { ascending: true })
  if (error) throw error
  return (data as FieldRow[]).map(fieldFromRow)
}

export async function createContact(
  organizationId: string,
  userId: string,
  input: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>,
) {
  const { data, error } = await supabase.from('contacts').insert({
    organization_id: organizationId, created_by: userId,
    first_name: input.firstName.trim(), last_name: input.lastName.trim(),
    email: input.email.trim(), phone: input.phone.trim(),
  }).select(CONTACT_COLUMNS).single()
  if (error) throw error
  return contactFromRow(data as ContactRow)
}

export type DuplicateContactField = 'document' | 'email' | 'phone'

/**
 * Datos que ya pertenecen a otro contacto de la cuenta, incluidos los eliminados.
 * La base compara normalizado y no dice de qué contacto son (20261204110000_contact_duplicates.sql).
 */
export async function findContactDuplicates(input: { email: string; phone: string; document: string }) {
  const { data, error } = await supabase.rpc('contact_duplicate_fields', {
    p_email: input.email, p_phone: input.phone, p_document: input.document,
  })
  if (error) throw error
  return (data ?? []) as DuplicateContactField[]
}

export async function createCustomField(
  organizationId: string, userId: string, input: Omit<CustomField, 'id' | 'createdAt'>,
) {
  const { data, error } = await supabase.from('custom_fields').insert({
    organization_id: organizationId, created_by: userId,
    object_type: input.objectType, field_key: input.key, label: input.label,
    field_type: input.type, options: input.options ?? [], required: input.required,
    description: input.description ?? null, group_id: input.groupId ?? null, admin_only: input.adminOnly ?? false,
  }).select('id,object_type,field_key,label,field_type,options,required,description,created_at,group_id,admin_only').single()
  if (error) throw error
  return fieldFromRow(data as FieldRow)
}

export async function archiveCustomField(fieldId: string, userId: string) {
  const { error } = await supabase.from('custom_fields')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', fieldId)
  if (error) throw error
}

/** Guarda (crea o actualiza) el valor de un campo personalizado de un contacto, empresa o negocio. */
export async function saveFieldValue(
  objectType: 'contact' | 'company' | 'deal', organizationId: string, userId: string, recordId: string, fieldId: string, value: string,
) {
  const table = `${objectType}_custom_values`
  const column = `${objectType}_id`
  const { data: existing, error: lookupError } = await supabase.from(table)
    .select('id').eq('organization_id', organizationId)
    .eq(column, recordId).eq('field_id', fieldId).is('deleted_at', null).maybeSingle()
  if (lookupError) throw lookupError
  const { error } = existing
    ? await supabase.from(table).update({ value }).eq('id', existing.id)
    : await supabase.from(table).insert({
        organization_id: organizationId, created_by: userId, [column]: recordId,
        field_id: fieldId, value,
      })
  if (error) throw error
}

type ProfileRow = { id: string; first_name: string; last_name: string; job_title: string; role: string; email: string | null }

/** Usuarios activos de la empresa, para asignar propietarios. */
export async function loadOrganizationUsers(organizationId: string): Promise<User[]> {
  void organizationId // la función ya limita a la empresa del usuario
  const { data, error } = await supabase.rpc('organization_members')
  if (error) throw error
  return (data as ProfileRow[]).map((row) => ({
    id: row.id,
    name: `${row.first_name} ${row.last_name}`,
    initials: `${row.first_name[0] ?? ''}${row.last_name[0] ?? ''}`.toUpperCase(),
    email: row.email ?? '',
    jobTitle: row.job_title,
    role: row.role === 'superadmin' ? 'admin' : (row.role as User['role']),
    active: true,
  }))
}

export type ContactDetailsPatch = Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone'>

/** Nombre, apellido, correo y teléfono (la base valida el formato y los permisos de edición). */
export async function updateContactDetails(contactId: string, patch: ContactDetailsPatch) {
  const { data, error } = await supabase.from('contacts').update({
    first_name: patch.firstName.trim(), last_name: patch.lastName.trim(),
    email: patch.email.trim(), phone: patch.phone.trim(),
  }).eq('id', contactId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo guardar el contacto')
}

/** Mensaje legible para errores de la base al guardar contactos. */
export function contactErrorMessage(cause: unknown): string {
  const message = (cause as { message?: string })?.message ?? ''
  if (message.includes('contacts_email_check')) return 'El correo no tiene un formato válido.'
  if (message.includes('contacts_phone_check')) return 'El teléfono debe tener entre 3 y 40 caracteres.'
  if (message.includes('first_name_check') || message.includes('last_name_check')) return 'El nombre y el apellido son obligatorios (máximo 80 caracteres).'
  if ((cause as { code?: string })?.code === 'PGRST116') return 'No tienes permiso para editar este contacto.'
  if ((cause as { code?: string })?.code === '42501') return 'No tienes permiso para eliminar este contacto.'
  if (message === 'No se pudo eliminar el contacto') return 'No tienes permiso para eliminar este contacto, o ya fue eliminado.'
  return 'No se pudo guardar el contacto. Revisa los datos y la conexión.'
}

/** Eliminar es borrado lógico (`deleted_at`/`deleted_by`); la RLS exige permiso de eliminar. */
export async function archiveContact(contactId: string, userId: string) {
  const { error, count } = await supabase.from('contacts')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' })
    .eq('id', contactId).is('deleted_at', null)
  if (error) throw error
  if (!count) throw new Error('No se pudo eliminar el contacto')
}

export async function updateContactOwner(contactId: string, ownerId: string) {
  const { data, error } = await supabase.from('contacts').update({ owner_id: ownerId })
    .eq('id', contactId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo cambiar el propietario')
}

export type ContactImportRow = {
  firstName: string; lastName: string; email: string; phone: string
  /** Valores por id de campo personalizado. */
  values: Record<string, string>
}

/** Inserta contactos y sus valores en lotes; devuelve los contactos creados en el orden recibido. */
export async function importContacts(organizationId: string, userId: string, rows: ContactImportRow[], onProgress?: (done: number) => void) {
  const created: Contact[] = []
  const CHUNK = 200
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    const { data, error } = await supabase.from('contacts').insert(chunk.map((row) => ({
      organization_id: organizationId, created_by: userId,
      first_name: row.firstName.trim(), last_name: row.lastName.trim(),
      email: row.email.trim(), phone: row.phone.trim(),
    }))).select(CONTACT_COLUMNS)
    if (error) throw error
    // PostgREST devuelve las filas en el orden de inserción.
    const contacts = (data as ContactRow[]).map(contactFromRow)
    const values = contacts.flatMap((contact, index) => Object.entries(chunk[index].values)
      .filter(([, value]) => value !== '')
      .map(([fieldId, value]) => ({ organization_id: organizationId, created_by: userId, contact_id: contact.id, field_id: fieldId, value })))
    if (values.length) {
      const { error: valuesError } = await supabase.from('contact_custom_values').insert(values)
      if (valuesError) throw valuesError
    }
    created.push(...contacts)
    onProgress?.(created.length)
  }
  return created
}
