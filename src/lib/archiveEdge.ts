import type { NormalizedDocument } from '@/models/document'
import type { MonthRange } from '@/context/ArchiveContext'

export interface Bucket extends MonthRange {
  year: number
  count: number
}

const monthIndex = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1
const monthKey = (index: number) =>
  `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`

/**
 * Splits the archive's whole time span into even buckets: months for up to
 * twelve years, then quarters, then years, so the bars stay wide enough to hit.
 * Always starts in January and ends in December so years line up.
 */
export function computeBuckets(docs: NormalizedDocument[]): Bucket[] {
  let first = Infinity
  let last = -Infinity
  for (const { createdDate } of docs) {
    if (!createdDate) continue
    const year = Number(createdDate.slice(0, 4))
    first = Math.min(first, year)
    last = Math.max(last, year)
  }
  if (first > last) return []

  const years = last - first + 1
  const size = years <= 12 ? 1 : years <= 40 ? 3 : 12
  const buckets: Bucket[] = []
  for (let i = first * 12; i < (last + 1) * 12; i += size) {
    buckets.push({ from: monthKey(i), to: monthKey(i + size - 1), year: Math.floor(i / 12), count: 0 })
  }
  for (const { createdDate } of docs) {
    if (createdDate) buckets[Math.floor((monthIndex(createdDate) - first * 12) / size)].count += 1
  }
  return buckets
}

export function inRange(doc: NormalizedDocument, range: MonthRange | null): boolean {
  if (!range) return true
  const month = doc.createdDate?.slice(0, 7)
  return month != null && month >= range.from && month <= range.to
}
