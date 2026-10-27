begin;
select set_config('qa.g_a', gen_random_uuid()::text, true);
select set_config('qa.g_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.g_a')::uuid, current_setting('qa.g_a') || '@example.invalid', '{"first_name":"Google","last_name":"A","job_title":"Ventas","organization_name":"QA Google A","organization_nit":"999990000001801"}'),
  (current_setting('qa.g_b')::uuid, current_setting('qa.g_b') || '@example.invalid', '{"first_name":"Google","last_name":"B","job_title":"Ventas","organization_name":"QA Google B","organization_nit":"999990000001802"}');
select set_config('qa.g_org', (select organization_id::text from public.profiles where id = current_setting('qa.g_a')::uuid), true);

-- Sin conexión: el estado responde «no conectado».
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select connected from public.google_calendar_status()) then raise exception 'Conectado sin conexión'; end if;
end;
$$;
reset role;

-- La conexión la escriben las funciones (service_role) con tokens ya cifrados.
set local role service_role;
insert into public.google_calendar_connections(organization_id, user_id, google_account, scopes,
  access_token_encrypted, refresh_token_encrypted, access_token_expires_at, created_by)
values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, 'ana@example.invalid',
  array['https://www.googleapis.com/auth/calendar.events'], 'v1.aXY.Y2lmcmFkbw', 'v1.aXY.cmVmcmVzY28', now() + interval '1 hour',
  current_setting('qa.g_a')::uuid);
do $$
begin
  -- Sin borrado físico, ni siquiera para las funciones.
  begin
    delete from public.google_calendar_connections;
    raise exception 'service_role pudo borrar';
  exception when insufficient_privilege then null;
  end;
  -- Una sola conexión activa por usuario.
  begin
    insert into public.google_calendar_connections(organization_id, user_id, scopes, access_token_encrypted, refresh_token_encrypted, created_by)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, array['x'], 'v1.aQ.aQ', 'v1.aQ.aQ', current_setting('qa.g_a')::uuid);
    raise exception 'Se duplicó la conexión activa';
  exception when unique_violation then null;
  end;
  -- Activa exige tokens; un token en claro no cumple el formato cifrado.
  begin
    update public.google_calendar_connections set refresh_token_encrypted = null where user_id = current_setting('qa.g_a')::uuid;
    raise exception 'Conexión activa sin token';
  exception when check_violation then null;
  end;
  begin
    update public.google_calendar_connections set access_token_encrypted = 'ya29.token en claro' where user_id = current_setting('qa.g_a')::uuid;
    raise exception 'Se guardó un token sin cifrar';
  exception when check_violation then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  status record;
begin
  select * into status from public.google_calendar_status();
  if not status.connected or status.google_account <> 'ana@example.invalid' then raise exception 'No se vio la conexión propia'; end if;
  -- El navegador nunca lee ni escribe tokens ni estados OAuth.
  begin
    perform 1 from public.google_calendar_connections;
    raise exception 'El cliente leyó los tokens';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.google_calendar_connections set google_account = 'x';
    raise exception 'El cliente editó la conexión';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.google_oauth_states;
    raise exception 'El cliente leyó los estados OAuth';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.google_oauth_states(organization_id, user_id, state_hash, code_verifier_encrypted, return_origin)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, repeat('a', 64), 'v1.aQ.aQ', 'http://localhost:5173');
    raise exception 'El cliente creó un estado OAuth';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- Otro usuario no ve la conexión de A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_b'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select connected from public.google_calendar_status()) then raise exception 'B vio la conexión de A'; end if;
end;
$$;
reset role;

-- anon no consulta el estado.
set local role anon;
do $$
begin
  perform public.google_calendar_status();
  raise exception 'anon consultó el estado';
exception when insufficient_privilege then null;
end;
$$;
reset role;

-- Estados OAuth: hash hexadecimal, origen sin ruta y máximo 10 por hora.
set local role service_role;
do $$
begin
  begin
    insert into public.google_oauth_states(organization_id, user_id, state_hash, code_verifier_encrypted, return_origin)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, 'estado-en-claro', 'v1.aQ.aQ', 'http://localhost:5173');
    raise exception 'Se guardó el state sin hash';
  exception when check_violation then null;
  end;
  begin
    insert into public.google_oauth_states(organization_id, user_id, state_hash, code_verifier_encrypted, return_origin)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, repeat('b', 64), 'v1.aQ.aQ', 'https://evil.example/ruta?x=1');
    raise exception 'Se aceptó un origen con ruta';
  exception when check_violation then null;
  end;
  for i in 1..10 loop
    insert into public.google_oauth_states(organization_id, user_id, state_hash, code_verifier_encrypted, return_origin)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, lpad(to_hex(i), 64, '0'), 'v1.aQ.aQ', 'http://localhost:5173');
  end loop;
  begin
    insert into public.google_oauth_states(organization_id, user_id, state_hash, code_verifier_encrypted, return_origin)
    values (current_setting('qa.g_org')::uuid, current_setting('qa.g_a')::uuid, repeat('c', 64), 'v1.aQ.aQ', 'http://localhost:5173');
    raise exception 'Se superó el límite de intentos';
  exception when sqlstate 'P0429' then null;
  end;
  -- Desconectar: se borran los tokens y la fila queda como historial.
  update public.google_calendar_connections set deleted_at = now(), deleted_by = current_setting('qa.g_a')::uuid,
    access_token_encrypted = null, refresh_token_encrypted = null where user_id = current_setting('qa.g_a')::uuid;
end;
$$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.g_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select connected from public.google_calendar_status()) then raise exception 'Sigue conectado tras desconectar'; end if;
end;
$$;
reset role;
select 'PASS: conexiones de Google Calendar sin acceso del cliente, estado propio, estados OAuth y límite' as result;
rollback;
