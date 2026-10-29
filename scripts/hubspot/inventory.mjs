// Inventario de solo lectura de la cuenta de HubSpot: cantidades por objeto,
// propietarios, pipelines y propiedades personalizadas. No escribe en HubSpot.
// Uso: definir HUBSPOT_ACCESS_TOKEN en .env.local y ejecutar `npm run hubspot:inventory`.
import { mkdir, writeFile } from 'node:fs/promises'
import { OUT_DIR, describe, hubspot, paginate, sleep } from './client.mjs'

const COUNT_OBJECTS = [
  'contacts', 'companies', 'deals', 'notes', 'calls', 'meetings', 'emails',
  'communications', 'tasks', 'products', 'line_items', 'quotes', 'invoices', 'leads',
]
const PROPERTY_OBJECTS = [
  'contacts', 'companies', 'deals', 'tasks', 'products', 'invoices', 'line_items',
  'notes', 'calls', 'meetings', 'communications', 'leads',
]

const inventory = {
  generatedAt: new Date().toISOString(), counts: {}, archivedCounts: {}, owners: [], pipelines: {}, customProperties: {},
}

console.log('Cantidades por objeto')
for (const object of COUNT_OBJECTS) {
  try {
    const result = await hubspot(`/crm/v3/objects/${object}/search`, {
      method: 'POST',
      body: JSON.stringify({ limit: 1, filterGroups: [] }),
    })
    inventory.counts[object] = result.total
    console.log(`  ${object.padEnd(16)} ${result.total}`)
  } catch (error) {
    inventory.counts[object] = { error: describe(error) }
    console.log(`  ${object.padEnd(16)} ${describe(error)}`)
  }
  await sleep(250)
}

// Los registros en la papelera de HubSpot no entran en la descarga (archived=false);
// se cuentan para documentarlos como no exportados.
console.log('\nEn la papelera')
for (const object of COUNT_OBJECTS) {
  if (typeof inventory.counts[object] !== 'number') continue
  try {
    const archived = await paginate(`/crm/v3/objects/${object}?limit=100&archived=true&properties=hs_object_id`)
    inventory.archivedCounts[object] = archived.length
    if (archived.length) console.log(`  ${object.padEnd(16)} ${archived.length}`)
  } catch (error) {
    inventory.archivedCounts[object] = { error: describe(error) }
    console.log(`  ${object.padEnd(16)} ${describe(error)}`)
  }
}

console.log('\nPropietarios')
try {
  const active = await paginate('/crm/v3/owners?limit=100&archived=false')
  const archived = await paginate('/crm/v3/owners?limit=100&archived=true')
  inventory.owners = [...active, ...archived].map((owner) => ({
    id: owner.id,
    userId: owner.userId,
    firstName: owner.firstName,
    lastName: owner.lastName,
    email: owner.email,
    archived: owner.archived,
  }))
  console.log(`  ${active.length} activos, ${archived.length} archivados`)
} catch (error) {
  inventory.owners = { error: describe(error) }
  console.log(`  ${describe(error)}`)
}

console.log('\nPipelines')
for (const object of ['deals', 'tickets', 'leads']) {
  try {
    const { results } = await hubspot(`/crm/v3/pipelines/${object}`)
    inventory.pipelines[object] = results.map((pipeline) => ({
      id: pipeline.id,
      label: pipeline.label,
      archived: pipeline.archived,
      stages: pipeline.stages
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((stage) => ({
          id: stage.id,
          label: stage.label,
          displayOrder: stage.displayOrder,
          probability: stage.metadata?.probability,
          isClosed: stage.metadata?.isClosed,
        })),
    }))
    for (const pipeline of inventory.pipelines[object]) {
      console.log(`  ${object}: ${pipeline.label} (${pipeline.stages.length} etapas)`)
    }
  } catch (error) {
    inventory.pipelines[object] = { error: describe(error) }
    console.log(`  ${object}: ${describe(error)}`)
  }
}

console.log('\nPropiedades personalizadas')
for (const object of PROPERTY_OBJECTS) {
  try {
    const { results } = await hubspot(`/crm/v3/properties/${object}`)
    const custom = results.filter((property) => !property.hubspotDefined && !property.archived)
    inventory.customProperties[object] = custom.map((property) => ({
      name: property.name,
      label: property.label,
      type: property.type,
      fieldType: property.fieldType,
      groupName: property.groupName,
      options: property.options?.map((option) => option.label) ?? [],
      optionValues: Object.fromEntries(property.options?.map((option) => [option.value, option.label]) ?? []),
    }))
    console.log(`  ${object.padEnd(16)} ${custom.length}`)
  } catch (error) {
    inventory.customProperties[object] = { error: describe(error) }
    console.log(`  ${object.padEnd(16)} ${describe(error)}`)
  }
}

// El resultado incluye nombres y correos de usuarios: se guarda fuera del control de versiones.
await mkdir(OUT_DIR, { recursive: true })
const file = `${OUT_DIR}/hubspot-inventory.json`
await writeFile(file, JSON.stringify(inventory, null, 2))
console.log(`\nInventario guardado en ${file}`)
