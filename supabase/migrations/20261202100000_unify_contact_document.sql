begin;

-- ─── Un solo campo de documento en el contacto ────────────────────────────────
-- La importación de HubSpot dejó dos campos: «Documento de identidad»
-- (documento_de_identidad, solo dígitos: las cédulas) y «Número de documento»
-- (numero_de_cedula: lo que no eran solo dígitos, como pasaportes o NIT con
-- guion). En la ficha se veían dos documentos. Ahora queda uno solo:
--   1. «Documento de identidad» acepta cualquier texto (pasaportes con letras).
--   2. Los valores de «Número de documento» pasan a «Documento de identidad».
--      Si un contacto tenía los dos y son distintos, se conservan ambos: «A / B».
--   3. «Número de documento» se archiva (deleted_at), igual que sus valores.
-- Solo aplica a las cuentas que tienen ambos campos (Visa Fácil). Los webhooks de
-- valores se pausan durante el traslado: no es un cambio hecho por una persona y
-- dispararía miles de eventos hacia las integraciones.

alter table public.contact_custom_values disable trigger contact_custom_values_webhooks;

create temporary table document_fields on commit drop as
select target.organization_id, target.id as target_id, source.id as source_id,
  coalesce(o.created_by, source.created_by) as actor
from public.custom_fields target
join public.custom_fields source on source.organization_id = target.organization_id
  and source.object_type = 'contact' and source.field_key = 'numero_de_cedula' and source.deleted_at is null
join public.organizations o on o.id = target.organization_id
where target.object_type = 'contact' and target.field_key = 'documento_de_identidad' and target.deleted_at is null;

update public.custom_fields f set field_type = 'text', updated_at = now()
from document_fields d where f.id = d.target_id and f.field_type <> 'text';

-- Valores de origen: uno por contacto (si hubiera varios activos, se unen).
create temporary table moved_documents on commit drop as
select d.organization_id, d.target_id, v.contact_id,
  string_agg(btrim(v.value), ' / ' order by v.created_at) as value,
  (array_agg(v.created_by order by v.created_at))[1] as created_by
from document_fields d
join public.contact_custom_values v on v.field_id = d.source_id and v.organization_id = d.organization_id
  and v.deleted_at is null and btrim(v.value) <> ''
group by d.organization_id, d.target_id, v.contact_id;

-- Contactos que ya tenían «Documento de identidad»: se agrega el otro si es distinto.
update public.contact_custom_values t
set value = left(t.value || ' / ' || m.value, 4000)
from moved_documents m
where t.organization_id = m.organization_id and t.field_id = m.target_id and t.contact_id = m.contact_id
  and t.deleted_at is null and btrim(t.value) <> '' and t.value <> m.value;

-- Contactos con el valor vacío en «Documento de identidad»: se llena.
update public.contact_custom_values t
set value = m.value
from moved_documents m
where t.organization_id = m.organization_id and t.field_id = m.target_id and t.contact_id = m.contact_id
  and t.deleted_at is null and btrim(t.value) = '';

-- Contactos sin «Documento de identidad»: se crea.
insert into public.contact_custom_values(organization_id, contact_id, field_id, value, created_by)
select m.organization_id, m.contact_id, m.target_id, m.value, m.created_by
from moved_documents m
where not exists (
  select 1 from public.contact_custom_values t
  where t.organization_id = m.organization_id and t.field_id = m.target_id
    and t.contact_id = m.contact_id and t.deleted_at is null
);

-- Se archivan el campo viejo y sus valores (quedan en la base, no se ven).
update public.contact_custom_values v set deleted_at = now(), deleted_by = d.actor
from document_fields d
where v.field_id = d.source_id and v.organization_id = d.organization_id and v.deleted_at is null;

update public.custom_fields f set deleted_at = now(), deleted_by = d.actor
from document_fields d where f.id = d.source_id;

alter table public.contact_custom_values enable trigger contact_custom_values_webhooks;

commit;
