import assert from 'node:assert/strict'
import test from 'node:test'
import { isValidNit, normalizeNit, validateLogo, MAX_LOGO_BYTES } from '../src/lib/registration.ts'

test('normaliza NIT y rechaza entradas inválidas', () => {
  assert.equal(normalizeNit('900.123.456-7'), '900123456-7')
  assert.equal(isValidNit('900.123.456-7'), true)
  assert.equal(isValidNit('900123456'), true)
  for (const value of ['', 'abc', '123', '900-12', '900/123/456']) assert.equal(isValidNit(value), false)
})

test('logo acepta PNG y JPEG por tipo y firma; rechaza contenido falso', async () => {
  await validateLogo(new File([new Uint8Array([137,80,78,71,13,10,26,10])], 'logo.png', { type: 'image/png' }))
  await validateLogo(new File([new Uint8Array([255,216,255,224])], 'logo.jpg', { type: 'image/jpeg' }))
  await assert.rejects(validateLogo(new File(['<svg/>'], 'logo.png', { type: 'image/png' })), /JPG o PNG/)
  await assert.rejects(validateLogo(new File([new Uint8Array([255,216,255])], 'logo.gif', { type: 'image/gif' })), /JPG o PNG/)
})

test('logo rechaza archivo vacío o mayor de 200 KB', async () => {
  await assert.rejects(validateLogo(new File([], 'empty.png', { type: 'image/png' })), /200 KB/)
  await assert.rejects(validateLogo(new File([new Uint8Array(MAX_LOGO_BYTES + 1)], 'large.png', { type: 'image/png' })), /200 KB/)
  const bytes = new Uint8Array(MAX_LOGO_BYTES)
  bytes.set([137,80,78,71,13,10,26,10])
  await validateLogo(new File([bytes], 'limit.png', { type: 'image/png' }))
})
