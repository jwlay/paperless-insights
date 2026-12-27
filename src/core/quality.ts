import type { NormalizedDocument } from '@/models/document'
import { dateOf, isEmpty, numberOf, type Catalog } from './catalog'
import { shift, today } from './dates'
import type { INTERVALS, Settings } from './schema'
import { formatCount, formatDate, formatMonth } from '@/lib/format'
import { addUp, type Entry } from './totals'

export interface HintItem {
  /** Stays the same as long as the facts do, so that "This is fine" holds until something changes. */
  key: string
  docs: NormalizedDocument[]
  /** What exactly, where the documents alone don't show it. */
  text?: string
}
export type HintKind = 'twins' | 'numbers' | 'unusual' | 'zero' | 'future' | 'undated' | 'fileDate' | 'tagYear' | 'senders'
export interface Hint {
  kind: HintKind
  text: string
  items: HintItem[]
}

export const plain = (docs: Iterable<NormalizedDocument>): Entry[] => [...docs].map((doc) => ({ doc, value: 0 }))
export const hintDocs = (items: HintItem[]) => [...new Set(items.flatMap((i) => i.docs))]
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

const DATE = String.raw`(?:19|20)\d\d[-._]?(?:0[1-9]|1[0-2])(?:[-._]?(?:0[1-9]|[12]\d|3[01]))?(?:[-_T ]?\d{6})?`
const DATES = new RegExp(String.raw`(?<!\d)${DATE}(?!\d)`, 'g')
/** Things in a title or file name that look like an invoice number: enough digits, and no date. */
function numbersIn(doc: NormalizedDocument): Set<string> {
  const text = `${doc.title} ${doc.originalFileName?.replace(/\.\w+$/, '') ?? ''}`.replace(DATES, ' ')
  return new Set(text.toUpperCase().split(/[^\p{L}\p{N}/-]+/u).map((t) => t.replace(/^[/-]+|[/-]+$/g, '')).filter((t) => (t.match(/\d/g)?.length ?? 0) >= 5))
}

