import type { NormalizedDocument } from '@/models/document'
import { nextPeriod, shift } from './dates'

export interface Bucket {
  from: string
  to: string
  docs: NormalizedDocument[]
}
/** One year of the timeline, or a run of empty years cut short. */
export type Stretch = { year: number; buckets: Bucket[] } | { gapFrom: number; gapTo: number }

/**
 * The archive's time span in even buckets: months for up to twelve years, then
 * quarters, then years, so the bars stay wide enough to hit. Two or more empty
 * years in a row become a gap, so that one old document doesn't squeeze the rest.
 */
export function computeStretches(docs: NormalizedDocument[]): Stretch[] {
  const byYear = new Map<number, NormalizedDocument[]>()
  for (const doc of docs) {
    if (!doc.createdDate) continue
    const year = Number(doc.createdDate.slice(0, 4))
    const list = byYear.get(year)
    if (list) list.push(doc)
    else byYear.set(year, [doc])
  }
  const years = [...byYear.keys()].sort((a, b) => a - b)
  const shown = years.flatMap((year, i) => {
    const empty = i === 0 ? 0 : year - years[i - 1] - 1
    return empty === 1 ? [year - 1, year] : [year]
  })
  const period = shown.length <= 12 ? 'month' : shown.length <= 40 ? 'quarter' : 'year'
  return shown.flatMap((year, i): Stretch[] => {
    const buckets: Bucket[] = []
    for (let from = `${String(year).padStart(4, '0')}-01-01`; Number(from.slice(0, 4)) === year; ) {
      const next = nextPeriod(from, period)
      buckets.push({ from, to: shift(next, { days: -1 }), docs: [] })
      from = next
    }
    for (const doc of byYear.get(year) ?? []) {
      buckets[Math.floor(((Number(doc.createdDate!.slice(5, 7)) - 1) / 12) * buckets.length)].docs.push(doc)
    }
    const before = shown[i - 1]
    return [...(i > 0 && year - before > 1 ? [{ gapFrom: before + 1, gapTo: year - 1 }] : []), { year, buckets }]
  })
}
