begin;

-- ─── Usuarios de soporte de Oblicua ───────────────────────────────────────────
-- Las cuentas compartidas de Oblicua dentro del CRM de un cliente se muestran
-- como «Equipo Oblicua» (cronología, propietarios, menciones, notificaciones),
-- no con el nombre de una persona.
update public.profiles p
set first_name = 'Equipo', last_name = 'Oblicua'
from auth.users u
where u.id = p.id
  and lower(u.email) in ('soporte@oblicua.co', 'proyectos@oblicua.co', 'info@oblicua.co')
  and (p.first_name, p.last_name) is distinct from ('Equipo', 'Oblicua');

commit;
