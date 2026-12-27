// Locale-dependent output. The locale comes from the settings (default: the
// browser), so formatters are rebuilt when it changes.

let locale: string | undefined
let signs = false
let cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

export function setLocale(next: string | undefined) {
  try {
    if (next) new Intl.NumberFormat(next)
    locale = next
  } catch {
    locale = undefined
  }
  cache = new Map()
}
/** € instead of EUR. */
export function setCurrencySigns(on: boolean) {
  signs = on
  cache = new Map()
}
export const getLocale = () => locale

function numberFormat(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  let format = cache.get(key) as Intl.NumberFormat | undefined
  if (!format) cache.set(key, (format = new Intl.NumberFormat(locale, options)))
  return format
}
function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let format = cache.get(key) as Intl.DateTimeFormat | undefined
  if (!format) cache.set(key, (format = new Intl.DateTimeFormat(locale, options)))
  return format
}

/** Date-only strings are read as local time; new Date() alone would shift them a day west of UTC. */
export function parseDate(iso: string): Date {
  return new Date(iso.length === 10 ? `${iso}T00:00` : iso)
}

function formatWith(key: string, options: Intl.DateTimeFormatOptions, iso: string | null | undefined) {
  if (!iso) return ''
  const date = parseDate(iso)
  return Number.isNaN(date.getTime()) ? iso : dateFormat(key, options).format(date)
}
export const formatDate = (iso: string | null | undefined) => formatWith('date', { dateStyle: 'medium' }, iso)
export const formatMonth = (iso: string) => formatWith('month', { month: 'short', year: 'numeric' }, iso)
export const formatMonthName = (month: number) =>
  dateFormat('monthName', { month: 'short' }).format(new Date(2024, month - 1, 1))
export const formatTime = (ms: number) => dateFormat('time', { timeStyle: 'short' }).format(ms)

export const formatCount = (n: number) => numberFormat('count', {}).format(n)
export const formatNumber = (n: number) => numberFormat('number', { maximumFractionDigits: 2 }).format(n)
export const formatPercent = (n: number) =>
  numberFormat('percent', { style: 'percent', maximumFractionDigits: 1 }).format(n)

/** With its currency code unless signs are asked for, since "$" alone is ambiguous across archives. */
export function formatMoney(n: number, currency: string | null, compact = false): string {
  if (!currency) return compact ? formatCompact(n) : numberFormat('amount', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
  return numberFormat(`money:${currency}:${compact}`, {
    style: 'currency',
    currency,
    currencyDisplay: signs ? 'symbol' : 'code',
    ...(compact && { notation: 'compact', maximumFractionDigits: 1 }),
  })
    .format(n)
    .replace(/[\u00a0\u202f]/g, ' ')
}
export const formatCompact = (n: number) =>
  numberFormat('compact', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/** "+12%", or "12 times as much" where a percentage says little. Null if there is nothing to compare with. */
export function formatChange(now: number, before: number): string | null {
  if (!before) return null
  const share = (now - before) / Math.abs(before)
  if (before > 0 && now / before > 4) return `${formatNumber(Math.round((now / before) * (now / before < 10 ? 10 : 1)) / (now / before < 10 ? 10 : 1))} times as much`
  return `${share > 0 ? '+' : ''}${formatPercent(share)}`
}
export const formatSize = (bytes: number) =>
  bytes < 1e6 ? `${formatNumber(Math.max(1, Math.round(bytes / 1e3)))} KB` : `${formatNumber(Math.round(bytes / 1e5) / 10)} MB`

/** So that a search for € finds amounts in EUR. */
export const currencySign = (currency: string | null) =>
  currency && numberFormat(`sign:${currency}`, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value
