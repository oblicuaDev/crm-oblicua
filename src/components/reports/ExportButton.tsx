/** Botón «Exportar» (ícono de descarga) de los informes; `busy` mientras se arma o se pide el archivo. */
export function ExportButton({ onExport, busy, disabled, label = 'Exportar', title }: {
  onExport: () => void
  busy: boolean
  disabled?: boolean
  label?: string
  /** Explicación al pasar el cursor (p. ej. qué incluye o por qué está deshabilitado). */
  title?: string
}) {
  return <button type="button" onClick={onExport} disabled={busy || disabled} title={title} aria-busy={busy}
    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-sm font-medium text-navy-700 hover:bg-canvas transition-colors disabled:opacity-50">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className="w-4 h-4">
      <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    {busy ? 'Exportando…' : label}
  </button>
}
