# Flujos de Dapta: de HubSpot a Oblicua CRM

Qué cambiar en cada flujo de Dapta de Visa Fácil para que deje de usar HubSpot.
Referencia completa de eventos, cuerpos y rutas: [webhooks-api.md](webhooks-api.md).

## Antes de empezar

1. **Llave de la API** (Configuración → Webhooks y API → Llaves) con los
   permisos `contacts:read`, `contacts:write`, `deals:read`, `deals:write`,
   `notes:write`, `tasks:write`, `invoices:read`, `invoices:write`. La crea un
   administrador que siga activo: todo lo que escriban los flujos queda a su
   nombre.
2. En cada nodo HTTP de Dapta que hoy llama a `https://api.hubapi.com/…`:
   - URL base: `https://vzztscpeefxbyxgyyzxg.supabase.co/functions/v1/crm-api/v1`
     (abajo, `{{CRM}}`).
   - Encabezado `Authorization: Bearer ocrm_…` en lugar del token de HubSpot.
   - Los nodos de plantilla de HubSpot de Dapta («Search Record», «Update
     Record», «Create Record», «Update Association») se reemplazan por nodos
     HTTP («API») normales.
   - Las respuestas vienen en `response.data` (y `response.meta` en listas), no
     en `response.results` ni `response.result`.
3. **Un destino de webhook por flujo** que hoy recibe eventos de HubSpot
   (Configuración → Webhooks y API → Crear destino), con la URL del flujo en
   Dapta (incluido su `?x-api-key=`).

### Diferencias de datos

| En HubSpot | En el CRM |
| --- | --- |
| Ids numéricos (`1246965`) | UUID (`9b2e…`) |
| El webhook llega como lista: `trigger.body.0.objectId` | Un evento por envío: `trigger.body.objectId` |
| `dealstage` = `1237878420`… | `stage_id` = UUID (tabla abajo); en la API también vale el nombre de la etapa |
| Pipeline `default` | `Proceso de Visa` |
| `hubspot_owner_id` | `owner_email` (correo del asesor); en las respuestas, `owner.email` |
| Propiedades del negocio con «Search Record» | Ya vienen en el webhook: `trigger.body.data.custom_fields.<clave>` |
| Fechas en milisegundos | Días `YYYY-MM-DD`. La API **acepta milisegundos** al escribir y al buscar |
| Opciones de lista con valor interno (`estados_unidos`) | Se guarda la etiqueta («Estados Unidos»). La API **acepta el valor interno** al escribir; al leer llega la etiqueta |
| `hs_lead_status` = `NEW`, `OPEN`, `OPEN_DEAL` | Campo `estado_del_lead` = «Nuevo», «Abierto», «Negocio abierto» |
| Archivo `archivo_asesoria_premium` (propiedad) | Adjunto del negocio: `GET {{CRM}}/deals/<id>/attachments` → el de `hubspot_property = "archivo_asesoria_premium"` |
| Producto `42392425229` | «CONSULTA DE ESTUDIO DE PERFIL», código `VFIEP` |

### Etapas del pipeline «Proceso de Visa»

| HubSpot | Etapa | `stage_id` en el CRM |
| --- | --- | --- |
| `1237878420` | Estudio de Perfil | `2a95713c-441f-53e2-9bd7-8c9b6993acc5` |
| `1277848676` | Cita Consular | `c4af998c-3ff5-5f78-9cff-9c2d1eb5ce6e` |
| `1237878426` | Visa Aprobada (ganado) | `6286db96-2905-5fc8-94db-403071f19d11` |
| `1237878427` | Visa Negada / Cancelado (perdido) | `d1e6e246-457d-5732-a06b-b3df16dc3107` |

Los ids salen de la importación; `GET {{CRM}}/pipelines` devuelve la lista
vigente.

---

## 1. Visa aprobada – Documentos Visa

Se dispara cuando un negocio pasa a Cita Consular (llamada de documentos) o a
Visa Aprobada (llamada de calificación).

**Destino de webhook:** evento `deal.propertyChange` con la propiedad
`stage_id` (Negocios → Cambio de propiedad del negocio → Etapa).

