# Oblicua CRM

Oblicua CRM es una aplicación CRM desarrollada a medida en Oblicua para la operación comercial interna y la de nuestros clientes. Actualmente es un prototipo frontend navegable en español, con datos de demostración y operaciones en memoria.

## Ejecutar localmente

Requiere Node.js compatible con Vite 8 (20.19+ o 22.12+) y npm.

```sh
npm ci
npm run dev
```

Abrir la URL que muestra Vite (por defecto, http://localhost:5173).
La pantalla de acceso permite seleccionar usuarios demo. Cualquier contraseña funciona; no existe autenticación real.

```sh
npm run build    # Comprobación de TypeScript y compilación en dist/
npm run lint     # Análisis estático con Oxlint
npm run preview  # Vista local de la compilación
```

Para desplegar, el servidor debe resolver las rutas de la SPA hacia `index.html`, ya que se utiliza `BrowserRouter`.

## Funcionalidades implementadas

- Dashboard con indicadores comerciales, pipeline, contactos recientes y tareas próximas.
- Contactos y empresas con listados, filtros, creación rápida y fichas de detalle.
- Negocios con vista de lista y tablero; cambio de etapa mediante arrastrar y soltar.
- Registro de notas, llamadas, reuniones, correos y WhatsApp, con comentarios sobre actividades.
- Tareas con responsables, prioridades, vencimientos y estados.
- Cotizaciones vinculadas a negocios, con editor por pasos, catálogo de productos, descuentos, IVA y totales en COP. Aceptar una cotización desde su detalle marca el negocio como ganado.
- Búsqueda global de contactos, empresas y negocios, con normalización de acentos.
- Configuración de perfil, equipo, matriz de permisos por rol y campos personalizados.

## Arquitectura

React 19, TypeScript, Vite 8, React Router 7 y Tailwind CSS 4. No hay backend, base de datos ni integración externa de CRM.

```text
src/
  App.tsx                Rutas y control de acceso demo
  context/CrmContext.tsx Estado compartido, consultas y mutaciones
  data/seed.ts           Datos iniciales del prototipo
  types/index.ts         Modelo de dominio y cálculos de cotizaciones
  components/            Interfaz reutilizable y acciones comunes
  layouts/               Estructura de navegación
  pages/                 Dashboard y módulos del CRM
```

Las entidades y sus relaciones están tipadas. `CrmProvider` centraliza el estado mediante React Context y hooks; las pantallas consultan y modifican ese estado sin llamadas a una API.

## Estado y limitaciones conocidas

Revisión del 24 de octubre de 2026:

- Los cambios en registros, tareas, cotizaciones, permisos y perfil se pierden al recargar. Solo la sesión demo y el usuario seleccionado se guardan en `sessionStorage`.
- El acceso acepta correos desconocidos y no valida contraseñas ni el estado activo del usuario. La matriz de permisos se puede editar, pero no se aplica en las rutas ni en las mutaciones.
- Recuperación de contraseña, invitaciones y envío de cotizaciones son simulaciones. Registrar un correo o WhatsApp no envía mensajes.
- Dashboard y tareas usan el 23 de agosto de 2026 como fecha de referencia. El editor también propone un vencimiento fijo; estos valores deben revisarse antes de operar con fechas reales.
- La numeración de cotizaciones usa el tamaño del arreglo y el año 2026 fijo. No garantiza unicidad al eliminar registros y crear nuevos. Varios identificadores usan `Date.now()`.
- Los cálculos monetarios usan números de JavaScript sin una política explícita de redondeo; se necesitan validaciones de importes, descuentos y reglas de transición antes de uso operativo.
- TypeScript no tiene `strict` habilitado. No hay suite de pruebas automatizadas ni configuración de integración continua.
- Los datos iniciales incluyen nombres, correos y teléfonos; deben revisarse antes de distribuir una demo fuera del contexto previsto.

## Validación realizada

- `npm run build`: correcto.
- `npm run lint`: sin errores; cinco advertencias `react/only-export-components` en `src/components/ui.tsx` y `src/pages/quotes/QuoteDetail.tsx` por mezclar componentes con utilidades exportadas.
- Esta revisión cubre código, tipos y compilación; no constituye una prueba de todos los flujos en navegador.

## Próximos pasos sugeridos

1. Incorporar persistencia, API y autenticación real, con autorización aplicada en el servidor.
2. Validar entradas y relaciones; definir identificadores, numeración de cotizaciones y redondeo monetario.
3. Sustituir las fechas fijas y precisar qué indicadores responden al filtro de periodo del dashboard.
4. Agregar pruebas de acceso, permisos, cotizaciones y persistencia, junto con comprobaciones de build y lint en CI.
5. Completar integraciones de envío y revisar accesibilidad y comportamiento en pantallas pequeñas.
