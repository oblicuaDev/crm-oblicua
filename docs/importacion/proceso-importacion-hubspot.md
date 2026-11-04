# Importación de HubSpot al CRM

Cómo se llevan los datos exportados de HubSpot al modelo de Supabase, qué reglas se aplican
y cómo se ejecuta y verifica la carga. La exportación está descrita en
[informe-exportacion-hubspot.md](informe-exportacion-hubspot.md).

## Principio: no se pierde ningún dato

- Cada registro de HubSpot queda completo (todas sus propiedades y asociaciones) en
  `hubspot_archive.records`, con el ID del registro del CRM al que corresponde. Esto incluye lo que
  no tiene lugar en las tablas visibles, como las notas sin asociación o las líneas sin factura.
- Cada valor que se completa, se recorta o se deduce queda en `hubspot_archive.adjustments` con
  su valor original.
- El esquema `hubspot_archive` y el bucket `hubspot-archive` son privados: solo se acceden con la
  conexión de servicio (migración `20261109090000_hubspot_archive.sql`).

## Pasos

| Paso | Comando | Usa la red | Escribe en la base |
|---|---|---|---|
| 1. Inventario y descarga | `hubspot:inventory`, `hubspot:extract`, `hubspot:files` | HubSpot (lectura) | No |
| 0. Borrar datos de prueba (opcional) | `hubspot:clear -- --org <empresa> [--confirmar]` | Postgres y Storage | Sí, solo antes de importar |
| 0. Volver a importar | `hubspot:reset -- --org <empresa> [--confirmar]` | Postgres | Sí: borra los registros, no Storage ni la configuración |
| 2. Compresión de archivos | `hubspot:compress` | No (usa Docker) | No |
| 3. Transformación | `hubspot:transform -- --org <empresa>` | No | No |
| 4. Subida de archivos | `hubspot:upload -- --org <empresa>` | Storage | Solo Storage |
| 5. Carga | `hubspot:load -- --org <empresa> --owner <usuario>` | Postgres | Sí: registros en una transacción, archivo histórico en lotes |
| 5. Carga sin el pooler | `hubspot:load-remote -- --org <empresa> --owner <usuario> [--archivo-base <archive.csv>]` | Storage (HTTPS) y Postgres | Igual que `hubspot:load` |
| 6. Verificación | `hubspot:verify -- --org <empresa>` | Postgres | No |
| 7. Limpieza de Storage | `hubspot:prune -- --org <empresa> [--confirmar]` | Postgres y Storage | Solo Storage |

- **3 · Transformación** genera `.import/carga/`: un CSV por tabla, el archivo histórico, los ajustes y
  `reporte-transformacion.md`. Los IDs son UUID v5 de la empresa destino más el ID de HubSpot: la
  misma entrada produce siempre los mismos IDs, y la carga rechaza una transformación hecha para
  otra empresa.
- **Usuarios:** `.import/usuarios-a-crear.csv` lista una fila por persona. La primera columna es el
  correo del usuario en el CRM; la tercera, los otros correos con los que aparece en HubSpot (Gmail y
  corporativo). La transformación asigna los registros de todos esos correos a ese usuario.
- **0 · Borrar datos de prueba:** sin `--confirmar` solo muestra qué borraría. Conserva usuarios,
  pipelines, campos personalizados, tipos de tarea y webhooks, y se niega si la empresa ya tiene
  datos importados.
- **0 · Volver a importar** (`reset.sql`): borra contactos, empresas, negocios, actividades,
  tareas, facturas, cotizaciones, productos, adjuntos, comentarios y sus relaciones. Conserva usuarios, configuración (campos y
  sus cajas, pipelines, sedes, métodos de pago, ajustes de factura), el archivo histórico (la carga lo
  actualiza) y los archivos de Storage (los ids y rutas son deterministas, así que la carga los
  vuelve a enlazar y `hubspot:upload` solo sube los nuevos). Borra con
  `session_replication_role = replica`: sin auditoría ni revisión de llaves foráneas fila por fila,
  que superaba el tiempo límite. Los webhooks no avisan de un borrado.
- **4 · Subida:** primero lista lo que ya está en Storage y solo envía lo que falta, con 3 subidas
  en paralelo; con más, la API de Storage agota sus conexiones («Too many connections»).
- **5 · Carga** (`scripts/hubspot/import/load.sql`): los registros del CRM entran en una
  transacción, así que si algo falla se revierte completa. El archivo histórico entra después, en
  lotes de 10.000 con commit propio. Antes de cada lote espera a que el WAL baje de 3 GB y se
  detiene si la base más el WAL superan 6 GB: cargarlo de una vez llenó el disco de 8 GB (ver
  «Carga en producción»). El staging es `UNLOGGED` para no escribir WAL. Se puede repetir sin
  duplicar registros y continúa donde quedó. Antes de insertar:
  - se detiene si faltan archivos en Storage o si un número de factura ya existe en la empresa;
  - si la empresa ya tiene datos, reutiliza empresas con el mismo dominio, productos con el mismo
    nombre o código, pipelines, etapas y campos personalizados con la misma clave. Si un campo
    existe con otro tipo, la carga se detiene.
