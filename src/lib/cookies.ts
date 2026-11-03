const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

/** Preferencias de este navegador: duran un año desde la última vez que se usan. */
export function writeCookie(name: string, value: string) {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${ONE_YEAR_SECONDS}; Path=/; SameSite=Lax${secure}`
}

/** Lee la cookie y renueva su plazo. */
export function readCookie(name: string) {
  const saved = document.cookie.split('; ').find((item) => item.startsWith(`${name}=`))
  if (!saved) return undefined
  const value = decodeURIComponent(saved.slice(name.length + 1))
  writeCookie(name, value)
  return value
}
