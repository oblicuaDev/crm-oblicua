-- El NIT identifica la misma cuenta con o sin dígito de verificación.
create unique index organizations_nit_base_unique
  on public.organizations ((split_part(nit, '-', 1)));
