begin;

-- ─── Exportaciones de informes en segundo plano ───────────────────────────────
-- Las exportaciones grandes las arma la Edge Function export-reports: guarda el
-- .xlsx en el bucket privado report-exports y envía por correo un enlace
-- firmado que vence en 24 horas. Las pequeñas se descargan en el navegador y no
-- pasan por aquí.

-- Privado y sin políticas: solo la función (service_role) sube y firma enlaces.
-- Ruta: <organization_id>/<user_id>/<id de la exportación>.xlsx
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('report-exports', 'report-exports', false, 52428800,
  array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

-- Una fila por exportación pedida: estado, filas y error, y límite por usuario.
create table public.report_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  -- owners: ventas por asesor; general: todo el panel.
  kind text not null check (kind in ('owners', 'general')),
  -- {from, to, owner_id, time_zone} tal como los pidió el usuario.
  params jsonb not null check (jsonb_typeof(params) = 'object'),
  recipient_email text not null,
  status text not null default 'processing' check (status in ('processing', 'done', 'failed')),
  row_count integer check (row_count is null or row_count >= 0),
  file_path text,
  error text check (error is null or char_length(error) <= 1000),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'processing') = (finished_at is null)),
  check (status <> 'done' or file_path is not null)
);
create index report_exports_user_idx on public.report_exports(user_id, created_at desc);

-- Máximo 5 exportaciones en segundo plano por usuario por hora (cada una consulta
-- todo el periodo y envía un correo).
create function oblicua_private.limit_report_exports()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('report_exports:' || new.user_id));
  if (select count(*) from public.report_exports
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Límite de exportaciones alcanzado' using errcode = 'P0429';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.limit_report_exports() from public, anon, authenticated;
create trigger report_exports_limit before insert on public.report_exports
  for each row execute function oblicua_private.limit_report_exports();

alter table public.report_exports enable row level security;
revoke all on public.report_exports from public, anon, authenticated, service_role;
-- Cada usuario ve sus exportaciones; las crea y actualiza solo la función.
grant select on public.report_exports to authenticated;
grant select, insert, update on public.report_exports to service_role;
create policy report_exports_read_own on public.report_exports for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

commit;