| Nodo | Cambio |
| --- | --- |
| Conditional «Llamada documentos» | `{{trigger.body.propertyValue}}` eq `c4af998c-3ff5-5f78-9cff-9c2d1eb5ce6e` |
| Conditional «Llamada calificación» | `{{trigger.body.propertyValue}}` eq `6286db96-2905-5fc8-94db-403071f19d11` |
| Search Record / Search Record 1 (negocio) | **Quitar**: país y tipo de visa están en `trigger.body.data.custom_fields.pais_del_tramite` y `.tipo_de_visa_servicio` |
| action_4 / action_4 1 (asociaciones) | **Quitar**: el contacto es `{{trigger.body.data.contact_ids[0]}}` |
| Search Record 2 / 3 (contacto) | `GET {{CRM}}/contacts/{{trigger.body.data.contact_ids[0]}}` → `response.data.first_name`, `last_name`, `email`, `phone` |
| *(nuevo, solo documentos)* | `GET {{CRM}}/deals/{{trigger.body.objectId}}/attachments?expires_in=604800` → la `url` del adjunto con `hubspot_property` = `archivo_asesoria_premium` (enlace válido 7 días) |
| Get Rows (Google Sheets) | Filtros con la etiqueta: «País del Trámite» = `pais_del_tramite` y «Tipo de Visa» = `tipo_de_visa_servicio` del webhook. **Revisar** que la hoja use las etiquetas («Estados Unidos», «VISA DE TURISMO…») y no los valores internos |
| Dapta Phone Call (variables) | `deal_id` = `{{trigger.body.objectId}}`, `contact_id` = `{{trigger.body.data.contact_ids[0]}}`, `deal_stage` = `{{trigger.body.propertyValue}}`, `documento_premium` = la URL del adjunto. En `nombre`/`contact_name` corregir `laslastname` → `last_name` |

## 2. Recepción info Visa aprobada – Documentos Visa (respuesta de Retell)

| Nodo | Cambio |
| --- | --- |
| Conditional 1 / Conditional 1 (2) | `deal_stage` eq `c4af998c-…` (documentos) y `6286db96-…` (calificación) en lugar de los ids de HubSpot |
| action_5 / action_5 1 (nota) | `POST {{CRM}}/notes` con `{"body": "Resumen de la llamada con el cliente: {{…call_summary}}\nAudio de la llamada: {{…recording_url}}", "timestamp": "{{trigger.body.call.end_timestamp}}", "deal_ids": ["{{…deal_id}}"], "contact_ids": ["{{…contact_id}}"]}` |
| Update Record 1 (negocio) | `PATCH {{CRM}}/deals/{{trigger.body.call.dynamic_variables.deal_id}}` con `{"custom_fields": {"calificacion_del_servicio": "{{…calificacion_del_servicio}}", "vigencia_visa": null}}` |

## 3. Recepción info Vencimiento Visa (respuesta de Retell)

| Nodo | Cambio |
| --- | --- |
| action_5 (nota) | `POST {{CRM}}/notes`, igual que en el flujo 2 |

## 4. Correo de bienvenida

**Destino de webhook:** evento `deal.associationChange`. Los nombres de campo
ya son los de HubSpot.

| Nodo | Cambio |
| --- | --- |
| Conditional 1 | Igual: `{{trigger.body.associationType}}` eq `DEAL_TO_CONTACT` y `{{trigger.body.associationRemoved}}` eq `false` |
| Search Record (negocio) | **Quitar**: el negocio está en `trigger.body.data` |
| Conditional 2 | `{{trigger.body.data.stage.id}}` eq `2a95713c-441f-53e2-9bd7-8c9b6993acc5` (Estudio de Perfil). El «nexists» ya no hace falta: el negocio siempre tiene etapa |
| Search Record 1 (contacto) | `GET {{CRM}}/contacts/{{trigger.body.toObjectId}}` → `response.data.email`, `first_name` |
| Send Email | País y tipo de visa: `trigger.body.data.custom_fields.pais_del_tramite` / `.tipo_de_visa_servicio` (ya vienen como etiqueta, sin `_`) |

