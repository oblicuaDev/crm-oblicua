import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import {
  ApiError, ROUTE_SCOPES, apiErrorFromDatabase, blockedTarget, matchRoute, pageParams, parseContactInput, parseDealInput,
  sameSecret, signWebhook, truncate, webhookHeaders,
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
})

test('contacto: correo obligatorio y normalizado; campos personalizados como texto', () => {
  assert.deepEqual(parseContactInput({ email: ' Ana@Example.com ', first_name: 'Ana', custom_fields: { documento: 123, acepta: true, vacio: null } }), {
    email: 'ana@example.com', first_name: 'Ana', last_name: undefined, phone: undefined, owner_email: undefined,
    custom_fields: { documento: '123', acepta: 'true', vacio: '' },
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
