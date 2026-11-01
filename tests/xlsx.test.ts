import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { unzipSync, strFromU8, zipSync } from 'fflate'
import { buildXlsx } from '../supabase/functions/_shared/xlsx.ts'
import { readXlsx } from '../src/lib/xlsxRead.ts'

// Archivo hecho con exceljs (antes de quitarlo): textos compartidos, texto enriquecido,
// fechas con y sin hora, booleanos, fórmulas, hipervínculos y celdas salteadas.
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/exceljs-contactos.xlsx', import.meta.url)))

test('lee las hojas en orden con sus nombres', () => {
  assert.deepEqual(readXlsx(fixture).map((sheet) => sheet.name), ['Contactos', 'Otra'])
})

test('lee cada tipo de celda como texto', () => {
  const rows = readXlsx(fixture)[0].rows
  assert.deepEqual(rows.get(1), ['Correo electrónico *', 'Nombre *', 'Apellido *', 'Número telefónico *', 'Fecha de cita', 'Activo', 'Notas'])
  assert.deepEqual(rows.get(2), ['ana@empresa.test', 'Ana', 'Pérez & Cía', '3001234567', '2026-11-05', 'true', 'Texto enriquecido'])
  // Fecha con hora, número guardado como número, booleano falso y el texto de un hipervínculo.
  assert.deepEqual(rows.get(3), ['  luis@empresa.test ', 'Luis', '<García>', '3109876543', '2026-01-31 14:30', 'false', 'enlace'])
  // La fila vacía no aparece; la fórmula vale su resultado y las celdas salteadas quedan vacías.
  assert.equal(rows.has(4), false)
  assert.deepEqual(rows.get(5), ['carlos@empresa.test', 'Carlos', 'Ruiz', '2', '', '', 'línea1\nlínea2'])
})

test('lee lo que escribe el escritor de la plantilla', () => {
  const bytes = buildXlsx([{
    name: 'Negocios', header: 'dark', inputRows: 10,
    columns: [{ header: 'Nombre *' }, { header: 'Valor', type: 'money' }, { header: 'Cierre', type: 'date' }, { header: 'Etapa', choices: ['Nuevo', 'Ganado'] }],
    rows: [['Visa «A» & <B>', 1450000, 46331, 'Nuevo'], [null, null, null, 'Ganado']],
  }], (files) => zipSync(files))
  const [sheet] = readXlsx(bytes)
  assert.equal(sheet.name, 'Negocios')
  assert.deepEqual(sheet.rows.get(1), ['Nombre *', 'Valor', 'Cierre', 'Etapa'])
  // 46331 es el número de serie de Excel del 5 de noviembre de 2026.
  assert.deepEqual(sheet.rows.get(2), ['Visa «A» & <B>', '1450000', '2026-11-05', 'Nuevo'])
  assert.deepEqual(sheet.rows.get(3), ['', '', '', 'Ganado'])
})

test('la plantilla lleva listas desplegables solo donde caben', () => {
  const bytes = buildXlsx([{
    name: 'Contactos', inputRows: 1000,
    columns: [{ header: 'Tipo', choices: ['Turismo', 'Estudio'], allowBlank: false }, { header: 'Con coma', choices: ['a, b', 'c'] }, { header: 'Fecha', type: 'date' }],
    rows: [],
  }], (files) => zipSync(files))
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])
  assert.match(xml, /<dataValidation type="list" allowBlank="0" showErrorMessage="1" sqref="A2:A1001"><formula1>"Turismo,Estudio"<\/formula1>/)
  assert.doesNotMatch(xml, /sqref="B2/)
  assert.match(xml, /<col min="3" max="3"[^>]* style="8"\/>/)
})

test('un archivo que no es Excel da un error claro', () => {
  assert.throws(() => readXlsx(new TextEncoder().encode('nombre,correo')), /no es un Excel/)
  assert.throws(() => readXlsx(zipSync({ 'hola.txt': new Uint8Array([1]) })), /no es un Excel/)
})
