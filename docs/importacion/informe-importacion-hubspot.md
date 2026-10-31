# Informe de importación de HubSpot

Generado: 2026-10-31T05:12:40.213Z. Empresa destino: `27e4acb2-c8a1-43ad-884e-6f3345f791b0`.

- Registros importados que no existen en su tabla: **0** (debe ser 0).
- Diferencias en la muestra: **0** de 560 comparaciones (20 registros por objeto).
- Ajustes documentados con su valor original: **53.671** (`hubspot_archive.adjustments`).

## Origen y destino por objeto de HubSpot

Todo registro de HubSpot queda en `hubspot_archive.records`, se haya cargado o no en las tablas del CRM.

| Objeto | En HubSpot | En el archivo histórico | Cargados en el CRM | Solo en el archivo |
|---|---:|---:|---:|---:|
| Contactos | 41.700 | 41.700 | 41.700 | 0 |
| Empresas | 855 | 855 | 855 | 0 |
| Negocios | 42.303 | 42.303 | 42.303 | 0 |
| Notas | 350.247 | 350.247 | 62.778 | 287.469 |
| Llamadas | 2 | 2 | 0 | 2 |
| Reuniones | 61 | 61 | 59 | 2 |
| Correos | 13 | 13 | 11 | 2 |
| WhatsApp | 1 | 1 | 1 | 0 |
| Tareas | 6.615 | 6.615 | 6.615 | 0 |
| Productos | 113 | 113 | 113 | 0 |
| Facturas | 5.559 | 5.559 | 5.559 | 0 |
| Líneas de factura | 13.564 | 13.564 | 6.590 | 6.974 |

## Filas en el CRM frente a la transformación

| Tabla | Esperado | En el CRM | Estado |
|---|---:|---:|---|
| Contactos | 41.702 | 41.702 | coincide |
| Empresas | 855 | 855 | coincide |
| Negocios | 42.303 | 42.303 | coincide |
| Actividades (notas, reuniones, correos, WhatsApp) | 63.058 | 63.058 | coincide |
| Tareas | 6.615 | 6.615 | coincide |
| Responsables de tareas | 6.615 | 6.615 | coincide |
| Productos | 113 | 113 | coincide |
| Facturas | 5.559 | 5.559 | coincide |
| Líneas de factura | 6.590 | 6.590 | coincide |
| Adjuntos | 7.205 | 7.205 | coincide |
| Contacto ↔ empresa | 1.863 | 1.863 | coincide |
| Negocio ↔ contacto | 35.597 | 35.597 | coincide |
| Negocio ↔ empresa | 37 | 37 | coincide |
| Tarea ↔ contacto/empresa/negocio | 7.216 | 7.216 | coincide |
| Valores de campos personalizados | 630.495 | 630.495 | coincide |

- Archivos en Storage: 7.215 adjuntos y 0 en el bucket del archivo histórico.
- Actividades de adjunto creadas por el CRM al registrar archivos: 6.648.
- Negocios con al menos un contacto: 35.580 de 42.303.
- Contactos asignados a un usuario del CRM distinto del de importación: 4.615.

## Muestra campo por campo

«Ajustado» es una diferencia esperada: la regla aplicada y el valor original están en el archivo de ajustes.

| Objeto | Campo | Coincide | Ajustado | Diferente |
|---|---|---:|---:|---:|
| Contactos | nombre | 20 | 0 | 0 |
| Contactos | apellido | 20 | 0 | 0 |
| Contactos | correo | 20 | 0 | 0 |
| Contactos | teléfono | 6 | 14 | 0 |
| Contactos | cédula | 20 | 0 | 0 |
| Contactos | fecha de creación | 20 | 0 | 0 |
| Contactos | adjuntos | 20 | 0 | 0 |
| Empresas | nombre | 13 | 7 | 0 |
| Empresas | dominio | 20 | 0 | 0 |
| Negocios | nombre | 20 | 0 | 0 |
| Negocios | valor | 20 | 0 | 0 |
| Negocios | etapa | 20 | 0 | 0 |
| Negocios | contactos asociados | 4 | 16 | 0 |
| Negocios | correo del asesor | 20 | 0 | 0 |
| Notas | texto | 20 | 0 | 0 |
| Notas | fecha | 20 | 0 | 0 |
| Notas | registro asociado | 20 | 0 | 0 |
| Tareas | asunto | 20 | 0 | 0 |
| Tareas | estado | 20 | 0 | 0 |
| Tareas | vencimiento | 20 | 0 | 0 |
| Tareas | contactos asociados | 20 | 0 | 0 |
| Facturas | número | 20 | 0 | 0 |
| Facturas | estado | 20 | 0 | 0 |
| Facturas | total | 20 | 0 | 0 |
| Facturas | líneas | 20 | 0 | 0 |
| Productos | nombre | 20 | 0 | 0 |
| Productos | código | 20 | 0 | 0 |
| Productos | precio | 20 | 0 | 0 |

Los valores comparados están en `.import/carga/verificacion-muestras.csv` (contiene datos personales; no se versiona).