## 5. Correo vigencia arancel (cron semanal)

| Nodo | Cambio |
| --- | --- |
| action_5 (fechas) | Sin cambios (milisegundos) |
| Obtener lista de negocios | `POST {{CRM}}/deals/search` con el **mismo cuerpo** (`fecha_vigencia_arancel` BETWEEN, `dealstage` NEQ). Agregar `"limit": 100`: HubSpot devolvía 10 por defecto. Los `NEQ` pueden quedar con los nombres «Visa Aprobada» y «Visa Negada / Cancelado» o con los UUID |
| Conditional 1 | `{{obtener_lista_de_negocios.response.meta.total}}` gt 0 |
| Loop List | Sobre `{{obtener_lista_de_negocios.response.data}}`. Si `meta.next_after` no es null hay más páginas (repetir con `"after"`) |
| Buscar contacto asociado | **Quitar**: `{{loop_list.item.contact_ids[0]}}` |
| Obtener correo | `GET {{CRM}}/contacts/{{loop_list.item.contact_ids[0]}}` → `response.data.email`, `first_name` |
| Send Email | Datos del negocio en `loop_list.item.name` y `loop_list.item.custom_fields.<clave>` (fechas `YYYY-MM-DD`) |

## 6. Llamada vigencia visa (cron, hoy apagado)

Igual que el flujo 5 con sus tres grupos de `vigencia_visa`, y además:

| Nodo | Cambio |
| --- | --- |
| Obtener tel | `GET {{CRM}}/contacts/{{loop_list.item.contact_ids[0]}}` → `response.data.phone`, `first_name`, `email` |
| Dapta Phone Call | `deal_id` = `{{loop_list.item.id}}`, `contact_id` = `{{obtener_tel.response.data.id}}`, `tiempo_vencimiento` = `{{loop_list.item.custom_fields.vigencia_visa}}`, `pais_del_tramite` = `{{loop_list.item.custom_fields.pais_del_tramite}}`, `correo` = `{{obtener_tel.response.data.email}}` (antes leía `item.properties.email`, que el negocio no tiene) |

## 7. Recepción info llamada (respuesta de Retell de la primera llamada)

`record_id` y `hs_lead_status` llegan en las variables de la llamada: quien la
inicia (la campaña de Dapta) debe pasar el **id del contacto del CRM** y el
**estado del lead del CRM** («Nuevo», «Abierto»). Ver «Pendientes».

| Nodo | Cambio |
| --- | --- |
| Conditional 1 / 2 | `hs_lead_status` eq `Nuevo` / `Abierto` (o el valor que mande la campaña) |
| action_7 (fechas) | Exportar también la fecha como texto, que es el tipo del campo en el CRM y el formato que usa la automatización de Visa Fácil: `fecha_mas_7_dias: new Date(nuevaFecha7Dias).toLocaleString('sv-SE', { timeZone: 'America/Bogota' }).slice(0, 16)` → `2026-11-20 10:30` |
| Update Record (contacto) | `PATCH {{CRM}}/contacts/{{trigger.body.call.dynamic_variables.record_id}}` con `{"email": "{{…correo_capturado}}", "custom_fields": {"motivo_de_proxima_llamada": "Seguimiento para cierre de consulta", "fecha_de_proxima_llamada": "{{action_7.fecha_mas_7_dias}}", "estado_del_lead": "Abierto", "ultimo_pais_de_interes": "{{…pais_interes}}"}}` |
| Create Record (negocio) + Update Association | **Un solo nodo**: `POST {{CRM}}/deals` con `{"name": "Trámite {{…tipo_visa}} {{…contact_name}}", "pipeline": "Proceso de Visa", "owner_email": "{{update_record.response.data.owner.email}}", "contact_ids": ["{{…record_id}}"], "custom_fields": {"pais_del_tramite": "{{…pais_interes}}", "tipo_de_visa_servicio": "{{…tipo_visa}}"}}` → id en `response.data.id` |
| action_5 (nota) | `POST {{CRM}}/notes` con `deal_ids: ["{{create_record.response.data.id}}"]` y `contact_ids: ["{{…record_id}}"]` |
| createTask | `POST {{CRM}}/tasks` con `{"title": "Llamar al cliente para seguimiento", "description": "Resumen…", "type": "call", "priority": "HIGH", "due_at": "{{action_7.timestamp_mas_3_dias}}", "assignee_email": "{{update_record.response.data.owner.email}}", "contact_ids": ["{{…record_id}}"]}` |
| action_15 + action_16 + action_17 (línea, factura, abrir) | **Un solo nodo**: `POST {{CRM}}/invoices` con `{"status": "issued", "contact_id": "{{…record_id}}", "deal_id": "{{create_record.response.data.id}}", "owner_email": "{{update_record.response.data.owner.email}}", "issue_date": "{{trigger.body.call.end_timestamp}}", "due_date": "{{trigger.body.call.end_timestamp}}", "client_contact_info": "{{…correo_capturado}} {{trigger.body.call.to_number}}", "items": [{"product_code": "VFIEP", "quantity": 1}]}`. El número lo asigna el CRM (sigue la numeración de la cuenta) |
| Rama «Conditional 2» (lead abierto): Update Record 1, action_12, createTask2, action_18/19/20 | Lo mismo: `PATCH` del contacto (`estado_del_lead`: «Negocio abierto», `motivo_de_proxima_llamada`: «Recordatorio cita de estudio de perfil»), nota en el contacto, tarea y factura **sin** `deal_id` |
| Send Email / Send Email 1 / Add Contact To Campaign | Sin cambios |

