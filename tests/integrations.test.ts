import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import {
  ApiError, ROUTE_SCOPES, apiErrorFromDatabase, blockedResolvedTarget, blockedTarget, calendarDay, instant, matchRoute, pageParams, parseContactInput,
  parseContactPatch, parseDealInput, parseDealSearch, parseInvoiceInput, parseNoteInput, parseQuoteInput, parseTaskInput, privateAddress, sameSecret, signWebhook,
  textToHtml, truncate, webhookHeaders,
} from '../supabase/functions/_shared/integrations.ts'

const ID = '0b6f2c34-8f0a-4d1e-9c55-2d1f3a4b5c6d'

function apiError(fn: () => unknown, status: number) {
  assert.throws(fn, (error: unknown) => error instanceof ApiError && error.status === status)
}

test('la firma es HMAC-SHA256 de «timestamp.cuerpo» con el secreto del destino', async () => {
  const body = '{"event":"contact.created"}'
  const expected = createHmac('sha256', 'secreto').update(`1700000000.${body}`).digest('hex')
  assert.equal(await signWebhook('secreto', 1700000000, body), `v1=${expected}`)
  assert.notEqual(await signWebhook('otro', 1700000000, body), `v1=${expected}`)
})

test('los encabezados llevan evento, envío, intento, marca de tiempo y firma', async () => {
  const headers = await webhookHeaders('secreto', { id: ID, event: 'deal.won', attempts: 2 }, '{}', 1700000000123)
  assert.equal(headers['X-Oblicua-Event'], 'deal.won')
  assert.equal(headers['X-Oblicua-Delivery'], ID)
  assert.equal(headers['X-Oblicua-Attempt'], '2')
  assert.equal(headers['X-Oblicua-Timestamp'], '1700000000')
  assert.equal(headers['X-Oblicua-Signature'], await signWebhook('secreto', 1700000000, '{}'))
})

test('el secreto compartido se compara completo', () => {
  assert.equal(sameSecret('abc', 'abc'), true)
  assert.equal(sameSecret('abc', 'abd'), false)
  assert.equal(sameSecret('abc', 'abcd'), false)
  assert.equal(sameSecret('', 'abc'), false)
})

test('solo se envía a URLs https públicas', () => {
  assert.equal(blockedTarget('https://hooks.zapier.com/hooks/catch/1/abc'), null)
  assert.equal(blockedTarget('https://8.8.8.8/hook'), null)
  for (const url of ['http://example.com/hook', 'https://localhost/hook', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://192.168.1.10/x',
    'https://172.20.0.1/x', 'https://169.254.169.254/latest', 'https://[::1]/x', 'https://servicio.internal/x', 'https://user:pass@example.com/x', 'no es url']) {
    assert.notEqual(blockedTarget(url), null, url)
  }
})

test('un dominio que resuelve a una red privada tampoco se acepta', async () => {
  const dns: Record<string, Partial<Record<'A' | 'AAAA', string[]>>> = {
    'hooks.zapier.com': { A: ['54.86.10.1'], AAAA: ['2600:1f18::1'] },
    '127.0.0.1.nip.io': { A: ['127.0.0.1'] },
    'interno.ejemplo.co': { A: ['54.86.10.1', '10.0.0.7'] },
    'v6.ejemplo.co': { AAAA: ['FD00::1'] },
  }
  const resolve = async (host: string, type: 'A' | 'AAAA') => {
    const records = dns[host]?.[type]
    if (!records) throw new Error('NXDOMAIN')
    return records
  }
  assert.equal(await blockedResolvedTarget('https://hooks.zapier.com/x', resolve), null)
  assert.equal(await blockedResolvedTarget('https://8.8.8.8/x', resolve), null)
  for (const url of ['https://127.0.0.1.nip.io/x', 'https://interno.ejemplo.co/x', 'https://v6.ejemplo.co/x', 'https://no-existe.ejemplo.co/x', 'http://hooks.zapier.com/x']) {
    assert.notEqual(await blockedResolvedTarget(url, resolve), null, url)
  }
  assert.equal(privateAddress('224.0.0.1'), true)
  assert.equal(privateAddress('8.8.8.8'), false)
})

