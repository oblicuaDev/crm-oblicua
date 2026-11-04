begin;

-- ─── Menciones con @ y notificaciones dentro del CRM ──────────────────────────
-- En notas, llamadas, reuniones y WhatsApp se puede mencionar a una persona del
-- equipo. El editor guarda la mención como <span data-mention="<user_id>">@Nombre</span>
-- (src/lib/richText.ts la deja pasar). Al guardar la actividad, la base crea una
-- notificación para cada persona mencionada; la campana del encabezado las muestra.
-- Solo dentro del CRM: no se envían correos.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Quien la recibe.
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Quien mencionó.
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('mention')),
  activity_id uuid references public.activities(id) on delete cascade,
  object_type text check (object_type in ('contact', 'company', 'deal')),
  object_id uuid,
  -- Texto de la actividad al mencionar (sin HTML, recortado) para mostrar en la lista.
  excerpt text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
create index notifications_unread_idx on public.notifications(user_id) where read_at is null;

-- Cada quien ve y marca como leídas solo las suyas. Las crea la base (trigger).
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id())
  with check (user_id = (select auth.uid()) and organization_id = oblicua_private.current_organization_id());

-- Ids mencionados en un HTML de actividad.
create function oblicua_private.mentioned_user_ids(p_html text)
returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}')
  from regexp_matches(coalesce(p_html, ''), 'data-mention="([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"', 'g') as m
$$;

-- Notifica a las personas mencionadas: al crear la actividad y, al editarla, solo
-- a las que se agregaron. No se notifica a quien escribe ni a quien no es miembro
-- activo de la cuenta.
create function oblicua_private.activities_notify_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_type text;
  v_object uuid;
  v_excerpt text;
begin
  if new.deleted_at is not null or new.body_html not like '%data-mention=%' then return new; end if;
  v_ids := oblicua_private.mentioned_user_ids(new.body_html);
  if tg_op = 'UPDATE' then
    v_ids := array(select unnest(v_ids) except select unnest(oblicua_private.mentioned_user_ids(old.body_html)));
  end if;
  if cardinality(v_ids) = 0 then return new; end if;

  v_type := case when new.deal_id is not null then 'deal' when new.company_id is not null then 'company' else 'contact' end;
  v_object := coalesce(new.deal_id, new.company_id, new.contact_id);
  v_excerpt := left(btrim(regexp_replace(replace(replace(replace(replace(
    -- Saltos de párrafo, línea o lista: espacio; las demás etiquetas se quitan sin más.
    regexp_replace(regexp_replace(new.body_html, '<(br|/p|/div|/li)\b[^>]*>', ' ', 'gi'), '<[^>]+>', '', 'g'),
    '&nbsp;', ' '), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '\s+', ' ', 'g')), 240);

  insert into public.notifications(organization_id, user_id, actor_id, kind, activity_id, object_type, object_id, excerpt)
  select new.organization_id, p.id, new.created_by, 'mention', new.id, v_type, v_object, v_excerpt
  from public.profiles p
  where p.id = any(v_ids) and p.organization_id = new.organization_id and p.deleted_at is null and p.id <> new.created_by;
  return new;
end;
$$;
create trigger activities_notify_mentions after insert or update of body_html on public.activities
  for each row execute function oblicua_private.activities_notify_mentions();

commit;
