import { zipSync } from 'fflate'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { browserTimeZone } from './salesReportRepository'
import { buildReportSheets, reportExportFileName, type ReportExportInput, type ReportExportKind } from '../../supabase/functions/_shared/reportExport.ts'
import { buildXlsx, XLSX_MIME } from '../../supabase/functions/_shared/xlsx.ts'

export { reportExportRows, SYNC_EXPORT_MAX_ROWS, type ReportExportKind } from '../../supabase/functions/_shared/reportExport.ts'

/** Descarga el .xlsx armado en el navegador con los datos ya cargados en el panel (exportaciones pequeñas). */
export function downloadReport(input: ReportExportInput) {
  const bytes = buildXlsx(buildReportSheets(input), (files) => zipSync(files))
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }))
  const link = document.createElement('a')
  link.href = url
  link.download = reportExportFileName(input.kind, input.from, input.to)
  document.body.append(link)
  link.click()
  link.remove()
  // Se libera después de que el navegador empezó la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Pide la exportación en segundo plano (export-reports): la función la arma,
 * la guarda y envía el enlace por correo. Devuelve el correo de destino.
 */
export async function requestReportExport(kind: ReportExportKind, filters: { from: string; to: string; ownerId: string }) {
  const { data, error } = await supabase.functions.invoke<{ id: string; email: string }>('export-reports', {
    body: { kind, from: filters.from, to: filters.to, ownerId: filters.ownerId || null, timeZone: browserTimeZone() },
  })
  if (error) {
    // El mensaje de la función (límite por hora, permiso…) es más útil que el genérico.
    if (error instanceof FunctionsHttpError) {
      const body = await (error.context as Response).json().catch(() => null) as { error?: string } | null
      throw new Error(body?.error ?? 'No se pudo iniciar la exportación')
    }
    throw new Error('No se pudo iniciar la exportación. Revisa la conexión.')
  }
  return data!.email
}
