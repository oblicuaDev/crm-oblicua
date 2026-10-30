import type { RuntimeBrand } from '../../config/brand.mjs'
// «@brand» apunta a brands/<BRAND>/ (config/brand.mjs): Vite publica los logos
// con hash en /assets/ o los incrusta si son pequeños.
import logoMenu from '@brand/logo-menu.webp'
import logoLogin from '@brand/logo-login.webp'

/** Marca con la que se compiló la aplicación (brands/<BRAND>/brand.json); los colores llegan como variables CSS. */
export const brand: RuntimeBrand = __BRAND__

/** Logo sobre el color del menú lateral («sidebar»). */
export const LOGO_MENU = logoMenu
/** Logo sobre el fondo de inicio de sesión y registro («auth»). */
export const LOGO_LOGIN = logoLogin