- **5 · Carga sin el pooler** (`load-remote.mjs`): convierte los CSV en NDJSON, los sube a
  Storage (`hubspot-archive/_carga/…`) y la base los descarga con la extensión `http` dentro de la
  red de Supabase; luego ejecuta el mismo `load.sql` y borra los archivos temporales. Sirve cuando el
  Session pooler va lento (el 2026-10-30 llegaban 9 KB/s: 500 MB eran más de 15 horas; así tardó 5
  minutos). Con `--archivo-base` solo envía las filas del archivo histórico que cambiaron frente a la
  carga anterior.
- **Campos:** la carga respeta los campos que ya tiene la cuenta (etiqueta, tipo, caja y orden) y
  solo crea los que faltan, en la caja que indica la transformación. Las listas reciben las opciones
  nuevas que traiga HubSpot. Los archivos de una propiedad de archivo van a su campo de tipo
  «Archivos». «Contraseña del cliente» va a un campo solo para administradores
  (`20261123090000_admin_only_custom_fields.sql`).
- Durante la carga se pausan los disparadores que no corresponden a datos históricos: webhooks,
  notificaciones de tareas, calendario de Google, asociación automática por dominio y actividades
  de «asociación». La última actividad de contactos, empresas y negocios se calcula al final con
  las mismas reglas de la base.
- **6 · Verificación** escribe `informe-importacion-hubspot.md`. Compara:
  - cantidades de origen y destino;
  - que cada registro importado exista en su tabla;
  - una muestra aleatoria campo por campo (20 registros por objeto; `--muestra` lo cambia).

Variables en `.env.local` (ver `.env.example`):

- `HUBSPOT_IMPORT_DB_URL`: cadena del **Session pooler** (Connect → Session pooler, puerto 5432) con
  la contraseña de la base. No usar el Transaction pooler: la carga necesita una sesión completa.
- `HUBSPOT_IMPORT_SUPABASE_URL` y `HUBSPOT_IMPORT_SERVICE_KEY`: para subir los archivos.

El usuario `--owner` debe ser superadmin o admin activo de la empresa destino.

## Antes de cargar en producción

1. Hacer una copia de seguridad de la base. Es la forma de deshacer la carga completa.
2. Crear en el CRM los usuarios de los asesores. Los registros se asignan al usuario con el mismo
   correo del propietario de HubSpot; los que no tengan usuario quedan con el usuario de
   importación, y el propietario original queda en el campo «Propietario en HubSpot».
3. Congelar HubSpot, o repetir descarga → transformación → carga al final. La carga es repetible
   e ignora lo que ya existe; los registros modificados en HubSpot después de la primera carga no
   se actualizan.

## Reglas de transformación

Las decisiones están en `scripts/hubspot/import/shared.mjs` (`DECISIONS`) y se repiten en cada
reporte de transformación. En resumen:

| Tema | Regla |
|---|---|
| Contactos sin correo | Correo provisional `sin-correo.<id>@hubspot-importacion.invalid` (dominio reservado, nunca recibe correo). |
| Contactos sin nombre, apellido o teléfono | «(Sin nombre)», «(Sin apellido)»; el móvil si existe o «Sin teléfono». El campo «Datos completados al importar» indica qué se llenó. |
| Duplicados | No hay correos repetidos en el origen; no se fusiona nada. |
| Empresas | Sin nombre: el dominio. Dominio de correo gratuito (no admitido): dominio provisional `.invalid`, con el original en los ajustes. |
| Negocios sin contacto | Se vinculan con el contacto cuyo nombre coincide con «Nombre Apellidos - Negocio», solo si hay uno; quedan marcados en «Contacto vinculado por nombre». |
| Moneda | Pesos enteros. Ningún negocio en USD tiene valor; la moneda queda en un campo. |
| Etapas inexistentes | Etapa «Sin etapa en HubSpot». |
| Actividades | Se cargan en el negocio, si no en el contacto, si no en la empresa; los demás registros asociados quedan vinculados entre sí. Las que no tienen asociación quedan solo en el archivo histórico. |
| Textos largos | Las notas de más de 19.900 caracteres se dividen en partes; no se recorta nada. |
| Tareas | Prioridad y responsable de HubSpot al final de la descripción; tipo «Por hacer» para las tareas genéricas. |
| Facturas | Las 9 propiedades personalizadas (cédula, vendedor, método de pago…) van en las notas. Sin cliente: se crea el contacto con los datos de la factura. |
| Archivos | Formatos no admitidos (.ogg, .mp4, .heic, .tmp) dentro de un .zip; los de más de 20 MB en el bucket `hubspot-archive`. |
| Peso de los archivos | `hubspot:compress` reduce los PDF a 150 ppp (Ghostscript) y las imágenes a 2.400 px, calidad 82 (ImageMagick), en Docker. Se usa la versión liviana solo si ahorra al menos 10 % y el PDF conserva todas sus páginas. Los originales quedan intactos en `.import/archivos/` como respaldo; `compresion.csv` registra cada archivo. |
| Propiedades personalizadas | Se crean como campos personalizados con la misma clave; las listas usan la etiqueta visible, no el valor interno de HubSpot. `contrasena_del_cliente` no se migra. |
| Cédula | `numero_de_cedula` va al campo existente `documento_de_identidad` (solo dígitos) quitando puntos, espacios y caracteres invisibles. Los pasaportes y los NIT con guion se conservan tal cual en «Número de documento». |

