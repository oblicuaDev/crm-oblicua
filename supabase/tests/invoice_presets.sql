begin;
set local lock_timeout = '5s';
select set_config('qa.p_a', gen_random_uuid()::text, true);
select set_config('qa.p_s', gen_random_uuid()::text, true);
select set_config('qa.p_b', gen_random_uuid()::text, true);
insert into auth.users(id, email, raw_user_meta_data) values
  (current_setting('qa.p_a')::uuid, current_setting('qa.p_a') || '@example.invalid', '{"first_name":"Ajustes","last_name":"A","job_title":"Gerencia","organization_name":"QA Ajustes A","organization_nit":"999990000001901"}'),
  (current_setting('qa.p_s')::uuid, current_setting('qa.p_s') || '@example.invalid', '{"first_name":"Asesor","last_name":"S","job_title":"Ventas","organization_name":"QA Ajustes S","organization_nit":"999990000001902"}'),
  (current_setting('qa.p_b')::uuid, current_setting('qa.p_b') || '@example.invalid', '{"first_name":"Ajustes","last_name":"B","job_title":"Ventas","organization_name":"QA Ajustes B","organization_nit":"999990000001903"}');
select set_config('qa.p_org_a', (select organization_id::text from public.profiles where id = current_setting('qa.p_a')::uuid), true);
update public.profiles set organization_id = current_setting('qa.p_org_a')::uuid, role = 'sales' where id = current_setting('qa.p_s')::uuid;

-- El administrador de A crea dos ajustes; uno solo es el predeterminado y los valores fuera de rango no entran.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_a'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.invoice_presets(organization_id, name, is_default, document_title, document_fields, payment_terms, default_payment_term, tax_ids)
values (current_setting('qa.p_org_a')::uuid, 'General', true, 'Factura', '{client_document}', '{15,30}', 30, '[{"type":"NIT","number":"900123456-7"}]'),
  (current_setting('qa.p_org_a')::uuid, 'Medellín', false, 'Cuenta de cobro', '{point_of_sale}', '{10}', 10, '[]');
do $$
declare
  general uuid := (select id from public.invoice_presets where name = 'General');
  medellin uuid := (select id from public.invoice_presets where name = 'Medellín');
begin
  perform set_config('qa.p_general', general::text, true);
  perform set_config('qa.p_medellin', medellin::text, true);
  if (select updated_by from public.invoice_presets where id = general) <> current_setting('qa.p_a')::uuid then raise exception 'No quedó quién lo cambió'; end if;
  begin
    update public.invoice_presets set is_default = true where id = medellin;
    raise exception 'Aceptó dos predeterminados';
  exception when unique_violation then null;
  end;
  begin
    insert into public.invoice_presets(organization_id, name) values (current_setting('qa.p_org_a')::uuid, ' general ');
    raise exception 'Aceptó un nombre repetido';
  exception when unique_violation then null;
  end;
  begin
    update public.invoice_presets set document_fields = '{client_document,point_of_sale,seller_name,owner,deal}' where id = general;
    raise exception 'Aceptó más de cuatro campos';
  exception when check_violation then null;
  end;
  begin
    update public.invoice_presets set payment_terms = '{0,30}' where id = general;
    raise exception 'Aceptó un término de 0 días';
  exception when check_violation then null;
  end;
  begin
    update public.invoice_presets set default_payment_term = 45 where id = general;
    raise exception 'Aceptó un término predeterminado que no está en la lista';
  exception when check_violation then null;
  end;
  begin
    update public.invoice_presets set deleted_at = now(), deleted_by = current_setting('qa.p_a')::uuid where id = general;
    raise exception 'Eliminó el predeterminado';
  exception when check_violation then null;
  end;
  -- Cambiar el predeterminado deja uno solo.
  perform public.set_default_invoice_preset(medellin);
  if (select array_agg(name) from public.invoice_presets where is_default) <> '{Medellín}' then raise exception 'No cambió el predeterminado'; end if;
  perform public.set_default_invoice_preset(general);
end;
$$;

