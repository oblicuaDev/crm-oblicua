export const MAX_LOGO_BYTES = 200 * 1024

export function normalizeNit(value: string) {
  return value.replace(/[.\s]/g, '')
}

export function isValidNit(value: string) {
  return /^\d{6,15}(-\d)?$/.test(normalizeNit(value))
}

export async function validateLogo(file: File) {
  if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
    throw new Error('El logo debe pesar como máximo 200 KB y no estar vacío.')
  }
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (!((file.type === 'image/png' && png) || (file.type === 'image/jpeg' && jpg))) {
    throw new Error('Selecciona una imagen JPG o PNG válida.')
  }
}

export function authErrorMessage(error: unknown) {
  const code = (error as { code?: string })?.code
  const messages: Record<string, string> = {
    invalid_credentials: 'El correo o la contraseña no son correctos.',
    email_not_confirmed: 'Confirma tu correo antes de iniciar sesión.',
    user_already_exists: 'Ya existe una cuenta con este correo. Inicia sesión.',
    weak_password: 'La contraseña no cumple los requisitos de seguridad.',
    over_email_send_rate_limit: 'Se han solicitado demasiados correos. Espera unos minutos.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
    signup_disabled: 'El registro está deshabilitado temporalmente.',
    unexpected_failure: 'No pudimos crear la cuenta. Revisa los datos de la empresa; el NIT puede estar registrado.',
  }
  return (code ? messages[code] : undefined) ?? 'No se pudo completar la solicitud. Revisa tu conexión e inténtalo de nuevo.'
}
