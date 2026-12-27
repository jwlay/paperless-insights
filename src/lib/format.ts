const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const countFormat = new Intl.NumberFormat()
const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Date-only strings are read as local time; new Date() alone would shift them a day west of UTC. */
export function parseDate(iso: string): Date {
  return new Date(iso.length === 10 ? `${iso}T00:00` : iso)
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = parseDate(iso)
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date)
}

export const formatCount = (n: number) => countFormat.format(n)
export const formatAmount = (n: number) => amountFormat.format(n)
