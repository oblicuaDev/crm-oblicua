import { supabase } from './supabase'

export type AssociableType = 'contact' | 'company' | 'deal'

/** Un vínculo entre dos registros, sin importar el orden. */
export type Link = { aType: AssociableType; aId: string; bType: AssociableType; bId: string }

type PairTable = { table: string; columns: [string, string]; types: [AssociableType, AssociableType]; symmetric?: boolean }

/** Tabla de la base para cada par de objetos asociables. */
const PAIRS: PairTable[] = [
  { table: 'contact_companies', columns: ['contact_id', 'company_id'], types: ['contact', 'company'] },
  { table: 'deal_contacts', columns: ['deal_id', 'contact_id'], types: ['deal', 'contact'] },
  { table: 'deal_companies', columns: ['deal_id', 'company_id'], types: ['deal', 'company'] },
  { table: 'contact_contacts', columns: ['contact_a_id', 'contact_b_id'], types: ['contact', 'contact'], symmetric: true },
]

/** ¿Existe asociación posible entre estos dos tipos? */
export function canAssociate(a: AssociableType, b: AssociableType) {
  return PAIRS.some((pair) => (pair.types[0] === a && pair.types[1] === b) || (pair.types[0] === b && pair.types[1] === a))
}

/** Ubica la tabla y ordena los ids según sus columnas. */
function resolve(aType: AssociableType, aId: string, bType: AssociableType, bId: string) {
  const pair = PAIRS.find((p) => (p.types[0] === aType && p.types[1] === bType) || (p.types[0] === bType && p.types[1] === aType))
  if (!pair) throw new Error('Estos registros no se pueden asociar')
  let first = pair.types[0] === aType ? aId : bId
  let second = pair.types[0] === aType ? bId : aId
  // Las asociaciones simétricas guardan el menor id primero (lo exige la base).
  if (pair.symmetric && first > second) [first, second] = [second, first]
  return { pair, values: { [pair.columns[0]]: first, [pair.columns[1]]: second } }
}

export async function loadLinks(organizationId: string): Promise<Link[]> {
  const results = await Promise.all(PAIRS.map((pair) =>
    supabase.from(pair.table).select(pair.columns.join(',')).eq('organization_id', organizationId).is('deleted_at', null)))
  const links: Link[] = []
  results.forEach((result, index) => {
    if (result.error) throw result.error
    const pair = PAIRS[index]
    for (const row of result.data as unknown as Record<string, string>[]) {
      links.push({ aType: pair.types[0], aId: row[pair.columns[0]], bType: pair.types[1], bId: row[pair.columns[1]] })
    }
  })
  return links
}

export async function createLink(organizationId: string, userId: string, aType: AssociableType, aId: string, bType: AssociableType, bId: string) {
  const { pair, values } = resolve(aType, aId, bType, bId)
  const { error } = await supabase.from(pair.table).insert({ organization_id: organizationId, created_by: userId, ...values })
  // Ya asociados: no es un error para el usuario.
  if (error && error.code !== '23505') throw error
}

export async function archiveLink(userId: string, aType: AssociableType, aId: string, bType: AssociableType, bId: string) {
  const { pair, values } = resolve(aType, aId, bType, bId)
  let query = supabase.from(pair.table).update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).is('deleted_at', null)
  for (const [column, value] of Object.entries(values)) query = query.eq(column, value)
  const { error, count } = await query
  if (error) throw error
  if (!count) throw new Error('No se pudo quitar la asociación')
}
