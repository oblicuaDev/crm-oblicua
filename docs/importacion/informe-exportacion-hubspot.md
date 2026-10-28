# Informe de exportación de HubSpot

Generado: 2026-10-28T18:38:29.305Z. Inventario de la cuenta: 2026-10-28T17:32:58.084Z.

Los archivos están en `.import/exportacion/` (fuera del control de versiones porque contienen datos personales).
Cada objeto tiene su carpeta con un CSV de registros y un CSV por cada tipo de asociación;
`referencias/` tiene propietarios, pipelines y propiedades personalizadas, y `manifiesto.json`
las columnas, cantidades y el SHA-256 de cada archivo. Los CSV están en UTF-8 con BOM.

## Objetos y cantidades

| Objeto | Exportados | En HubSpot (inventario) | Diferencia | En papelera (no exportados) | Descarga completa |
|---|---:|---:|---:|---:|---|
| Contactos (`contacts`) | 41.660 | 41.660 | 0 | 3 | sí (2026-10-28 17:17 UTC) |
| Empresas (`companies`) | 855 | 855 | 0 | 0 | sí (2026-10-28 17:15 UTC) |
| Negocios (`deals`) | 42.297 | 42.297 | 0 | 0 | sí (2026-10-28 17:17 UTC) |
| Notas (`notes`) | 349.977 | 349.977 | 0 | 14 | sí (2026-10-28 17:32 UTC) |
| Llamadas (`calls`) | 2 | 2 | 0 | 0 | sí (2026-10-28 17:17 UTC) |
| Reuniones (`meetings`) | 61 | 61 | 0 | — | sí (2026-10-28 17:17 UTC) |
| Correos (`emails`) | 13 | 13 | 0 | 0 | sí (2026-10-28 17:17 UTC) |
| Comunicaciones (WhatsApp, SMS…) (`communications`) | 1 | 1 | 0 | — | sí (2026-10-28 17:17 UTC) |
| Tareas (`tasks`) | 6.534 | 6.534 | 0 | 8 | sí (2026-10-28 17:17 UTC) |
| Productos (`products`) | 113 | 113 | 0 | 0 | sí (2026-10-28 17:17 UTC) |
| Facturas (`invoices`) | 5.514 | 5.516 | -2 | — | sí (2026-10-28 17:17 UTC) |
| Líneas de factura (`line_items`) | 13.430 | 13.432 | -2 | 11 | sí (2026-10-28 17:18 UTC) |
| Leads (`leads`) | 0 | 0 | — | — | **no exportado** |
| `quotes` | 0 | 0 | — | — | no aplica |

Una diferencia distinta de cero indica registros creados o eliminados en HubSpot entre el inventario y la descarga: la cuenta sigue en uso.

## Revisión de integridad

| Objeto | Líneas ilegibles | IDs duplicados | Asociaciones truncadas | Propietario inexistente | Asociaciones a registros no exportados |
|---|---:|---:|---:|---:|---|
| Contactos | 0 | 0 | 0 | 0 | 0 |
| Empresas | 0 | 0 | 0 | 0 | 0 |
| Negocios | 0 | 0 | 0 | 0 | 0 |
| Notas | 0 | 0 | 0 | 0 | 0 |
| Llamadas | 0 | 0 | 0 | 0 | 0 |
| Reuniones | 0 | 0 | 0 | 0 | 0 |
| Correos | 0 | 0 | 0 | 0 | 0 |
| Comunicaciones (WhatsApp, SMS…) | 0 | 0 | 0 | 0 | 0 |
| Tareas | 0 | 0 | 0 | 0 | 0 |
| Productos | 0 | 0 | 0 | 0 | 0 |
| Facturas | 0 | 0 | 0 | 0 | 0 |
| Líneas de factura | 0 | 0 | 0 | 0 | 0 |

- Líneas de factura con `hs_product_id` que no está en los productos exportados: **0**.
- Una asociación a un registro no exportado suele apuntar a un registro en la papelera o a un objeto sin permiso de lectura.

## Relaciones disponibles para reconstruir la información

