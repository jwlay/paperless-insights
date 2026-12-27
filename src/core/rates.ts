import { shift, today } from './dates'
import type { Settings } from './schema'
import type { Rate } from './totals'

const CODE = /^[A-Z]{3}$/
const PERIOD = /^\d{4}(-\d{2})?$/

/** 0,9 and 0.9; 1.234,5 and 1,234.5. */
function toNumber(text: string): number {
  const clean = text.trim().replace(/[\s'’]/g, '')
  const last = Math.max(clean.lastIndexOf(','), clean.lastIndexOf('.'))
  return last < 0 ? Number(clean || NaN) : Number(`${clean.slice(0, last).replace(/[.,]/g, '')}.${clean.slice(last + 1)}`)
}
/** 2025, 2025-03, 03/2025, 2025-03-31 */
function toPeriod(text: string): string | null {
  const t = text.trim()
  if (PERIOD.test(t)) return t
  const day = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/.exec(t)
  if (day) return `${day[1]}-${day[2].padStart(2, '0')}`
  const month = /^(\d{1,2})[/.-](\d{4})$/.exec(t)
  return month ? `${month[2]}-${month[1].padStart(2, '0')}` : null
}

/**
 * Reads rates copied from a spreadsheet or a CSV file, in either shape: one rate
 * per line (currency, period, rate in any order) or a table with a column per currency.
 */
export function parseRates(text: string): { rates: Rate[]; skipped: string[] } {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim())
  const separator = ['\t', ';', ','].find((s) => lines.some((l) => l.includes(s))) ?? /\s+/
  const cells = (line: string) => line.split(separator).map((c) => c.trim().replace(/^"(.*)"$/, '$1'))
  const rates: Rate[] = []
  const skipped: string[] = []
  const header = lines.length ? cells(lines[0]).map((c) => c.toUpperCase()) : []
  const wide = header.slice(1).some((c) => CODE.test(c)) && lines.slice(1).some((l) => toPeriod(cells(l)[0]))
  for (const [i, line] of lines.entries()) {
    const row = cells(line)
    if (wide) {
      const period = toPeriod(row[0])
      if (i === 0) continue
      const found = header.flatMap((currency, n): Rate[] => (n > 0 && CODE.test(currency) && toNumber(row[n] ?? '') > 0 ? [{ currency, period: period!, rate: toNumber(row[n]) }] : []))
      if (period && found.length) rates.push(...found)
      else skipped.push(line)
      continue
    }
    const currency = row.find((c) => CODE.test(c.toUpperCase()))?.toUpperCase()
    const period = row.map(toPeriod).find((p) => p !== null)
    const rate = row.filter((c) => !CODE.test(c.toUpperCase()) && toPeriod(c) === null).map(toNumber).find((n) => n > 0)
    if (currency && rate) rates.push({ currency, ...(period && { period }), rate })
    else if (i > 0 || rate) skipped.push(line)
  }
  return { rates, skipped }
}

const id = (r: Rate) => `${r.currency} ${r.period ?? ''}`
export function mergeRates(current: Rate[], added: Rate[], replace: boolean): Rate[] {
  const known = new Map(current.map((r) => [id(r), r]))
  for (const r of added) if (replace || !known.has(id(r))) known.set(id(r), r)
  return [...known.values()].sort((a, b) => id(a).localeCompare(id(b)))
}

/** The address of the monthly averages, or null if there is nothing to ask for. It names currencies and a month, nothing else. */
export function ecbUrl(base: string, currencies: string[], from: string): string | null {
  const wanted = [...new Set([...currencies, base])].filter((c) => c !== 'EUR' && CODE.test(c)).sort()
  if (wanted.length === 0) return null
  return `https://data-api.ecb.europa.eu/service/data/EXR/M.${wanted.join('+')}.EUR.SP00.A?format=csvdata&detail=dataonly&startPeriod=${from}`
}

/** The bank says how much of a currency one euro buys; the app needs the worth of one unit in the base currency. */
export function fromEcb(csv: string, base: string): Rate[] {
  const [header = '', ...lines] = csv.replace(/^\ufeff/, '').trim().split(/\r?\n/)
  const names = header.split(',')
  const [c, p, v] = ['CURRENCY', 'TIME_PERIOD', 'OBS_VALUE'].map((n) => names.indexOf(n))
  if (c < 0 || p < 0 || v < 0) throw new Error('unexpected format')
  const perEuro = new Map<string, number>()
  for (const line of lines) {
    const row = line.split(',')
    if (Number(row[v]) > 0 && /^\d{4}-\d{2}$/.test(row[p])) perEuro.set(`${row[c]} ${row[p]}`, Number(row[v]))
  }
  const months = [...new Set([...perEuro.keys()].map((k) => k.split(' ')[1]))]
  const found = [...perEuro].map(([key, value]) => [...key.split(' '), value] as [string, string, number])
  if (base !== 'EUR') found.push(...months.map((m) => ['EUR', m, 1] as [string, string, number]))
  return found.flatMap(([currency, period, value]) => {
    const own = base === 'EUR' ? 1 : perEuro.get(`${base} ${period}`)
    return currency !== base && own ? [{ currency, period, rate: Number((own / value).toPrecision(8)) }] : []
  })
}

/** Finished months without a monthly rate, for currencies that have or need one. */
export function monthsWithoutRate(settings: Settings, used: { currency: string; month: string }[], now = today()): Map<string, string[]> {
  const known = new Set(settings.rates?.map(id))
  const last = shift(`${now.slice(0, 7)}-01`, { days: -1 }).slice(0, 7)
  const result = new Map<string, Set<string>>()
  for (const { currency, month } of used) {
    if (currency === settings.baseCurrency || month > last || known.has(`${currency} ${month}`)) continue
    result.set(currency, (result.get(currency) ?? new Set()).add(month))
  }
  return new Map([...result].map(([c, months]) => [c, [...months].sort()]))
}
