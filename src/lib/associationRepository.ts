import { supabase } from './supabase'

export type AssociableType = 'contact' | 'company' | 'deal'
/** Objetos que se pueden vincular: los registros y las tareas (que no son registros de lista). */
export type LinkableType = AssociableType | 'task'

type PairTable = { table: string; columns: [string, string]; types: [LinkableType, LinkableType]; symmetric?: boolean }

/** Tabla de la base para cada par de objetos asociables. */
const PAIRS: PairTable[] = [
  { table: 'contact_companies', columns: ['contact_id', 'company_id'], types: ['contact', 'company'] },
  { table: 'deal_contacts', columns: ['deal_id', 'contact_id'], types: ['deal', 'contact'] },
  { table: 'deal_companies', columns: ['deal_id', 'company_id'], types: ['deal', 'company'] },
  { table: 'contact_contacts', columns: ['contact_a_id', 'contact_b_id'], types: ['contact', 'contact'], symmetric: true },
  { table: 'task_contacts', columns: ['task_id', 'contact_id'], types: ['task', 'contact'] },
  { table: 'task_companies', columns: ['task_id', 'company_id'], types: ['task', 'company'] },
  { table: 'task_deals', columns: ['task_id', 'deal_id'], types: ['task', 'deal'] },
]

/** ¿Existe asociación posible entre estos dos tipos? */
export function canAssociate(a: LinkableType, b: LinkableType) {
  return PAIRS.some((pair) => (pair.types[0] === a && pair.types[1] === b) || (pair.types[0] === b && pair.types[1] === a))
}

/** Ubica la tabla y ordena los ids según sus columnas. */
function resolve(aType: LinkableType, aId: string, bType: LinkableType, bId: string) {
  const pair = PAIRS.find((p) => (p.types[0] === aType && p.types[1] === bType) || (p.types[0] === bType && p.types[1] === aType))
  if (!pair) throw new Error('Estos registros no se pueden asociar')
  let first = pair.types[0] === aType ? aId : bId
  let second = pair.types[0] === aType ? bId : aId
  // Las asociaciones simétricas guardan el menor id primero (lo exige la base).
  if (pair.symmetric && first > second) [first, second] = [second, first]
  return { pair, values: { [pair.columns[0]]: first, [pair.columns[1]]: second } }
}

/** Registros asociados a un registro: una consulta por cada tabla de asociación en la que participa. */
export async function loadRecordLinks(type: LinkableType, id: string): Promise<{ type: LinkableType; id: string }[]> {
  const queries: Promise<{ type: LinkableType; id: string }[]>[] = []
  for (const pair of PAIRS) {
    pair.types.forEach((side, index) => {
      if (side !== type) return
      const own = pair.columns[index]
      const other = pair.columns[1 - index]
      const otherType = pair.types[1 - index]
      queries.push(Promise.resolve(supabase.from(pair.table).select(other).eq(own, id).is('deleted_at', null)).then((result) => {
        if (result.error) throw result.error
        return (result.data as unknown as Record<string, string>[]).map((row) => ({ type: otherType, id: row[other] }))
      }))
    })
  }
  return (await Promise.all(queries)).flat()
}

/** Contactos y empresas de varios negocios en dos consultas (para el tablero). */
export async function loadDealsLinks(dealIds: string[]) {
  if (!dealIds.length) return { contacts: [] as { dealId: string; id: string }[], companies: [] as { dealId: string; id: string }[] }
  const [contacts, companies] = await Promise.all([
    supabase.from('deal_contacts').select('deal_id,contact_id').in('deal_id', dealIds).is('deleted_at', null),
    supabase.from('deal_companies').select('deal_id,company_id').in('deal_id', dealIds).is('deleted_at', null),
  ])
  if (contacts.error) throw contacts.error
  if (companies.error) throw companies.error
  return {
    contacts: (contacts.data as { deal_id: string; contact_id: string }[]).map((r) => ({ dealId: r.deal_id, id: r.contact_id })),
    companies: (companies.data as { deal_id: string; company_id: string }[]).map((r) => ({ dealId: r.deal_id, id: r.company_id })),
  }
}

/** Tareas de varios negocios en una consulta (para la cronología de un contacto). */
export async function loadDealsTaskLinks(dealIds: string[]) {
  if (!dealIds.length) return [] as { dealId: string; taskId: string }[]
  const { data, error } = await supabase.from('task_deals').select('deal_id,task_id').in('deal_id', dealIds).is('deleted_at', null)
  if (error) throw error
  return (data as { deal_id: string; task_id: string }[]).map((r) => ({ dealId: r.deal_id, taskId: r.task_id }))
}

export async function createLink(organizationId: string, userId: string, aType: LinkableType, aId: string, bType: LinkableType, bId: string) {
  const { pair, values } = resolve(aType, aId, bType, bId)
  const { error } = await supabase.from(pair.table).insert({ organization_id: organizationId, created_by: userId, ...values })
  // Ya asociados: no es un error para el usuario.
  if (error && error.code !== '23505') throw error
}

export async function archiveLink(userId: string, aType: LinkableType, aId: string, bType: LinkableType, bId: string) {
  const { pair, values } = resolve(aType, aId, bType, bId)
  let query = supabase.from(pair.table).update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).is('deleted_at', null)
  for (const [column, value] of Object.entries(values)) query = query.eq(column, value)
  const { error, count } = await query
  if (error) throw error
  if (!count) throw new Error('No se pudo quitar la asociación')
}
