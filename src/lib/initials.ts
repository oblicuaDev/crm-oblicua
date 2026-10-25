/** Iniciales de un nombre de empresa: «Visa Fácil Internacional» → «VF». */
export function companyInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?'
}
