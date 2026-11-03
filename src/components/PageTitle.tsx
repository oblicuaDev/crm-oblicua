import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { brand } from '../lib/brand'

const APP_NAME = brand.name

// Del más específico al más general: gana el primero que coincide.
const TITLES: [RegExp, string][] = [
  [/^\/login/, 'Iniciar sesión'],
  [/^\/register/, 'Crear cuenta'],
  [/^\/welcome/, 'Bienvenida'],
  [/^\/forgot-password/, 'Recuperar contraseña'],
  [/^\/reset-password/, 'Nueva contraseña'],
  [/^\/join/, 'Unirse al equipo'],
  [/^\/contacts\/.+/, 'Contacto'],
  [/^\/contacts/, 'Contactos'],
  [/^\/companies\/.+/, 'Empresa'],
  [/^\/companies/, 'Empresas'],
  [/^\/deals\/.+/, 'Negocio'],
  [/^\/deals/, 'Negocios'],
  [/^\/quotes\/new/, 'Nueva cotización'],
  [/^\/quotes\/.+\/edit/, 'Editar cotización'],
  [/^\/quotes\/.+/, 'Cotización'],
  [/^\/quotes/, 'Cotizaciones'],
  [/^\/invoices\/new/, 'Crear factura'],
  [/^\/invoices\/.+\/edit/, 'Editar factura'],
  [/^\/invoices\/.+\/document/, 'Documento de factura'],
  [/^\/invoices\/.+/, 'Factura'],
  [/^\/invoices/, 'Facturas'],
  [/^\/tasks/, 'Tareas'],
  [/^\/reports/, 'Informes'],
  [/^\/settings/, 'Configuración'],
  [/^\/$/, 'Inicio'],
]

/** Título de la pestaña según la pantalla: «Facturas · Oblicua CRM» (nombre de la marca). */
export default function PageTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const section = TITLES.find(([pattern]) => pattern.test(pathname))?.[1]
    document.title = section ? `${section} · ${APP_NAME}` : APP_NAME
  }, [pathname])
  return null
}
