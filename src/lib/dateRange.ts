/** Primer y último día del mes en curso (AAAA-MM-DD, fecha local). */
export function currentMonth() {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  return { from: first.toLocaleDateString('en-CA'), to: last.toLocaleDateString('en-CA') }
}