test('la respuesta del receptor se recorta para el registro', () => {
  assert.equal(truncate('corto'), 'corto')
  assert.equal(truncate('x'.repeat(3000)).length, 2000)
})

test('rutas de la API, con o sin el prefijo de la función', () => {
  assert.deepEqual(matchRoute('GET', '/functions/v1/crm-api/v1/contacts'), { name: 'listContacts' })
  assert.deepEqual(matchRoute('POST', '/crm-api/v1/contacts'), { name: 'createContact' })
  assert.deepEqual(matchRoute('GET', `/crm-api/v1/contacts/${ID}`), { name: 'getContact', id: ID })
  assert.deepEqual(matchRoute('PATCH', `/crm-api/v1/deals/${ID}`), { name: 'updateDeal', id: ID })
  assert.deepEqual(matchRoute('get', '/crm-api/v1/pipelines'), { name: 'listPipelines' })
  assert.equal(ROUTE_SCOPES.updateDeal, 'deals:write')
  apiError(() => matchRoute('GET', '/crm-api/v2/contacts'), 404)
  apiError(() => matchRoute('GET', '/crm-api/v1/contacts/no-es-uuid'), 404)
  apiError(() => matchRoute('DELETE', `/crm-api/v1/deals/${ID}`), 405)
  apiError(() => matchRoute('GET', '/crm-api/v1/usuarios'), 404)
  // Rutas para los flujos de Dapta.
  assert.deepEqual(matchRoute('PATCH', `/crm-api/v1/contacts/${ID}`), { name: 'updateContact', id: ID })
  assert.deepEqual(matchRoute('POST', '/crm-api/v1/deals/search'), { name: 'searchDeals' })
  assert.deepEqual(matchRoute('GET', `/crm-api/v1/deals/${ID}/attachments`), { name: 'listDealAttachments', id: ID })
  assert.deepEqual(matchRoute('POST', '/crm-api/v1/notes'), { name: 'createNotes' })
  assert.deepEqual(matchRoute('POST', '/crm-api/v1/tasks'), { name: 'createTask' })
  assert.deepEqual(matchRoute('GET', '/crm-api/v1/products'), { name: 'listProducts' })
  assert.deepEqual(matchRoute('POST', '/crm-api/v1/invoices'), { name: 'createInvoice' })
  assert.equal(ROUTE_SCOPES.searchDeals, 'deals:read')
  assert.equal(ROUTE_SCOPES.createNotes, 'notes:write')
  assert.equal(ROUTE_SCOPES.createInvoice, 'invoices:write')
  apiError(() => matchRoute('GET', '/crm-api/v1/deals/search'), 405)
  apiError(() => matchRoute('GET', '/crm-api/v1/contacts/search'), 404)
  apiError(() => matchRoute('GET', `/crm-api/v1/contacts/${ID}/attachments`), 404)
  apiError(() => matchRoute('POST', '/crm-api/v1/deals/search/otro'), 404)
})

test('contacto: correo obligatorio y normalizado; campos personalizados como texto (null o "" los vacían)', () => {
  assert.deepEqual(parseContactInput({ email: ' Ana@Example.com ', first_name: 'Ana', custom_fields: { documento: 123, acepta: true, vacio: null, borrar: '' } }), {
    email: 'ana@example.com', first_name: 'Ana', last_name: undefined, phone: undefined, owner_email: undefined,
    custom_fields: { documento: '123', acepta: 'true', vacio: null, borrar: null },
  })
  apiError(() => parseContactInput({ first_name: 'Ana' }), 422)
  apiError(() => parseContactInput({ email: 'no-es-correo' }), 422)
  apiError(() => parseContactInput({ email: 'a@b.co', custom_fields: ['x'] }), 422)
  apiError(() => parseContactInput({ email: 'a@b.co', custom_fields: { x: { y: 1 } } }), 422)
  apiError(() => parseContactInput({ email: 'a@b.co', first_name: 5 }), 422)
  apiError(() => parseContactInput([]), 400)
})

