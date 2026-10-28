// Funciones que llama la base (pg_net, pg_cron) sin sesión de usuario: se
// autentican con un secreto compartido en un encabezado.

/** Comparación en tiempo constante del secreto compartido. */
export function sameSecret(received: string, expected: string) {
  const a = new TextEncoder().encode(received)
  const b = new TextEncoder().encode(expected)
  let difference = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return difference === 0
}
