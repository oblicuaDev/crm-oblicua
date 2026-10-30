begin;

-- Orden de las columnas de la tabla por usuario y tipo de registro. Claves de la
-- interfaz (email, owner, cf:<id de campo>…): las que falten van al final.
alter table public.user_table_columns
  add column column_order text[] not null default '{}' check (cardinality(column_order) <= 80);

commit;
