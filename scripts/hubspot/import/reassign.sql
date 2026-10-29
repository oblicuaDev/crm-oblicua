-- Reasigna a los usuarios creados después de la carga los registros importados que quedaron
-- con el usuario de importación. Lo ejecuta reassign.mjs con :org, :owner (usuario de
-- importación), :fin (commit o rollback) y la tabla hubspot_reassign(kind, id, owner_email).
-- Solo cambia registros cuyo responsable sigue siendo :owner: no toca cambios hechos a mano.
-- Se pausan los disparadores de usuario (webhooks, updated_at, notificaciones, calendario):
-- es una corrección de datos históricos, no un cambio de responsable en el CRM.
\set ON_ERROR_STOP on

begin;

create temp table owner_map on commit drop as
select lower(u.email) as email, p.id
from public.profiles p join auth.users u on u.id = p.id
where p.organization_id = :'org' and p.deleted_at is null and p.id <> :'owner';
create unique index on owner_map(email);

create temp table targets on commit drop as
select r.kind, r.id, m.id as user_id
from hubspot_reassign r join owner_map m on m.email = r.owner_email;
create index on targets(kind, id);
analyze targets;

alter table public.contacts disable trigger user;
alter table public.companies disable trigger user;
alter table public.deals disable trigger user;
alter table public.invoices disable trigger user;
alter table public.activities disable trigger user;
alter table public.tasks disable trigger user;
alter table public.task_assignees disable trigger user;

create temp table result (tabla text, filas bigint) on commit drop;
with u as (update public.contacts x set owner_id = t.user_id from targets t
  where t.kind = 'contacts' and x.id = t.id and x.organization_id = :'org' and x.owner_id = :'owner' returning 1)
insert into result select 'contactos', count(*) from u;
with u as (update public.companies x set owner_id = t.user_id from targets t
  where t.kind = 'companies' and x.id = t.id and x.organization_id = :'org' and x.owner_id = :'owner' returning 1)
insert into result select 'empresas', count(*) from u;
with u as (update public.deals x set owner_id = t.user_id from targets t
  where t.kind = 'deals' and x.id = t.id and x.organization_id = :'org' and x.owner_id = :'owner' returning 1)
insert into result select 'negocios', count(*) from u;
with u as (update public.invoices x set owner_id = t.user_id from targets t
  where t.kind = 'invoices' and x.id = t.id and x.organization_id = :'org' and x.owner_id = :'owner' returning 1)
insert into result select 'facturas', count(*) from u;
with u as (update public.activities x set created_by = t.user_id from targets t
  where t.kind = 'activities' and x.id = t.id and x.organization_id = :'org' and x.created_by = :'owner' returning 1)
insert into result select 'actividades', count(*) from u;
with u as (update public.tasks x set created_by = t.user_id from targets t
  where t.kind = 'tasks' and x.id = t.id and x.organization_id = :'org' and x.created_by = :'owner' returning 1)
insert into result select 'tareas', count(*) from u;
with u as (update public.task_assignees x set user_id = t.user_id, created_by = t.user_id from targets t
  where t.kind = 'tasks' and x.task_id = t.id and x.organization_id = :'org' and x.user_id = :'owner'
    and x.deleted_at is null returning 1)
insert into result select 'responsables de tareas', count(*) from u;

alter table public.contacts enable trigger user;
alter table public.companies enable trigger user;
alter table public.deals enable trigger user;
alter table public.invoices enable trigger user;
alter table public.activities enable trigger user;
alter table public.tasks enable trigger user;
alter table public.task_assignees enable trigger user;

select tabla, filas from result;
select count(*) as quedan_con_el_usuario_de_importacion from public.contacts
  where organization_id = :'org' and owner_id = :'owner' and deleted_at is null;

:fin;
