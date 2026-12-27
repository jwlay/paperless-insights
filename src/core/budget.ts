import type { NormalizedDocument } from '@/models/document'
import { computeResult, type Context, type Note } from './aggregate'
import { dateOf, optionLabel } from './catalog'
import { nextPeriod, periodStart, today } from './dates'
import type { Card } from './schema'
import type { Entry } from './totals'

export interface BudgetLine {
  value: string
  label: string
  limit: number
  spent: number
  entries: Entry[]
}

/** What was spent of each limit in the running month or year, and how much of that time has passed. */
export function computeBudget(docs: NormalizedDocument[], card: Card, ctx: Context, now = today()) {
  const period = card.compare ?? 'year'
  const from = periodStart(now, period)
  const next = nextPeriod(from, period)
  const running = docs.filter((d) => {
    const day = dateOf(d, card.dateField ?? 'created')
    return day !== null && day >= from && day < next
  })
  const result = computeResult(running, { ...card, kind: 'pivot', splitBy: undefined, sort: undefined }, ctx, now)
  const panel = result.panels[0]
  const isSet = card.groupBy?.field.startsWith('set:')
  const field = ctx.catalog.byRef.get(isSet ? 'tags' : (card.groupBy?.field ?? ''))
  const lines = (card.budgets ?? []).map(({ value, amount }): BudgetLine => {
    const mark = panel?.marks.find((m) => m.key === value)
    return { value, label: optionLabel(field, value), limit: amount, spent: mark?.value ?? 0, entries: mark?.entries ?? [] }
  })
  const day = (d: string) => Date.parse(d) / 864e5
  const notes: Note[] = result.notes.filter((n) => !['zero', 'none', 'other', 'multiple'].includes(n.kind))
  return { lines, currency: panel?.currency ?? null, notes, result, period, passed: (day(now) - day(from) + 1) / (day(next) - day(from)) }
}