test('negocio: al crear exige nombre y pipeline; al editar solo lo que cambia', () => {
  const created = parseDealInput({ name: 'Visa familia', amount: 1500000, pipeline: 'Ventas', contact_ids: [ID, ID] }, false)
  assert.equal(created.amount, 1500000)
  assert.deepEqual(created.contact_ids, [ID])
  assert.deepEqual(parseDealInput({ stage: 'Ganado' }, true).stage, 'Ganado')
  apiError(() => parseDealInput({ pipeline: 'Ventas' }, false), 422)
  apiError(() => parseDealInput({ name: 'X', pipeline: 'Ventas', amount: 10.5 }, false), 422)
  apiError(() => parseDealInput({ name: 'X', pipeline: 'Ventas', amount: -1 }, false), 422)
  apiError(() => parseDealInput({ name: 'X', pipeline: 'Ventas', contact_ids: ['x'] }, false), 422)
  apiError(() => parseDealInput({ contact_ids: [ID] }, true), 422)
  apiError(() => parseDealInput({ pipeline: 'Otro' }, true), 422)
})

test('contacto por id: solo lo que cambia, también el correo', () => {
  const patch = parseContactPatch({ email: 'Nuevo@Example.com', custom_fields: { motivo_de_proxima_llamada: 'Seguimiento', vigencia_visa: '' } })
  assert.equal(patch.email, 'nuevo@example.com')
  assert.deepEqual(patch.custom_fields, { motivo_de_proxima_llamada: 'Seguimiento', vigencia_visa: null })
  assert.equal(parseContactPatch({ custom_fields: { x: null } }).custom_fields.x, null)
  apiError(() => parseContactPatch({}), 422)
  apiError(() => parseContactPatch({ custom_fields: {} }), 422)
  apiError(() => parseContactPatch({ email: 'no-es-correo' }), 422)
})

test('fechas: milisegundos Unix (Retell, HubSpot) o ISO; el día en Bogotá', () => {
  assert.equal(instant(1762527845123, 't'), '2025-11-07T15:04:05.123Z')
  assert.equal(instant('1762527845123', 't'), '2025-11-07T15:04:05.123Z')
  assert.equal(instant('2026-11-07T10:00:00-05:00', 't'), '2026-11-07T15:00:00.000Z')
  assert.equal(instant(undefined, 't'), undefined)
  apiError(() => instant('mañana', 't'), 422)
  apiError(() => instant(5, 't'), 422)
  assert.equal(calendarDay('2026-11-07', 'd'), '2026-11-07')
  // 02:00 UTC del 8 de noviembre = 21:00 del 7 en Bogotá.
  assert.equal(calendarDay(Date.UTC(2026, 10, 8, 2), 'd'), '2026-11-07')
  apiError(() => calendarDay('2026-13-45', 'd'), 422)
})

test('nota: texto escapado, párrafos y enlaces; al menos un registro', () => {
  assert.equal(textToHtml('Resumen: <b>ok</b> & listo\nAudio: https://x.co/a.mp3.\n\nFin'),
    '<p>Resumen: &#60;b&#62;ok&#60;/b&#62; &#38; listo<br>Audio: <a href="https://x.co/a.mp3">https://x.co/a.mp3</a>.</p><p>Fin</p>')
  assert.equal(textToHtml('ver https://x.co/?a="1"'), '<p>ver <a href="https://x.co/?a=">https://x.co/?a=</a>&#34;1&#34;</p>')
  const note = parseNoteInput({ body: 'Hola', timestamp: '1762527845123', deal_ids: [ID], contact_ids: [ID] })
  assert.equal(note.body_html, '<p>Hola</p>')
  assert.equal(note.created_at, '2025-11-07T15:04:05.123Z')
  assert.deepEqual(note.deal_ids, [ID])
  apiError(() => parseNoteInput({ body: 'Hola' }), 422)
  apiError(() => parseNoteInput({ deal_ids: [ID] }), 422)
})

