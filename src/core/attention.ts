import type { NormalizedDocument } from '@/models/document'
import { dateOf, numberOf, type Catalog } from './catalog'
import { shift, today } from './dates'
import { matches } from './filter'
import { findHints, findRecurring, missingPeriods, missingText, type HintItem, type HintKind } from './quality'
import type { Card, Settings } from './schema'
import { formatDate } from '@/lib/format'

export interface Attention {
  kind: 'overdue' | 'soon' | 'inbox' | 'gaps' | 'receipts' | HintKind
  label: string
  items: HintItem[]
}

/** Everything that may need someone, most urgent first, without what was marked as fine. */
export function findAttention(docs: NormalizedDocument[], settings: Settings, catalog: Catalog, settled: Set<number>, now = today()): Attention[] {
  const groups: Attention[] = []
  const fine = new Set(settings.dismissed)
  const add = (kind: Attention['kind'], label: string, items: HintItem[]) => {
    const open = items.filter((i) => !fine.has(i.key))
    if (open.length) groups.push({ kind, label, items: open })
  }

  const due = settings.due
  if (due && catalog.byRef.get(due.field)?.type === 'date') {
    const soon = shift(now, { days: due.days ?? 14 })
    const open = docs
      .map((doc) => ({ doc, day: dateOf(doc, due.field) }))
      .filter((x): x is { doc: NormalizedDocument; day: string } => x.day !== null && x.day <= soon && !settled.has(x.doc.id) && !(due.unless?.length && matches(x.doc, due.unless, catalog, now)))
      .sort((a, b) => a.day.localeCompare(b.day))
    const item = ({ doc, day }: (typeof open)[number]) => ({ key: `due:${doc.id}:${day}`, docs: [doc], text: `Due ${formatDate(day)}` })
    add('overdue', 'Overdue', open.filter((x) => x.day < now).map(item))
    add('soon', 'Due soon', open.filter((x) => x.day >= now).map(item))
  }
  add('inbox', 'In the inbox', inboxOf(docs).map((doc) => ({ key: `inbox:${doc.id}`, docs: [doc] })))

  const hints = findHints(docs, catalog, settled, now)
  const hint = (kind: HintKind, label: string) => add(kind, label, hints.find((h) => h.kind === kind)?.items ?? [])
  hint('twins', 'Perhaps counted twice')
  hint('numbers', 'Same number on two documents')
  add(
    'gaps', 'Missing metadata',
    docs.filter((d) => d.gaps.length).map((d) => ({
      key: `gaps:${d.id}:${[...d.gaps].sort().join(',')}`, docs: [d], text: `No ${d.gaps.map((ref) => catalog.byRef.get(ref)?.label ?? ref).join(', ')}`,
    })),
  )
  add(
    'receipts', 'Missing receipts',
    catalog.fields.filter((f) => f.type === 'money').flatMap((f) =>
      findRecurring(docs, f.ref, settled, now, settings.recurring).filter((r) => !r.stopped && r.missing.length).map((r) => ({
        key: `receipts:${r.key}:${r.missing.at(-1)}`, docs: [r.entries.at(-1)!.doc], text: `${r.correspondent}: ${missingText(r)} (${missingPeriods(r)})`,
      })),
    ),
  )
  hint('unusual', 'Unusually high amount')
  hint('zero', 'Amount of zero')
  hint('future', 'Date in the future')
  hint('undated', 'Without a date')
  hint('fileDate', 'Date does not fit the file name')
  hint('tagYear', 'Date does not fit a tag')
  hint('senders', 'Perhaps the same correspondent')
  return groups
}

export const inboxOf = (docs: NormalizedDocument[]) => docs.filter((d) => d.tags.some((t) => t.isInbox))

export interface Deadline {
  doc: NormalizedDocument
  /** The day in the document, such as the end of a contract. */
  ends: string
  /** The last day to act: that day less the notice period. */
  day: string
  state: 'past' | 'soon' | 'later'
}

export function findDeadlines(docs: NormalizedDocument[], card: Pick<Card, 'dateField' | 'noticeField' | 'noticeUnit'>, now = today()): Deadline[] {
  if (!card.dateField) return []
  return docs
    .flatMap((doc): Deadline[] => {
      const ends = dateOf(doc, card.dateField!)
      if (!ends) return []
      const notice = card.noticeField ? Math.round(numberOf(doc, card.noticeField)?.value ?? 0) : 0
      const unit = card.noticeUnit ?? 'months'
      const day = !notice ? ends : shift(ends, unit === 'months' ? { months: -notice } : { days: -notice * (unit === 'weeks' ? 7 : 1) })
      return [{ doc, ends, day, state: day < now ? 'past' : day <= shift(now, { days: 30 }) ? 'soon' : 'later' }]
    })
    // Over for good is no deadline any more; a notice missed on a running contract is.
    .filter((d) => d.ends >= now)
    .sort((a, b) => a.day.localeCompare(b.day))
}

/** A calendar file with one all-day entry per line. */
export function toCalendar(events: { id: string; day: string; title: string; url?: string }[], stamp = new Date()): string {
  const text = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
  const day = (d: string) => d.replaceAll('-', '')
  // Lines may be 75 bytes long; longer ones continue after a space.
  const fold = (line: string) => {
    const parts = ['']
    let size = 0
    for (const c of line) {
      const bytes = new TextEncoder().encode(c).length
      if (size + bytes > 73) {
        parts.push('')
        size = 0
      }
      parts[parts.length - 1] += c
      size += bytes
    }
    return parts.join('\r\n ')
  }
  const at = stamp.toISOString().replace(/[-:]|\.\d+/g, '')
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Paperless Insights//EN',
    ...events.flatMap((e) => [
      'BEGIN:VEVENT', `UID:${e.id}@paperless-insights`, `DTSTAMP:${at}`, `DTSTART;VALUE=DATE:${day(e.day)}`, `DTEND;VALUE=DATE:${day(shift(e.day, { days: 1 }))}`,
      `SUMMARY:${text(e.title)}`, ...(e.url ? [`URL:${e.url}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n'
}
