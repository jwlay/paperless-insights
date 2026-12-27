import { formatDate, formatMonth, formatMonthName, parseDate } from '@/lib/format'
import type { Period, RELATIVE_PERIODS } from './schema'

// Days are YYYY-MM-DD strings throughout: they sort, compare and never shift
// with the time zone. A period is identified by its first day.

const pad = (n: number, width = 2) => String(n).padStart(width, '0')
export const toDay = (d: Date) => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => toDay(new Date())

/** The local day of a date or timestamp, or null if it isn't one. */
export function dayOf(iso: string | null | undefined): string | null {
  if (!iso) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : toDay(date)
}

export function shift(day: string, { days = 0, months = 0 }: { days?: number; months?: number }): string {
  const date = parseDate(day)
  if (months) {
    // Clamp, so a month before March 31 is February 28 and not March 3.
    const target = new Date(date.getFullYear(), date.getMonth() + months + 1, 0)
    target.setDate(Math.min(date.getDate(), target.getDate()))
    return toDay(target)
  }
  date.setDate(date.getDate() + days)
  return toDay(date)
}

const MONTHS = { month: 1, quarter: 3, year: 12 } as const

export function periodStart(day: string, period: Period, weekStart = 1): string {
  switch (period) {
    case 'day':
      return day
    case 'week':
      return shift(day, { days: -((parseDate(day).getDay() - weekStart + 7) % 7) })
    case 'month':
      return `${day.slice(0, 7)}-01`
    case 'quarter':
      return `${day.slice(0, 5)}${pad(Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1)}-01`
    case 'year':
      return `${day.slice(0, 4)}-01-01`
    case 'monthOfYear':
      return day.slice(5, 7)
  }
}

export function nextPeriod(start: string, period: Period): string {
  if (period === 'day') return shift(start, { days: 1 })
  if (period === 'week') return shift(start, { days: 7 })
  if (period === 'monthOfYear') return pad(Number(start) + 1)
  return shift(start, { months: MONTHS[period] })
}

export function periodLabel(start: string, period: Period): string {
  switch (period) {
    case 'month':
      return formatMonth(start)
    case 'quarter':
      return `Q${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1} ${start.slice(0, 4)}`
    case 'year':
      return start.slice(0, 4)
    case 'monthOfYear':
      return formatMonthName(Number(start))
    default:
      return formatDate(start)
  }
}

/** Every period from the first to the last, including empty ones. */
export function periodsBetween(first: string, last: string, period: Period): string[] {
  if (period === 'monthOfYear') return Array.from({ length: 12 }, (_, i) => pad(i + 1))
  const all: string[] = []
  for (let at = first; at <= last; at = nextPeriod(at, period)) all.push(at)
  return all
}

const COARSER: Partial<Record<Period, Exclude<Period, 'monthOfYear'>>> = { day: 'week', week: 'month', month: 'quarter', quarter: 'year' }

/** The finest period, starting from the requested one, that stays within `max` steps. */
export function fittingPeriod(days: string[], period: Period, max: number): Period {
  if (days.length === 0 || period === 'monthOfYear') return period
  let first = days[0]
  let last = days[0]
  for (const day of days) {
    if (day < first) first = day
    if (day > last) last = day
  }
  const span = (parseDate(last).getTime() - parseDate(first).getTime()) / 864e5
  const length = { day: 1, week: 7, month: 30.4, quarter: 91.3, year: 365, monthOfYear: 1 }
  let fitting: Exclude<Period, 'monthOfYear'> = period
  while (COARSER[fitting] && span / length[fitting] >= max) fitting = COARSER[fitting]!
  return fitting
}

/** First and last day of a relative period; an open end is undefined. */
export function relativeRange(
  period: (typeof RELATIVE_PERIODS)[number],
  now: string,
): { from?: string; to?: string } {
  const monthEnd = (start: string) => shift(shift(start, { months: 1 }), { days: -1 })
  const month = periodStart(now, 'month')
  const year = Number(now.slice(0, 4))
  switch (period) {
    case 'thisMonth':
      return { from: month, to: monthEnd(month) }
    case 'lastMonth': {
      const start = shift(month, { months: -1 })
      return { from: start, to: monthEnd(start) }
    }
    case 'thisYear':
      return { from: `${pad(year, 4)}-01-01`, to: `${pad(year, 4)}-12-31` }
    case 'lastYear':
      return { from: `${pad(year - 1, 4)}-01-01`, to: `${pad(year - 1, 4)}-12-31` }
    case 'last30Days':
      return { from: shift(now, { days: -29 }), to: now }
    case 'last90Days':
      return { from: shift(now, { days: -89 }), to: now }
    case 'next30Days':
      return { from: now, to: shift(now, { days: 30 }) }
    case 'overdue':
      return { to: shift(now, { days: -1 }) }
  }
}
