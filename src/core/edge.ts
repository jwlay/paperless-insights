import type { NormalizedDocument } from '@/models/document'
import { nextPeriod, shift } from './dates'

export interface Bucket {
  from: string
  to: string
  year: number
  docs: NormalizedDocument[]
}

/**
 * Splits the archive's whole time span into even buckets: months for up to
 * twelve years, then quarters, then years, so the bars stay wide enough to hit.
 * Always starts in January and ends in December so years line up.
 */
export function computeBuckets(docs: NormalizedDocument[]): Bucket[] {
  const years = docs.flatMap((d) => (d.createdDate ? [Number(d.createdDate.slice(0, 4))] : []))
  if (years.length === 0) return []
  const first = years.reduce((a, b) => Math.min(a, b))
  const last = years.reduce((a, b) => Math.max(a, b))
  const span = last - first + 1
  const period = span <= 12 ? 'month' : span <= 40 ? 'quarter' : 'year'
  const buckets: Bucket[] = []
  for (let from = `${String(first).padStart(4, '0')}-01-01`; Number(from.slice(0, 4)) <= last; ) {
    const next = nextPeriod(from, period)
    buckets.push({ from, to: shift(next, { days: -1 }), year: Number(from.slice(0, 4)), docs: [] })
    from = next
  }
  const perYear = buckets.length / span
  for (const doc of docs) {
    if (!doc.createdDate) continue
    const inYear = Math.floor(((Number(doc.createdDate.slice(5, 7)) - 1) / 12) * perYear)
    buckets[(Number(doc.createdDate.slice(0, 4)) - first) * perYear + inYear].docs.push(doc)
  }
  return buckets
}
