begin;

-- El check de google_event_id usaba '{1,1024}': las expresiones regulares de
-- Postgres admiten como máximo 255 repeticiones, así que fallaba con
-- «invalid repetition count(s)» al guardar cualquier id de evento (el patrón se
-- compila al evaluar el check, no al crear la tabla). Se reemplaza por el mismo
-- formato sin cuantificador acotado y el largo máximo con char_length.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.task_calendar_events'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%google_event_id%'
  loop
    execute format('alter table public.task_calendar_events drop constraint %I', constraint_name);
  end loop;
end;
$$;

alter table public.task_calendar_events
  add constraint task_calendar_events_google_event_id_check
  check (google_event_id ~ '^[A-Za-z0-9_-]+$' and char_length(google_event_id) <= 1024);

commit;
