import { supabase } from './supabase'
import type { Contact, CustomField, CustomValues, User } from '../types'

type ContactRow = {
  id: string; first_name: string; last_name: string; email: string; phone: string
  created_at: string; created_by: string; owner_id: string; last_activity_at: string | null
}
type FieldRow = {
  id: string; object_type: CustomField['objectType']; field_key: string; label: string
  field_type: CustomField['type']; options: string[]; required: boolean
  description: string | null; created_at: string
}
type ValueRow = { contact_id: string; field_id: string; value: string }

function contactFromRow(row: ContactRow): Contact {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at,
    ownerId: row.owner_id,
    lastActivityAt: row.last_activity_at ?? undefined,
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
    createdAt: row.created_at,
  }
}

export async function loadContactModule(organizationId: string) {
  const [contactsResult, fieldsResult, valuesResult] = await Promise.all([
    supabase.from('contacts').select('id,first_name,last_name,email,phone,created_at,created_by,owner_id,last_activity_at')
      .eq('organization_id', organizationId).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('custom_fields').select('id,object_type,field_key,label,field_type,options,required,description,created_at')
      .eq('organization_id', organizationId).in('object_type', ['contact', 'company']).is('deleted_at', null)
      .order('created_at', { ascending: true }),
    supabase.from('contact_custom_values').select('contact_id,field_id,value')
      .eq('organization_id', organizationId).is('deleted_at', null),
  ])
  if (contactsResult.error) throw contactsResult.error
  if (fieldsResult.error) throw fieldsResult.error
  if (valuesResult.error) throw valuesResult.error
  const contacts = (contactsResult.data as ContactRow[]).map(contactFromRow)
  const fields = (fieldsResult.data as FieldRow[]).map(fieldFromRow)
  const fieldKeys = new Map(fields.map((field) => [field.id, field.key]))
  const values: CustomValues = {}
  for (const row of valuesResult.data as ValueRow[]) {
    const key = fieldKeys.get(row.field_id)
    if (!key) continue
    const record = `contact:${row.contact_id}`
    values[record] = { ...(values[record] ?? {}), [key]: row.value }
  }
  return { contacts, fields, values }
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
  }).select('id,first_name,last_name,email,phone,created_at,created_by,owner_id,last_activity_at').single()
  if (error) throw error
  return contactFromRow(data as ContactRow)
}

export async function createCustomField(
  organizationId: string, userId: string, input: Omit<CustomField, 'id' | 'createdAt'>,
) {
  const { data, error } = await supabase.from('custom_fields').insert({
    organization_id: organizationId, created_by: userId,
    object_type: input.objectType, field_key: input.key, label: input.label,
    field_type: input.type, options: input.options ?? [], required: input.required,
    description: input.description ?? null,
  }).select('id,object_type,field_key,label,field_type,options,required,description,created_at').single()
  if (error) throw error
  return fieldFromRow(data as FieldRow)
}

export async function archiveCustomField(fieldId: string, userId: string) {
  const { error } = await supabase.from('custom_fields')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', fieldId)
  if (error) throw error
}

/** Guarda (crea o actualiza) el valor de un campo personalizado de un contacto o una empresa. */
export async function saveFieldValue(
  objectType: 'contact' | 'company', organizationId: string, userId: string, recordId: string, fieldId: string, value: string,
) {
  const table = objectType === 'contact' ? 'contact_custom_values' : 'company_custom_values'
  const column = objectType === 'contact' ? 'contact_id' : 'company_id'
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
    }))).select('id,first_name,last_name,email,phone,created_at,created_by,owner_id,last_activity_at')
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