test('tarea: prioridad al final de la descripción y responsables por correo', () => {
  const task = parseTaskInput({
    title: 'Llamar al cliente', description: 'Seguimiento', priority: 'HIGH', due_at: 1762527845123,
    assignee_email: 'Asesor@Visa.co', assignee_emails: ['asesor@visa.co', 'otro@visa.co'], contact_ids: [ID],
  })
  assert.equal(task.description, 'Seguimiento\n\nPrioridad: Alta')
  assert.deepEqual(task.assignee_emails, ['asesor@visa.co', 'otro@visa.co'])
  assert.equal(task.due_at, '2025-11-07T15:04:05.123Z')
  assert.equal(parseTaskInput({ title: 'X', priority: 'NONE' }).description, undefined)
  apiError(() => parseTaskInput({ title: 'X', priority: 'URGENTE' }), 422)
  apiError(() => parseTaskInput({ description: 'sin título' }), 422)
  apiError(() => parseTaskInput({ title: 'X', assignee_emails: ['no-es-correo'] }), 422)
})

test('factura: cliente y líneas obligatorias; open de HubSpot es emitida', () => {
  const invoice = parseInvoiceInput({
    status: 'open', contact_id: ID, issue_date: Date.UTC(2026, 10, 8, 2), items: [{ product_code: 'ASE-01', quantity: '1' }],
  })
  assert.equal(invoice.status, 'issued')
  assert.equal(invoice.issue_date, '2026-11-07')
  assert.deepEqual(invoice.items[0], {
    product_id: undefined, product_code: 'ASE-01', name: undefined, description: undefined, unit: undefined, quantity: 1,
    unit_price: undefined, discount_pct: undefined, tax_rate: undefined,
  })
  assert.equal(parseInvoiceInput({ company_id: ID, items: [{ name: 'Asesoría', unit_price: 100000, quantity: 1 }] }).status, 'draft')
  apiError(() => parseInvoiceInput({ items: [{ product_id: ID, quantity: 1 }] }), 422)
  apiError(() => parseInvoiceInput({ contact_id: ID, items: [] }), 422)
  apiError(() => parseInvoiceInput({ contact_id: ID, items: [{ name: 'Sin precio', quantity: 1 }] }), 422)
  apiError(() => parseInvoiceInput({ contact_id: ID, items: [{ product_id: ID, quantity: 0 }] }), 422)
  apiError(() => parseInvoiceInput({ contact_id: ID, status: 'paid', items: [{ product_id: ID, quantity: 1 }] }), 422)
  apiError(() => parseInvoiceInput({ contact_id: ID, issue_date: '2026-11-07', due_date: '2026-11-01', items: [{ product_id: ID, quantity: 1 }] }), 422)
})

test('búsqueda de negocios: filterGroups de HubSpot con sus nombres de propiedad', () => {
  const search = parseDealSearch({
    filterGroups: [{ filters: [
      { propertyName: 'vigencia_visa', operator: 'BETWEEN', value: '1762527845123', highValue: 1762527999999 },
      { propertyName: 'dealstage', operator: 'neq', value: 'Visa Aprobada' },
    ] }, { filters: [{ propertyName: 'hs_object_id', operator: 'IN', values: [ID] }] }],
    limit: 10, after: '20',
  })
  assert.deepEqual(search, {
    filter_groups: [
      { filters: [
        { property: 'vigencia_visa', operator: 'BETWEEN', value: '1762527845123', high_value: '1762527999999' },
        { property: 'stage_id', operator: 'NEQ', value: 'Visa Aprobada' },
      ] },
      { filters: [{ property: 'id', operator: 'IN', values: [ID] }] },
    ],
    limit: 10, offset: 20,
  })
  assert.deepEqual(parseDealSearch({}), { filter_groups: [], limit: 50, offset: 0 })
  assert.deepEqual(parseDealSearch({ filterGroups: [{ filters: [{ propertyName: 'pais_del_tramite', operator: 'HAS_PROPERTY' }] }] }).filter_groups[0].filters[0],
    { property: 'pais_del_tramite', operator: 'HAS_PROPERTY' })
  apiError(() => parseDealSearch({ filterGroups: [{ filters: [{ propertyName: 'x', operator: 'LIKE', value: 'a' }] }] }), 422)
  apiError(() => parseDealSearch({ filterGroups: [{ filters: [{ propertyName: 'x', operator: 'BETWEEN', value: '1' }] }] }), 422)
  apiError(() => parseDealSearch({ filterGroups: [{ filters: [{ propertyName: 'x', operator: 'IN', values: [] }] }] }), 422)
  apiError(() => parseDealSearch({ filterGroups: [{ filters: [{ propertyName: 'Mal Nombre', operator: 'EQ', value: 'a' }] }] }), 422)
  apiError(() => parseDealSearch({ filterGroups: [{ filters: [] }] }), 422)
  apiError(() => parseDealSearch({ filterGroups: Array(6).fill({ filters: [{ propertyName: 'x', operator: 'HAS_PROPERTY' }] }) }), 422)
  apiError(() => parseDealSearch({ limit: 500 }), 422)
})

