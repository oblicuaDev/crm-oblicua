/**
 * Proveedores de correo gratuito: no identifican a una empresa. Solo el dominio
 * exacto con su extensión (gmail.com, hotmail.es, yahoo.com.co), para no
 * bloquear subdominios corporativos. Debe coincidir con
 * oblicua_private.is_free_email_domain en la base de datos.
 */
const FREE_PROVIDERS = new RegExp('^(' + [
  'gmail', 'googlemail', 'yahoo', 'ymail', 'rocketmail', 'hotmail', 'outlook', 'live', 'msn', 'passport',
  'icloud', 'me', 'mac', 'aol', 'aim', 'proton', 'protonmail', 'pm', 'tutanota', 'tuta', 'gmx', 'mail', 'email', 'inbox', 'web',
  'yandex', 'ya', 'zohomail', 'qq', '163', '126', 'sina', 'naver', 'daum', 'hanmail', 'rediffmail', 'fastmail', 'hey', 'hushmail',
  'lycos', 'rambler', 'seznam', 'libero', 'virgilio', 'wanadoo', 'laposte', 't-online', 'freenet', 'uol', 'bol',
].join('|') + ')\\.[a-z]{2,6}(\\.[a-z]{2})?$')
/** Proveedores de internet hogar (Colombia y región). */
const ISP_DOMAINS = new Set([
  'une.net.co', 'etb.net.co', 'emcali.net.co', 'epm.net.co', 'telmex.net.co',
  'cable.net.co', 'colomsat.net.co', 'prodigy.net.mx', 'terra.com.br', 'terra.com.co',
])

export function isFreeEmailDomain(domain: string): boolean {
  const value = domain.toLowerCase()
  return FREE_PROVIDERS.test(value) || ISP_DOMAINS.has(value)
}
const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Normaliza lo que escribe el usuario: «https://www.Acme.com/contacto» → «acme.com». */
export function normalizeDomain(input: string): string {
  let value = input.trim().toLowerCase()
  value = value.replace(/^[a-z]+:\/\//, '')
  value = value.split(/[/?#]/)[0]
  value = value.replace(/^www\./, '').replace(/\.$/, '')
  // Acepta correos completos y se queda con el dominio.
  if (value.includes('@')) value = value.split('@').pop() ?? ''
  return value
}

/** Devuelve un mensaje de error o null si el dominio es válido para una empresa. */
export function domainError(input: string): string | null {
  const domain = normalizeDomain(input)
  if (!domain) return 'El dominio web es obligatorio'
  if (domain.length > 253 || !DOMAIN.test(domain)) return 'Escribe un dominio válido, por ejemplo empresa.com'
  if (isFreeEmailDomain(domain)) return 'Usa el dominio web de la empresa, no un correo gratuito (Gmail, Yahoo, Hotmail, Outlook, iCloud…)'
  return null
}

/** Dominio corporativo de un correo, o null si es gratuito o inválido (misma regla que la base). */
export function companyDomainFromEmail(email: string): string | null {
  const domain = email.trim().toLowerCase().split('@')[1] ?? ''
  return domain && !domainError(domain) ? domain : null
}

/** Nombre que recibe una empresa creada automáticamente: «oblicua.co» → «Oblicua.co». */
export function companyNameFromDomain(domain: string): string {
  return domain.charAt(0).toUpperCase() + domain.slice(1)
}
