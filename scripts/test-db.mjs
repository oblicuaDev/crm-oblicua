// Corre las pruebas de supabase/tests/ contra una base LOCAL con todas las
// migraciones (supabase start). Cada archivo es un script que lanza una
// excepción si algo falla y termina en rollback: pasa si psql termina sin error.
//
//   npm run test:db                     base de supabase start (puerto 54322)
//   TEST_DB_URL=postgresql://… npm run test:db
//
// Se niega a correr contra una base que no sea local: las pruebas escriben.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const url = process.env.TEST_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) {
  console.error('TEST_DB_URL debe apuntar a una base local (127.0.0.1 o localhost).')
  process.exit(1)
}

const dir = 'supabase/tests'
const files = readdirSync(dir).filter((file) => file.endsWith('.sql')).sort()
const failed = []
for (const file of files) {
  const run = spawnSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', join(dir, file)], { encoding: 'utf8' })
  if (run.status === 0) {
    console.log(`✔ ${file}`)
  } else {
    failed.push(file)
    console.log(`✖ ${file}\n${(run.stderr || run.stdout || run.error?.message || '').trim().split('\n').slice(0, 6).join('\n')}`)
  }
}
console.log(`\n${files.length - failed.length} de ${files.length} pruebas de base pasan`)
process.exit(failed.length ? 1 : 0)
