-- Qué queda a nombre de un usuario (solo lectura). Cambiar el correo de la primera línea.
-- Se corre antes y después de transfer-owner.sql: después, las filas de propietario,
-- responsable, llaves y webhooks deben quedar en 0.
with person as (
  select p.id from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = lower('juliandelgadoacevedo@gmail.com')
)
select 'Propietario de contactos' as referencia, count(*) as filas from public.contacts x join person on x.owner_id = person.id
union all select 'Propietario de empresas', count(*) from public.companies x join person on x.owner_id = person.id
union all select 'Propietario de negocios', count(*) from public.deals x join person on x.owner_id = person.id
union all select 'Asesor de facturas', count(*) from public.invoices x join person on x.owner_id = person.id
union all select 'Responsable de tareas', count(*) from public.task_assignees x join person on x.user_id = person.id where x.deleted_at is null
union all select 'Llaves de la API activas', count(*) from public.api_keys x join person on x.created_by = person.id where x.deleted_at is null
union all select 'Webhooks activos', count(*) from public.webhook_endpoints x join person on x.created_by = person.id where x.deleted_at is null
union all select 'Autor de notas y actividades (opcional)', count(*) from public.activities x join person on x.created_by = person.id where x.deleted_at is null
union all select 'Autor de tareas (opcional)', count(*) from public.tasks x join person on x.created_by = person.id where x.deleted_at is null;