test('paginación de las listas', () => {
  assert.deepEqual(pageParams(new URLSearchParams()), { limit: 50, offset: 0 })
  assert.deepEqual(pageParams(new URLSearchParams('limit=10&offset=20')), { limit: 10, offset: 20 })
  apiError(() => pageParams(new URLSearchParams('limit=0')), 422)
  apiError(() => pageParams(new URLSearchParams('limit=500')), 422)
  apiError(() => pageParams(new URLSearchParams('offset=-1')), 422)
})

test('errores de la base sin detalles internos', () => {
  assert.equal(apiErrorFromDatabase({ code: 'P0002', message: 'Negocio no encontrado' }).status, 404)
  assert.equal(apiErrorFromDatabase({ code: '23505', message: 'duplicate key value violates unique constraint "x"' }).status, 409)
  const invalid = apiErrorFromDatabase({ code: 'P0001', message: 'Pipeline no encontrado: Ventas' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.message, 'Pipeline no encontrado: Ventas')
  const internal = apiErrorFromDatabase({ code: 'XX000', message: 'detalle interno' })
  assert.equal(internal.status, 500)
  assert.equal(internal.message, 'Error interno')
})

test('cotización: rutas y permisos propios, título, cliente y líneas obligatorios', () => {
  assert.deepEqual(matchRoute('GET', '/functions/v1/crm-api/v1/quotes'), { name: 'listQuotes' })
  assert.deepEqual(matchRoute('POST', '/v1/quotes'), { name: 'createQuote' })
  assert.deepEqual(matchRoute('GET', `/v1/quotes/${ID}`), { name: 'getQuote', id: ID })
  assert.equal(ROUTE_SCOPES.createQuote, 'quotes:write')
  assert.equal(ROUTE_SCOPES.getQuote, 'quotes:read')
  apiError(() => matchRoute('PATCH', `/v1/quotes/${ID}`), 405)

  const quote = parseQuoteInput({
    title: ' Visa familiar ', status: 'SENT', contact_id: ID, expires_on: '2026-12-01', issue_date: '2026-11-01',
    items: [{ product_code: 'ASE', quantity: 2, discount_pct: 10 }],
  })
  assert.equal(quote.title, 'Visa familiar')
  assert.equal(quote.status, 'sent')
  assert.equal(quote.items[0].product_code, 'ASE')
  assert.equal(parseQuoteInput({ title: 'X', company_id: ID, items: [{ name: 'Algo', unit_price: 1, quantity: 1 }] }).status, 'draft')
  for (const body of [
    { contact_id: ID, items: [{ name: 'Algo', unit_price: 1, quantity: 1 }] },
    { title: 'Sin cliente', items: [{ name: 'Algo', unit_price: 1, quantity: 1 }] },
    { title: 'Sin líneas', contact_id: ID, items: [] },
    { title: 'Estado', contact_id: ID, status: 'accepted', items: [{ name: 'Algo', unit_price: 1, quantity: 1 }] },
    { title: 'Fechas', contact_id: ID, issue_date: '2026-11-10', expires_on: '2026-11-01', items: [{ name: 'Algo', unit_price: 1, quantity: 1 }] },
  ]) {
    apiError(() => parseQuoteInput(body), 422)
  }
})
