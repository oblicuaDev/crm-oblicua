begin;

-- Corrige la lista anterior: solo coincide el dominio exacto del proveedor con
-- su extensión (gmail.com, hotmail.es, yahoo.com.co), no subdominios
-- corporativos como mail.acme.com ni marcas que también son empresas
-- (Claro, Movistar…). Debe coincidir con src/lib/domain.ts.
create or replace function oblicua_private.is_free_email_domain(domain text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(domain) ~ (
    '^('
    || 'gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|passport'
    || '|icloud|me|mac|aol|aim|proton|protonmail|pm|tutanota|tuta|gmx|mail|email|inbox|web'
    || '|yandex|ya|zohomail|qq|163|126|sina|naver|daum|hanmail|rediffmail|fastmail|hey|hushmail'
    || '|lycos|rambler|seznam|libero|virgilio|wanadoo|laposte|t-online|freenet|uol|bol'
    || ')\.[a-z]{2,6}(\.[a-z]{2})?$'
  ) or lower(domain) in (
    -- Proveedores de internet hogar (Colombia y región).
    'une.net.co', 'etb.net.co', 'emcali.net.co', 'epm.net.co', 'telmex.net.co',
    'cable.net.co', 'colomsat.net.co', 'prodigy.net.mx', 'terra.com.br', 'terra.com.co'
  )
$$;

commit;
