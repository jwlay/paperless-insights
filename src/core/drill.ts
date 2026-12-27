import { z } from 'zod'
import type { NormalizedDocument } from '@/models/document'
import { numberOf, type Catalog } from './catalog'
import { matches } from './filter'
import type { Settings } from './schema'
import { rateFor, type Entry } from './totals'

/** How to read the amount of a document again, after a reload. */
const unitSchema = z.object({
  field: z.string(),
  currency: z.string().nullable(),
  /** Converted into `currency`. */
  base: z.boolean().optional(),
  /** Expenses count as negative. */
  net: z.boolean().optional(),
})
export type Unit = z.infer<typeof unitSchema>

/** The list behind a number, small enough for the address. */
export const drillSchema = z.object({
  title: z.string(),
  ids: z.string(),
  unit: unitSchema.optional(),
  /** For averages and the like, where the total is not the sum. */
  total: z.number().optional(),
})
export type DrillState = z.infer<typeof drillSchema>

/** 5, 6, 7, 20 becomes "5.1*2.d": differences in base 36, repeated ones counted. */
export function encodeIds(ids: number[]): string {
  const parts: { step: number; times: number }[] = []
  let last = 0
  for (const id of [...ids].sort((a, b) => a - b)) {
    const step = id - last
    last = id
    const previous = parts.at(-1)
    if (previous?.step === step) previous.times += 1
    else parts.push({ step, times: 1 })
  }
  return parts.map(({ step, times }) => step.toString(36) + (times > 1 ? `*${times.toString(36)}` : '')).join('.')
}

const MOST = 100_000
export function decodeIds(text: string): number[] {
  const ids: number[] = []
  let last = 0
  for (const part of text.split('.')) {
    const [step, times] = part.split('*')
    const by = parseInt(step, 36)
    if (!(by >= 0)) continue
    // A link is anyone's input, so it can't be allowed to ask for endless work.
    for (let n = Math.min(times ? parseInt(times, 36) || 0 : 1, MOST - ids.length); n > 0; n--) ids.push((last += by))
  }
  return ids
}

export const isIncome = (doc: NormalizedDocument, settings: Settings, catalog: Catalog) =>
  !!settings.income?.length && matches(doc, settings.income, catalog)

/** What a document adds to a number, or null if it has no part in it. */
export function valueIn(doc: NormalizedDocument, unit: Unit, settings: Settings, catalog: Catalog): number | null {
  const amount = numberOf(doc, unit.field)
  if (!amount) return null
  const sign = unit.net && !isIncome(doc, settings, catalog) ? -1 : 1
  if (!unit.base) return amount.currency === unit.currency ? sign * amount.value : null
  const rate = amount.currency && rateFor(settings, amount.currency, doc.createdDate)
  // Rounded per document, so the parts add up to the whole.
  return rate ? sign * (Math.round(amount.value * rate.rate * 100) / 100) : null
}

export function drillEntries(drill: DrillState, docs: NormalizedDocument[], settings: Settings, catalog: Catalog): Entry[] {
  const byId = new Map(docs.map((d) => [d.id, d]))
  return decodeIds(drill.ids).flatMap((id) => {
    const doc = byId.get(id)
    return doc ? [{ doc, value: drill.unit ? (valueIn(doc, drill.unit, settings, catalog) ?? 0) : 0 }] : []
  })
}