function dateInFileName(name: string | null): string | null {
  const iso = /(?<!\d)((?:19|20)\d\d)[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(name ?? '')
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const local = /(?<!\d)(0[1-9]|[12]\d|3[01])[-._](0[1-9]|1[0-2])[-._]((?:19|20)\d\d)(?!\d)/.exec(name ?? '')
  return local ? `${local[3]}-${local[2]}-${local[1]}` : null
}

// Legal forms of companies around the world. Not a list of anyone's correspondents.
const LEGAL = /[\s,]+(?:ag|gmbh|mbh|ug|kg|ohg|gbr|se|e\.? ?v|eg|co|company|inc|incorporated|corp|corporation|llc|llp|ltd|limited|plc|pty|sa|sas|sarl|sàrl|spa|srl|bv|nv|ab|as|asa|aps|oy|oyj|kft|sro|doo|sl|lda|ltda)\.?$/
function withoutLegalForm(name: string): string {
  let text = name.toLowerCase().trim().replace(/\b(\p{L})\.(?=\p{L}\.)/gu, '$1').replace(/&/g, ' ')
  for (let next = text.replace(LEGAL, '').trim(); next !== text && next; next = text.replace(LEGAL, '').trim()) text = next
  return text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Things that may well be fine, but are worth a look. `settled` documents are already left out of totals. */
export function findHints(docs: NormalizedDocument[], catalog: Catalog, settled: Set<number> = new Set(), now = today()): Hint[] {
  const hints: Hint[] = []
  const add = (kind: HintKind, text: string, items: HintItem[]) => {
    if (items.length) hints.push({ kind, text, items })
  }
  const each = (kind: HintKind, found: NormalizedDocument[], fact: (d: NormalizedDocument) => unknown = () => '') =>
    found.map((d) => ({ key: `${kind}:${d.id}:${fact(d) ?? ''}`, docs: [d] }))
  const ids = (list: NormalizedDocument[]) => list.map((d) => d.id).sort((a, b) => a - b).join(',')

  const twins: HintItem[] = []
  const paired = new Set<string>()
  const unusual: HintItem[] = []
  const zero: HintItem[] = []
  for (const field of catalog.fields.filter((f) => f.type === 'money')) {
    zero.push(...each('zero', docs.filter((d) => numberOf(d, field.ref)?.value === 0), () => field.ref))
    const bySender = new Map<string, { doc: NormalizedDocument; value: number }[]>()
    for (const doc of docs) {
      const amount = numberOf(doc, field.ref)
      if (!amount || doc.correspondentId == null) continue
      const key = `${doc.correspondentId} ${amount.currency}`
      bySender.set(key, [...(bySender.get(key) ?? []), { doc, value: amount.value }])
    }
    for (const group of bySender.values()) {
      const sorted = [...group].sort((a, b) => a.value - b.value || (a.doc.createdDate ?? '').localeCompare(b.doc.createdDate ?? ''))
      // One that is left out of totals is not counted twice, so there is nothing to settle.
      const counted = sorted.filter(({ doc, value }) => value && doc.createdDate && !settled.has(doc.id))
      let run: NormalizedDocument[] = []
      const finish = () => {
        if (run.length > 1 && !paired.has(ids(run))) {
          paired.add(ids(run))
          twins.push({ key: `twins:${ids(run)}`, docs: run })
        }
      }
      counted.forEach(({ doc, value }, i) => {
        const previous = counted[i - 1]
        if (previous?.value === value && days(previous.doc.createdDate!, doc.createdDate!) <= 7) run.push(doc)
        else {
          finish()
          run = [doc]
        }
      })
      finish()
      const median = sorted[Math.floor(sorted.length / 2)].value
      // Needs a few documents before "usual" means anything.
      if (sorted.length >= 4 && median > 0) {
        unusual.push(...sorted.filter(({ value }) => value > median * 5).map(({ doc, value }) => ({ key: `unusual:${doc.id}:${value}`, docs: [doc] })))
      }
    }
  }
  add('twins', 'Same correspondent, amount and currency within a week, and both are counted', twins)

  const byNumber = new Map<string, NormalizedDocument[]>()
  for (const doc of docs) {
    if (settled.has(doc.id)) continue
    for (const number of numbersIn(doc)) byNumber.set(number, [...(byNumber.get(number) ?? []), doc])
  }
  // On more than three documents it is a customer or contract number.
  const numbers = [...byNumber]
    .filter(([, list]) => list.length > 1 && list.length <= 3 && new Set(list.map((d) => d.correspondentId).filter((c) => c != null)).size <= 1)
    .filter(([, list]) => !paired.has(ids(list)))
  add('numbers', 'Same number in the title or file name', numbers.map(([number, list]) => ({ key: `numbers:${ids(list)}`, docs: list, text: number })))

  add('unusual', 'Amount far above what this correspondent usually charges', unusual)
  add('zero', 'Amount of exactly zero', zero)
  add('future', 'Document date in the future', each('future', docs.filter((d) => (d.createdDate ?? '') > now), (d) => d.createdDate))
  add('undated', 'Without a document date', each('undated', docs.filter((d) => !d.createdDate)))
  add(
    'fileDate',
    'Document date more than a year away from the date in the file name',
    docs.flatMap((d) => {
      const named = dateInFileName(d.originalFileName)
      return named && d.createdDate && days(named, d.createdDate) > 366 ? [{ key: `fileDate:${d.id}:${d.createdDate}`, docs: [d], text: `File name says ${formatDate(named)}` }] : []
    }),
  )
  add(
    'tagYear',
    'Year in a tag more than a year away from the document date',
    each(
      'tagYear',
      docs.filter((d) => {
        const year = Number(d.createdDate?.slice(0, 4))
        return year > 0 && d.tags.some((t) => {
          const tagged = Number(/(?<!\d)((?:19|20)\d{2})(?!\d)/.exec(t.name)?.[1])
          return tagged > 0 && Math.abs(tagged - year) > 1
        })
      }),
      (d) => d.createdDate,
    ),
  )
  const spellings = new Map<string, Map<string, NormalizedDocument[]>>()
  for (const doc of docs) {
    if (!doc.correspondent) continue
    const base = withoutLegalForm(doc.correspondent)
    const names = spellings.get(base) ?? new Map<string, NormalizedDocument[]>()
    spellings.set(base, names.set(doc.correspondent, [...(names.get(doc.correspondent) ?? []), doc]))
  }
  add(
    'senders',
    'Correspondents that may be the same',
    [...spellings.values()].filter((names) => names.size > 1).map((names) => ({
      key: `senders:${[...names.keys()].sort().join('|')}`,
      docs: [...names.values()].flat(),
      text: [...names.keys()].sort((a, b) => a.length - b.length).map((n) => `“${n}”`).join(' and '),
    })),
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

type Interval = (typeof INTERVALS)[number]
export type Decision = NonNullable<Settings['recurring']>[number]

export interface Recurring {
  key: string
  correspondent: string
  correspondentId: string
  currency: string | null
  interval: Interval
  amount: number
  yearly: number
  last: string
  next: string
  /** Last amount against the one before. */
  change: number
  stopped: boolean
  /** Too few payments to be sure. */
  uncertain: boolean
  /** First days of the periods in which a payment was expected and none was found. */
  missing: string[]
  decision?: Decision
  entries: Entry[]
}

const RHYTHMS = [
  { interval: 'weekly', days: 7, tolerance: 1, perYear: 52, step: { days: 7 }, patience: 4 },
  { interval: 'monthly', days: 30.44, tolerance: 5, perYear: 12, step: { months: 1 }, patience: 3 },
  { interval: 'quarterly', days: 91.3, tolerance: 10, perYear: 4, step: { months: 3 }, patience: 2 },
  { interval: 'yearly', days: 365.25, tolerance: 20, perYear: 1, step: { months: 12 }, patience: 2 },
] as const
type Rhythm = (typeof RHYTHMS)[number]

/** How many intervals a gap spans: 1 for the next payment, more if some are missing, 0 if it doesn't fit. */
function spans(gap: number, rhythm: Rhythm): number {
  const times = Math.round(gap / rhythm.days)
  return times >= 1 && Math.abs(gap - times * rhythm.days) <= rhythm.tolerance ? times : 0
}
const dayOfEntry = (e: Entry) => e.doc.createdDate!
const gapsOf = (entries: Entry[]) => entries.slice(1).map((e, i) => days(dayOfEntry(e), dayOfEntry(entries[i])))

/** `steady` amounts may have gaps; without them only an almost unbroken series counts. */
function findRhythm(entries: Entry[], steady: boolean): { rhythm: Rhythm; uncertain: boolean } | null {
  const gaps = gapsOf(entries)
  for (const rhythm of RHYTHMS) {
    const times = gaps.map((g) => spans(g, rhythm))
    const single = times.filter((t) => t === 1).length
    if (entries.length >= 3 && single >= gaps.length * 0.7) return { rhythm, uncertain: false }
    if (!steady) continue
    if (rhythm.interval === 'yearly') {
      if (gaps.length && times.every((t) => t > 0) && single > 0) return { rhythm, uncertain: entries.length < 3 }
      continue
    }
    const fitting = times.filter((t) => t > 0).length
    const expected = times.reduce((a, b) => a + b, 0)
    if (entries.length >= 3 && single > 0 && fitting >= gaps.length * 0.8 && expected <= entries.length * 4) return { rhythm, uncertain: entries.length < 4 }
  }
  return null
}

/** Splits payments where the amount jumps by more than a quarter. */
function byAmount(entries: Entry[]): Entry[][] {
  const groups: Entry[][] = []
  for (const entry of [...entries].sort((a, b) => a.value - b.value)) {
    const group = groups.at(-1)
    if (group && entry.value <= group.at(-1)!.value * 1.25) group.push(entry)
    else groups.push([entry])
  }
  return groups.map((g) => g.sort((a, b) => dayOfEntry(a).localeCompare(dayOfEntry(b))))
}

/** Payments to the same correspondent, in one currency, at a steady interval, with those that are missing. */
export function findRecurring(
  docs: NormalizedDocument[], ref: string, excluded: Set<number>, now = today(), decisions: Decision[] = [],
): Recurring[] {
  const senders = new Map<string, Entry[]>()
  for (const doc of docs) {
    const amount = numberOf(doc, ref)
    if (!amount || amount.value <= 0 || !doc.correspondent || !dateOf(doc, 'created') || excluded.has(doc.id)) continue
    const key = `${doc.correspondentId} ${amount.currency ?? ''}`
    senders.set(key, [...(senders.get(key) ?? []), { doc, value: amount.value }])
  }
  const found: Recurring[] = []
  for (const [sender, all] of senders) {
    all.sort((a, b) => dayOfEntry(a).localeCompare(dayOfEntry(b)))
    // An invoice and its receipt are one payment.
    const entries = all.filter((e, i) => !all.slice(Math.max(0, i - 3), i).some((o) => o.value === e.value && days(dayOfEntry(o), dayOfEntry(e)) <= 3))
    const groups = byAmount(entries)
    // One after the other is a price that changed, side by side are two subscriptions.
    // ponytail: two subscriptions at the same price are taken for one with odd dates.
    const inTime = [...groups].sort((a, b) => dayOfEntry(a[0]).localeCompare(dayOfEntry(b[0])))
    const priceChanges = inTime.every((g, i) => i === 0 || (dayOfEntry(inTime[i - 1].at(-1)!) < dayOfEntry(g[0]) && g[0].value <= inTime[i - 1].at(-1)!.value * 2))
    const candidates = findRhythm(entries, priceChanges) ? [{ list: entries, steady: priceChanges }] : groups.map((list) => ({ list, steady: true }))
    const [correspondentId, currency] = sender.split(' ')

    for (const { list, steady } of candidates) {
      const last = list.at(-1)!
      const decision = decisions
        .filter((d) => d.correspondent === correspondentId && (d.currency ?? '') === currency && Math.max(d.amount, last.value) <= Math.min(d.amount, last.value) * 1.5)
        .sort((a, b) => Math.abs(a.amount - last.value) - Math.abs(b.amount - last.value))[0]
      const natural = findRhythm(list, steady)
      const rhythm = decision?.interval ? RHYTHMS.find((r) => r.interval === decision.interval) : natural?.rhythm
      if (!rhythm || list.length < 2 || decision?.status === 'ignored') continue

      const missing: string[] = []
      gapsOf(list).forEach((gap, i) => {
        for (let n = 1; n < spans(gap, rhythm); n++) missing.push(repeat(dayOfEntry(list[i]), rhythm, n))
      })
      let next = repeat(dayOfEntry(last), rhythm, 1)
      const late: string[] = []
      while (late.length < 200 && shift(next, { days: Math.ceil(rhythm.days / 2) }) < now) {
        late.push(next)
        next = repeat(dayOfEntry(last), rhythm, late.length + 1)
      }
      const stopped = decision?.status === 'ended' || (decision?.status !== 'confirmed' && late.length >= rhythm.patience)
      found.push({
        key: `${sender} ${Math.round(list[0].value)}`,
        correspondent: last.doc.correspondent!,
        correspondentId,
        currency: currency || null,
        interval: rhythm.interval,
        amount: last.value,
        yearly: addUp([last.value * rhythm.perYear]),
        last: dayOfEntry(last),
        next,
        change: addUp([last.value, -list.at(-2)!.value]),
        stopped,
        uncertain: !decision && (natural?.uncertain ?? false),
        missing: stopped ? missing : [...missing, ...late],
        decision,
        entries: list,
      })
    }
  }
  return found.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly)
}

const repeat = (from: string, { step }: Rhythm, times: number) =>
  shift(from, 'days' in step ? { days: step.days * times } : { months: step.months * times })

const UNITS: Record<Interval, string> = { weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year' }
/** "5 months without a receipt" */
export const missingText = (r: Pick<Recurring, 'interval' | 'missing'>) =>
  `${formatCount(r.missing.length)} ${UNITS[r.interval]}${r.missing.length === 1 ? '' : 's'} without a receipt`
export const missingPeriods = (r: Pick<Recurring, 'interval' | 'missing'>) =>
  r.missing.map((day) => (r.interval === 'yearly' ? day.slice(0, 4) : r.interval === 'weekly' ? formatDate(day) : formatMonth(day))).join(', ')
