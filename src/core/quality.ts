import type { NormalizedDocument } from '@/models/document'
import { dateOf, isEmpty, numberOf, type Catalog } from './catalog'
import { shift, today } from './dates'
import { addUp, type Entry } from './totals'

export interface Hint {
  text: string
  entries: Entry[]
}

const plain = (docs: Iterable<NormalizedDocument>): Entry[] => [...docs].map((doc) => ({ doc, value: 0 }))
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

/** Things that may well be fine, but are worth a look. */
export function findHints(docs: NormalizedDocument[], catalog: Catalog, now = today()): Hint[] {
  const hints: Hint[] = []
  const add = (text: string, found: Iterable<NormalizedDocument>) => {
    const entries = plain(found)
    if (entries.length) hints.push({ text, entries })
  }

  const twins = new Set<NormalizedDocument>()
  const unusual = new Set<NormalizedDocument>()
  for (const field of catalog.fields.filter((f) => f.type === 'money')) {
    const bySender = new Map<string, { doc: NormalizedDocument; value: number }[]>()
    for (const doc of docs) {
      const amount = numberOf(doc, field.ref)
      if (!amount || doc.correspondentId == null) continue
      const key = `${doc.correspondentId} ${amount.currency}`
      bySender.set(key, [...(bySender.get(key) ?? []), { doc, value: amount.value }])
    }
    for (const group of bySender.values()) {
      const sorted = [...group].sort((a, b) => a.value - b.value || (a.doc.createdDate ?? '').localeCompare(b.doc.createdDate ?? ''))
      for (let i = 1; i < sorted.length; i++) {
        const [a, b] = [sorted[i - 1], sorted[i]]
        if (a.value !== b.value || !a.value || !a.doc.createdDate || !b.doc.createdDate) continue
        if (days(a.doc.createdDate, b.doc.createdDate) <= 7) twins.add(a.doc).add(b.doc)
      }
      const median = sorted[Math.floor(sorted.length / 2)].value
      // Needs a few documents before "usual" means anything.
      if (sorted.length >= 4 && median > 0) {
        for (const { doc, value } of sorted) if (value > median * 5) unusual.add(doc)
      }
    }
  }
  add('Same correspondent, amount and currency within a week: possible duplicates', twins)
  add('Amount far above what this correspondent usually charges', unusual)
  add('Document date in the future', docs.filter((d) => (d.createdDate ?? '') > now))
  add('Without a document date', docs.filter((d) => !d.createdDate))
  add(
    'Year in a tag more than a year away from the document date',
    docs.filter((d) => {
      const year = Number(d.createdDate?.slice(0, 4))
      return year > 0 && d.tags.some((t) => {
        const tagged = Number(/(?<!\d)((?:19|20)\d{2})(?!\d)/.exec(t.name)?.[1])
        return tagged > 0 && Math.abs(tagged - year) > 1
      })
    }),
  )
  return hints
}

export interface Completeness {
  ref: string
  label: string
  share: number
  empty: Entry[]
  /** By year of the document date. */
  years: Map<string, number>
}

/** How many documents have each field, leaving out fields nobody uses. */
export function completeness(docs: NormalizedDocument[], catalog: Catalog): { rows: Completeness[]; years: string[] } {
  const years = [...new Set(docs.map((d) => d.createdDate?.slice(0, 4)).filter((y) => y !== undefined))].sort().slice(-4)
  const rows = catalog.fields
    .filter((f) => !['title', 'fileName', 'added', 'modified', 'missing', 'pageCount'].includes(f.ref))
    .map((field) => {
      const filled = (list: NormalizedDocument[]) =>
        list.length ? list.filter((d) => !isEmpty(d, field)).length / list.length : 0
      return {
        ref: field.ref,
        label: field.label,
        share: filled(docs),
        empty: plain(docs.filter((d) => isEmpty(d, field))),
        years: new Map(years.map((y) => [y, filled(docs.filter((d) => d.createdDate?.startsWith(y)))])),
      }
    })
    .filter((row) => row.share > 0)
  return { rows, years }
}

export interface Recurring {
  key: string
  correspondent: string
  currency: string | null
  interval: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  amount: number
  yearly: number
  last: string
  next: string
  /** Last amount against the one before. */
  change: number
  stopped: boolean
  entries: Entry[]
}

const INTERVALS = [
  { interval: 'weekly', min: 6, max: 8, perYear: 52, step: { days: 7 } },
  { interval: 'monthly', min: 26, max: 35, perYear: 12, step: { months: 1 } },
  { interval: 'quarterly', min: 82, max: 100, perYear: 4, step: { months: 3 } },
  { interval: 'yearly', min: 345, max: 385, perYear: 1, step: { months: 12 } },
] as const

/** Payments to the same correspondent, in one currency, at a steady interval. */
export function findRecurring(docs: NormalizedDocument[], ref: string, excluded: Set<number>, now = today()): Recurring[] {
  const groups = new Map<string, Entry[]>()
  for (const doc of docs) {
    const amount = numberOf(doc, ref)
    if (!amount || amount.value <= 0 || !doc.correspondent || !dateOf(doc, 'created') || excluded.has(doc.id)) continue
    const key = `${doc.correspondentId} ${amount.currency ?? ''}`
    groups.set(key, [...(groups.get(key) ?? []), { doc, value: amount.value }])
  }
  const found: Recurring[] = []
  for (const [key, entries] of groups) {
    if (entries.length < 3) continue
    entries.sort((a, b) => a.doc.createdDate!.localeCompare(b.doc.createdDate!))
    const gaps = entries.slice(1).map((e, i) => days(e.doc.createdDate!, entries[i].doc.createdDate!))
    // ponytail: one subscription per correspondent and currency; split by similar
    // amount if someone has two from the same company.
    const kind = INTERVALS.find(({ min, max }) => gaps.filter((g) => g >= min && g <= max).length >= gaps.length * 0.7)
    if (!kind) continue
    const last = entries[entries.length - 1]
    const next = shift(last.doc.createdDate!, kind.step)
    found.push({
      key,
      correspondent: last.doc.correspondent!,
      currency: key.split(' ')[1] || null,
      interval: kind.interval,
      amount: last.value,
      yearly: addUp([last.value * kind.perYear]),
      last: last.doc.createdDate!,
      next,
      change: addUp([last.value, -entries[entries.length - 2].value]),
      stopped: days(now, next) > kind.max / 2 && next < now,
      entries,
    })
  }
  return found.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly)
}
