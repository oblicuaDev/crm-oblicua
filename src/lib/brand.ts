import type { RuntimeBrand } from '../../config/brand.mjs'

/**
 * Marca con la que se compiló la aplicación (brands/<BRAND>/brand.json). Los
 * logos se publican en la raíz con nombre fijo; los colores llegan como
 * variables CSS.
 */
export const brand: RuntimeBrand = __BRAND__

/** Logo sobre el color del menú lateral («sidebar»). */
export const LOGO_MENU = '/logo-menu.png'
/** Logo sobre el fondo de inicio de sesión y registro («auth»). */
export const LOGO_LOGIN = '/logo-login.png'