## Ensayos en local (2026-10-28)

Con la exportación del 2026-10-28, sobre Supabase local con todas las migraciones, se cargó en
una empresa vacía y en una copia de «Visa Fácil Internacional» (pipeline «Ventas» y campo
`documento_de_identidad` existentes):

- **Compresión:** los archivos bajaron de 3,66 GB a 1,56 GB (57 % menos). Todos quedan por debajo
  de 20 MB, así que van como adjuntos de su registro.
- **Carga:** tarda unos 60 s. Las 15 tablas coinciden con lo esperado y ningún registro importado
  falta en su tabla. Repetir la carga no duplica nada.
- **Muestra:** 0 diferencias en 560 comparaciones campo por campo.
- **Efectos secundarios:** no se generaron webhooks, notificaciones ni actividades de asociación,
  y todos los disparadores quedaron activos.
- **Protecciones probadas:** la carga se detiene sin cambios si faltan archivos o si la
  transformación es de otra empresa; el borrado se niega sobre una empresa ya importada.
- **Pruebas SQL del repositorio:** las 25 pasan con la carga encima.

## Carga en producción (2026-10-28/29)

Proyecto `oblicua-crm`, empresa «Visa Fácil Internacional», con la descarga del 2026-10-28.
El resultado está en [informe-importacion-hubspot.md](informe-importacion-hubspot.md): ningún
registro importado falta en su tabla y la muestra no tiene diferencias en 560 comparaciones.

- **Usuarios:** se crearon 36 asesores con perfil pendiente, sin enviarles correo. Hay 11 por
  confirmar con el cliente; sus registros quedaron con el usuario de importación y el propietario
  original en «Propietario en HubSpot».
- **Incidente:** el primer intento cargaba todo en una sola transacción. El WAL llenó el disco de
  8 GB (cómputo Micro, con tope de gasto) y Postgres se reinició: el CRM estuvo caído unos 3
  minutos y la transacción se revirtió sin dejar datos. Se limpió el staging, se hizo `VACUUM` y la
  carga pasó al esquema por lotes descrito arriba. La carga final tardó 13 minutos.
- **Conexión:** el rol `postgres` tiene `statement_timeout` de 2 minutos; la carga lo desactiva
  solo en su sesión. Enviar los 490 MB de CSV por el Session pooler toma unos 10 minutos.

## Segunda carga en producción (2026-10-30/31)

Se volvió a importar todo para tomar la estructura nueva de campos del CRM (cajas de la ficha,
«Carpeta digital», «Foto del pasaporte») y los datos de HubSpot al día. La descarga del 2026-10-28
quedó en `.import/respaldo/2026-10-28/`.

- **Descarga:** completa, con las propiedades estándar de la ficha (empresa, dirección, ciudad,
  código postal y estado del contacto; último contacto, tipo de negocio, prioridad y motivo de cierre
  perdido del negocio) y «Contraseña del cliente». Desde el 28 había 35 contactos, 5 negocios, 213
  notas, 71 tareas y 39 facturas nuevos, y 113 archivos nuevos.
- **Archivos:** 6.648 quedaron en su campo (5.848 fotos del pasaporte y 800 en la Carpeta digital);
  557 son adjuntos de actividades. No se volvió a subir ninguno de los anteriores.
- **Usuarios** (exportación de usuarios de HubSpot del 2026-10-29, que el cliente dio como
  referencia de quién está activo): los 20 usuarios activos de HubSpot quedan activos con su correo
  de HubSpot (10 pasaron del correo corporativo al de Gmail). Los usuarios corporativos que son la
  misma persona quedaron como alias en `usuarios-a-crear.csv` (Esteban Riaño, Antonio Marín, Karen
  Riaño —también los de felipegomez@—, Valentina Bautista, Maria Pgonzalez, Juan Latorre). Andrés
  Latorre, Juan Arboleda (soporte@oblicua.co) y Julie Ibarra (proyectos@oblicua.co) son
  superadministradores. Los 29 asesores históricos quedaron desactivados: sus registros conservan su
  nombre como propietario.
- **Carga:** con `hubspot:load-remote`, 5 minutos. Verificación: 0 registros faltantes y 0
  diferencias en la muestra.

