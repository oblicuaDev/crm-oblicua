begin;

-- Registro de los correos transaccionales que envía la función send-email:
-- quién, a quién, asunto y resultado. Sirve de auditoría y para limitar el
-- volumen por usuario (la credencial SMTP es de toda la aplicación).
create table public.email_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  recipients text[] not null check (cardinality(recipients) between 1 and 20),
  subject text not null check (length(btrim(subject)) between 1 and 200),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  error text check (error is null or length(error) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index email_messages_sender_idx on public.email_messages(created_by, created_at desc);
create trigger email_messages_updated_at before update on public.email_messages
  for each row execute function oblicua_private.touch_updated_at();

-- Máximo 100 correos por usuario por hora: protege la reputación del remitente.
create function oblicua_private.limit_email_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.email_messages
      where created_by = new.created_by and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Límite de envío de correos alcanzado' using errcode = 'P0429';
  end if;
  return new;
end;
$$;
revoke all on function oblicua_private.limit_email_rate() from public, anon, authenticated;
create trigger email_messages_rate_limit before insert on public.email_messages
  for each row execute function oblicua_private.limit_email_rate();

alter table public.email_messages enable row level security;
revoke all on public.email_messages from anon, authenticated;
grant select, insert on public.email_messages to authenticated;
grant update (status, error) on public.email_messages to authenticated;

create policy email_messages_read on public.email_messages for select to authenticated
  using (deleted_at is null and organization_id = oblicua_private.current_organization_id());
create policy email_messages_insert on public.email_messages for insert to authenticated
  with check (created_by = (select auth.uid()) and status = 'queued'
    and organization_id = oblicua_private.current_organization_id());
-- Solo quien envía actualiza el resultado de su envío.
create policy email_messages_update on public.email_messages for update to authenticated
  using (deleted_at is null and created_by = (select auth.uid()))
  with check (organization_id = oblicua_private.current_organization_id());

commit;