-- Facturas con ajuste: save_invoice lo guarda y los campos propios dependen del ajuste.
insert into public.contacts(organization_id, first_name, last_name, email, phone, created_by)
values (current_setting('qa.p_org_a')::uuid, 'Ana', 'Ajustes', 'ana.ajustes@example.invalid', '3001234567', current_setting('qa.p_a')::uuid);
do $$
declare
  invoice uuid;
  contact uuid := (select id from public.contacts where email = 'ana.ajustes@example.invalid');
begin
  invoice := public.save_invoice(null,
    jsonb_build_object('number', 'QA-1', 'contact_id', contact, 'preset_id', current_setting('qa.p_medellin')),
    jsonb_build_array(jsonb_build_object('name', 'Servicio', 'quantity', 1, 'unit_price', 1000)));
  if (select preset_id from public.invoices where id = invoice) <> current_setting('qa.p_medellin')::uuid then raise exception 'No guardó el ajuste'; end if;
  begin
    update public.invoices set document_fields = '{seller_name}' where id = invoice;
    raise exception 'Cambió los campos sin permiso del ajuste';
  exception when raise_exception then
    if sqlerrm not like '%no permite cambiar%' then raise; end if;
  end;
  update public.invoice_presets set allow_field_changes = true where id = current_setting('qa.p_medellin')::uuid;
  update public.invoices set document_fields = '{seller_name}' where id = invoice;
  -- Un ajuste eliminado no se asigna; las facturas que lo tenían lo conservan (la app usa el predeterminado).
  update public.invoice_presets set deleted_at = now(), deleted_by = current_setting('qa.p_a')::uuid where id = current_setting('qa.p_medellin')::uuid;
  begin
    perform public.save_invoice(null,
      jsonb_build_object('number', 'QA-2', 'contact_id', contact, 'preset_id', current_setting('qa.p_medellin')),
      jsonb_build_array(jsonb_build_object('name', 'Servicio', 'quantity', 1, 'unit_price', 1000)));
    raise exception 'Asignó un ajuste eliminado';
  exception when raise_exception then
    if sqlerrm not like '%no existe o fue eliminado%' then raise; end if;
  end;
  if exists (select 1 from public.invoice_presets where id = current_setting('qa.p_medellin')::uuid and deleted_at is null) then
    raise exception 'El ajuste no quedó eliminado';
  end if;
end;
$$;

-- El asesor de A los lee pero no los cambia ni elige el predeterminado.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_s'), 'role', 'authenticated')::text, true);
do $$
begin
  if (select count(*) from public.invoice_presets where deleted_at is null) <> 1 then raise exception 'El asesor no ve los ajustes activos'; end if;
  update public.invoice_presets set document_title = 'Asesor';
  if exists (select 1 from public.invoice_presets where document_title = 'Asesor') then raise exception 'El asesor cambió un ajuste'; end if;
  begin
    perform public.set_default_invoice_preset(current_setting('qa.p_general')::uuid);
    raise exception 'El asesor cambió el predeterminado';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.invoice_presets(organization_id, name) values (current_setting('qa.p_org_a')::uuid, 'Del asesor');
    raise exception 'El asesor creó un ajuste';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Otra cuenta no los ve ni los toca, ni crea uno para A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('qa.p_b'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.invoice_presets) then raise exception 'B ve los ajustes de A'; end if;
  update public.invoice_presets set document_title = 'B';
  begin
    insert into public.invoice_presets(organization_id, name) values (current_setting('qa.p_org_a')::uuid, 'Intruso');
    raise exception 'B creó un ajuste en A';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
do $$
begin
  if exists (select 1 from public.invoice_presets where organization_id = current_setting('qa.p_org_a')::uuid and document_title = 'B') then
    raise exception 'Otra cuenta cambió un ajuste de A';
  end if;
end;
$$;
select 'PASS: ajustes preestablecidos de facturas (varios por cuenta, un predeterminado, nombres únicos, borrado lógico), solo administradores los cambian, ajuste y campos por factura, y aislamiento por organization_id' as result;
rollback;