| Archivo | Relación | Vínculos |
|---|---|---:|
| `contacts/contacts__companies.csv` | Contactos → Empresas | 1.863 |
| `deals/deals__companies.csv` | Negocios → Empresas | 35 |
| `deals/deals__contacts.csv` | Negocios → Contactos | 1.202 |
| `notes/notes__deals.csv` | Notas → Negocios | 42.654 |
| `notes/notes__contacts.csv` | Notas → Contactos | 21.318 |
| `notes/notes__companies.csv` | Notas → Empresas | 68 |
| `meetings/meetings__deals.csv` | Reuniones → Negocios | 8 |
| `meetings/meetings__contacts.csv` | Reuniones → Contactos | 60 |
| `emails/emails__companies.csv` | Correos → Empresas | 7 |
| `emails/emails__contacts.csv` | Correos → Contactos | 11 |
| `emails/emails__deals.csv` | Correos → Negocios | 1 |
| `communications/communications__contacts.csv` | Comunicaciones (WhatsApp, SMS…) → Contactos | 1 |
| `tasks/tasks__contacts.csv` | Tareas → Contactos | 6.286 |
| `tasks/tasks__deals.csv` | Tareas → Negocios | 816 |
| `tasks/tasks__companies.csv` | Tareas → Empresas | 30 |
| `invoices/invoices__companies.csv` | Facturas → Empresas | 142 |
| `invoices/invoices__line_items.csv` | Facturas → Líneas de factura | 6.531 |
| `invoices/invoices__contacts.csv` | Facturas → Contactos | 5.513 |

Otras referencias que viajan como columnas: `hubspot_owner_id` (→ `referencias/propietarios.csv`),
`dealstage` y `pipeline` (→ `referencias/pipelines-etapas.csv`), `hs_product_id` en las líneas (→ productos)
y `email_del_asesor` en los negocios (texto libre, sin vínculo a un propietario).

## Campos no exportables y limitaciones

- **Leads**: no se exportaron (sin descargar). La cuenta no usa el objeto Leads (la API responde 403 aunque el token tenga `crm.objects.leads.read`). El cliente confirmó que sus leads son los contactos: la etapa se exporta en `lifecyclestage` y `hs_lead_status` de cada contacto.
- **Contraseña del cliente** (`contrasena_del_cliente`, contactos): excluida a propósito; no debe migrarse.
- **Archivos**: se descargaron 7.055 de 7.055 archivos referenciados (3.66 GB) en `.import/archivos/`; `archivos/indice.csv` y `archivos/referencias.csv` los vinculan con cada registro.
  - Contactos: 5.726 de 5.726 archivos (5.726 referencias).
  - Negocios: 784 de 784 archivos (784 referencias).
  - Notas: 517 de 517 archivos (517 referencias).
  - Correos: 28 de 28 archivos (28 referencias).
- **Papelera**: los registros eliminados en HubSpot no se exportan (columna «En papelera»). La API no permite consultar la papelera de reuniones, comunicaciones (whatsapp, sms…), facturas.
- **Historial**: se exportan los valores actuales; no el historial de cambios de cada propiedad ni la línea de tiempo de HubSpot.
- **Propiedades estándar**: se exportan las del mapeo al CRM y todas las personalizadas (ver `referencias/propiedades-personalizadas.csv`); las demás propiedades internas de HubSpot (analítica, cálculos automáticos) quedan fuera.
- **Excel**: 37 valores en notas superan los 32.767 caracteres por celda de Excel. El CSV conserva el texto completo; al abrirlo en Excel se corta.

## Registros incompletos

El detalle por problema, con los IDs afectados, está en `.import/reportes/calidad-datos.md` y `.import/reportes/problemas/` (`npm run hubspot:profile`).
Los hallazgos que afectan la reconstrucción de relaciones:

- Negocios sin contacto ni empresa asociados: **41.112** de 42.297. El nombre del negocio («Nombre Apellidos - Negocio») permite vincular la mayoría con un contacto.
- Notas sin contacto, empresa ni negocio: **287.469** de 349.977. La relación no existe en HubSpot (verificado con la API de asociaciones v4).
- Facturas sin negocio asociado: **5.514** de 5.514. Sin contacto ni empresa: **2**.
- Líneas que no pertenecen a ninguna factura: **6.899** de 13.430. En una muestra verificada con la API de asociaciones v4 tampoco tenían negocio ni cotización.
