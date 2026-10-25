begin;

-- Fuente única de dominios de correo gratuito o de proveedor de internet:
-- no identifican a una empresa. Cubre variantes por país (gmail.com,
-- hotmail.es, yahoo.com.co…). Debe coincidir con src/lib/domain.ts.
create function oblicua_private.is_free_email_domain(domain text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(domain) ~ (
    '(^|\.)('
    || 'gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|passport|windowslive'
    || '|icloud|me|mac|aol|aim|proton|protonmail|pm|tutanota|tuta|gmx|web|mail|email|inbox'
    || '|yandex|ya|zoho|zohomail|qq|163|126|sina|naver|daum|hanmail|rediffmail|fastmail|hey|hushmail'
    || '|lycos|excite|rambler|seznam|libero|virgilio|orange|wanadoo|free|laposte|sfr|t-online|freenet'
    || '|terra|uol|bol|ig|telefonica|movistar|claro|tigo|une|etb|emcali|epm|telmex|telecom|cantv|prodigy|infinitum'
    || ')\.[a-z.]+$'
  )
$$;
revoke all on function oblicua_private.is_free_email_domain(text) from public, anon;
grant execute on function oblicua_private.is_free_email_domain(text) to authenticated;

create or replace function oblicua_private.validate_company_domain()
returns trigger language plpgsql set search_path = '' as $$
begin
  if oblicua_private.is_free_email_domain(new.domain) then
    raise exception 'Usa el dominio web de la empresa, no un correo gratuito';
  end if;
  return new;
end;
$$;

create or replace function oblicua_private.company_domain_from_email(email text)
returns text language sql immutable set search_path = '' as $$
  select case
    when d ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
      and length(d) <= 253
      and not oblicua_private.is_free_email_domain(d)
    then d end
  from (select lower(btrim(split_part(email, '@', 2))) as d) as parts
$$;

-- Limpieza defensiva: archiva empresas creadas con dominios que ahora son
-- gratuitos, junto con sus asociaciones automáticas.
with free as (
  select id, created_by from public.companies
  where deleted_at is null and oblicua_private.is_free_email_domain(domain)
)
update public.contact_companies cc set deleted_at = now(), deleted_by = free.created_by
from free where cc.company_id = free.id and cc.deleted_at is null;
update public.companies set deleted_at = now(), deleted_by = created_by
where deleted_at is null and oblicua_private.is_free_email_domain(domain);

commit;
