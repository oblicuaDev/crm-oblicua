import { useState } from 'react'
import { readCookie, writeCookie } from '../lib/cookies'

export const PAGE_SIZES = [25, 50, 100]
const DEFAULT_PAGE_SIZE = 50

/** Registros por página de una lista, recordados en una cookie por tipo de registro. */
export function usePageSize(objectType: string, onChange: () => void) {
  const cookie = `crm-${objectType}-page-size`
  const [pageSize, setPageSize] = useState(() => {
    const saved = Number(readCookie(cookie))
    return PAGE_SIZES.includes(saved) ? saved : DEFAULT_PAGE_SIZE
  })
  function changePageSize(next: number) {
    setPageSize(next)
    writeCookie(cookie, String(next))
    onChange()
  }
  return { pageSize, changePageSize }
}