## 8. Envío cotizaciones

| Nodo | Cambio |
| --- | --- |
| createTask2 | `POST {{CRM}}/tasks` con `{"title": "Llamar al cliente para seguimiento de cotización", "description": "…{{trigger.body.destinatario}}…", "type": "call", "priority": "HIGH", "due_at": "{{action_71.timestamp_mas_3_dias}}", "assignee_email": "{{trigger.body.ownerEmail}}", "contact_ids": ["{{trigger.body.contactId}}"]}` |

Quien llama a este flujo debe enviar `contactId` con el **id del CRM** y el
correo del asesor (`ownerEmail`) en lugar de `hubspotOwnerId`.

---

## Probar un flujo

`npm run dapta:test -- <prueba>` envía al flujo el cuerpo que recibiría en
producción, armado con un negocio y un contacto reales del CRM. Sin argumentos
lista las pruebas (`documentos`, `calificacion`, `recepcion-documentos`,
`recepcion-calificacion`, `recepcion-vigencia`, `bienvenida`,
`recepcion-llamada`, `cotizacion`); los flujos 5 y 6 son cron y se prueban
desde Dapta.

- En `.env.local`: `CRM_API_KEY`, la URL de cada flujo (`DAPTA_URL_…`, ver
  `.env.example`) y el negocio y contacto de prueba.
- `--ver` muestra el cuerpo sin enviarlo; `--set ruta=valor` cambia un valor
  (p. ej. `--set call.dynamic_variables.hs_lead_status=Abierto` para la rama
  del lead abierto).
- El flujo hace lo de siempre: llamadas, correos, notas, tareas y facturas.
  Usar un contacto con teléfono y correo propios.

---

## Pendientes fuera de estos flujos

- **Quién inicia la primera llamada.** La campaña de Dapta que llama a los
  leads nuevos hoy toma los contactos de HubSpot. Debe tomarlos del CRM: un
  destino de webhook con `contact.creation` (y, si hace falta,
  `contact.propertyChange` de `estado_del_lead`) hacia un flujo que use «Add
  Contact To Campaign» con `record_id` = `{{trigger.body.objectId}}`.
- **Quién llama a «Envío cotizaciones».** No está en estos archivos.
- **Automatización Visa Fácil del CRM** (`visafacil_deal_automation`): al
  cambiar de etapa ya programa la próxima llamada y crea la tarea del
  responsable. Revisar que no duplique lo que hacen estos flujos.
- **Token de HubSpot:** los JSON exportados de Dapta lo llevan en texto plano.
  Rotarlo al dejar HubSpot.
