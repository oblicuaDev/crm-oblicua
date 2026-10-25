import { supabase } from './supabase'
import type { Contact, CustomField, CustomValues } from '../types'

type ContactRow = {
  id: string; first_name: string; last_name: string; email: string; phone: string
  created_at: string; created_by: string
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
    ownerId: row.created_by,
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
    supabase.from('contacts').select('id,first_name,last_name,email,phone,created_at,created_by')
      .eq('organization_id', organizationId).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('custom_fields').select('id,object_type,field_key,label,field_type,options,required,description,created_at')
      .eq('organization_id', organizationId).eq('object_type', 'contact').is('deleted_at', null)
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
  }).select('id,first_name,last_name,email,phone,created_at,created_by').single()
  if (error) throw error
  return contactFromRow(data as ContactRow)
}

export async function createContactField(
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

export async function archiveContactField(fieldId: string, userId: string) {
  const { error } = await supabase.from('custom_fields')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', fieldId)
  if (error) throw error
}

export async function saveContactFieldValue(
  organizationId: string, userId: string, contactId: string, fieldId: string, value: string,
) {
  const { data: existing, error: lookupError } = await supabase.from('contact_custom_values')
    .select('id').eq('organization_id', organizationId)
    .eq('contact_id', contactId).eq('field_id', fieldId).is('deleted_at', null).maybeSingle()
  if (lookupError) throw lookupError
  const { error } = existing
    ? await supabase.from('contact_custom_values').update({ value }).eq('id', existing.id)
    : await supabase.from('contact_custom_values').insert({
        organization_id: organizationId, created_by: userId, contact_id: contactId,
        field_id: fieldId, value,
      })
  if (error) throw error
}
