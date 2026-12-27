import type { NormalizedDocument } from '@/models/document'
import { NONE, computeResult, isTime, keysOf, noneLabel, type Context, type Result } from './aggregate'
import { isEmpty, numberOf } from './catalog'
import type { Csv } from './csv'
import type { Dimension, Filter } from './schema'
import { rateFor } from './totals'

export interface ReportOptions {
  /** The money field, or nothing to count documents. */
  money: string
  group: Dimension
  second?: Dimension
  /** Everything in the base currency, next to the original amount. */
  convert: boolean
  onlyWithAmount: boolean
}
export interface ReportRow {
  doc: NormalizedDocument
  group: string
  second?: string
  /** As written on the document. */
  amount: number | null
  currency: string | null
  /** Only when converting; null without a rate. */
  rate?: number | null
  converted?: number | null
  /** Whether it is part of the totals. */
  counted: boolean
}
export interface Report {
  result: Result
  rows: ReportRow[]
  /** Left out because they have no amount. */
  skipped: number
}

const namesOf = (doc: NormalizedDocument, dim: Dimension, ctx: Context) => keysOf(doc, dim, ctx).map((k) => k.label).join(', ') || noneLabel(dim, ctx.catalog)

export function buildReport(docs: NormalizedDocument[], options: ReportOptions, ctx: Context): Report {
  const { money, group, second, convert, onlyWithAmount } = options
  const listed = money && onlyWithAmount ? docs.filter((d) => numberOf(d, money)) : docs
  const result = computeResult(
    listed,
    { id: 'report', kind: 'pivot', measure: money ? { agg: 'sum', field: money } : { agg: 'count' }, ...(money && { currency: convert ? 'base' : 'each' }), groupBy: group, ...(second && { splitBy: second }) },
    ctx,
  )
  const rows = [...listed]
    .sort((a, b) => (a.createdDate ?? '').localeCompare(b.createdDate ?? '') || a.id - b.id)
    .map((doc): ReportRow => {
      const found = money ? numberOf(doc, money) : null
      const rate = convert && found?.currency ? (rateFor(ctx.settings, found.currency, doc.createdDate)?.rate ?? null) : null
      return {
        doc, group: namesOf(doc, group, ctx), ...(second && { second: namesOf(doc, second, ctx) }),
        amount: found?.value ?? null, currency: found?.currency ?? null,
        ...(convert && { rate, converted: found && rate !== null ? Math.round(found.value * rate * 100) / 100 : null }),
        counted: !ctx.excluded.has(doc.id) && (!money || (found !== null && (!convert || rate !== null))),
      }
    })
  return { result, rows, skipped: docs.length - listed.length }
}

export function reportCsv(report: Report, options: ReportOptions, ctx: Context): Csv {
  const label = (dim: Dimension) => (dim.field.startsWith('set:') ? dim.field.slice(4) : (ctx.catalog.byRef.get(dim.field)?.label ?? 'Group'))
  const { money, convert, second } = options
  return [
    ['Date', 'Title', 'Correspondent', label(options.group), ...(second ? [label(second)] : []), ...(money ? ['Amount', 'Currency'] : []), ...(convert ? ['Rate', `Amount in ${ctx.settings.baseCurrency}`] : []), 'Counted', 'Document ID'],
    ...report.rows.map((r) => [
      r.doc.createdDate, r.doc.title, r.doc.correspondent, r.group, ...(second ? [r.second] : []), ...(money ? [r.amount, r.currency] : []), ...(convert ? [r.rate, r.converted] : []), r.counted ? 'yes' : 'no', r.doc.id,
    ]),
  ]
}

export interface OpenItem {
  text: string
  docs: NormalizedDocument[]
}
/** What someone should look at before handing the documents over. */
export function openItems(docs: NormalizedDocument[], options: ReportOptions, ctx: Context): OpenItem[] {
  const field = ctx.catalog.byRef.get(options.money)
  return [
    { text: noneLabel(options.group, ctx.catalog), docs: docs.filter((d) => keysOf(d, options.group, ctx).length === 0) },
    ...(field ? [{ text: `Without ${field.label}`, docs: docs.filter((d) => isEmpty(d, field)) }] : []),
    { text: 'Still in the inbox', docs: docs.filter((d) => d.tags.some((t) => t.isInbox)) },
  ].filter((i) => i.docs.length > 0)
}

const withoutDates = (filter: Filter, ctx: Context): Filter => filter.filter((c) => 'any' in c || !isTime({ field: c.field }, ctx.catalog))

/** For documents of one year: who sent some the year before under the same filters, but none this time. */
export function missingSenders(docs: NormalizedDocument[], filter: Filter, search: (docs: NormalizedDocument[], filter: Filter) => NormalizedDocument[], ctx: Context): { year: string; senders: string[] } | null {
  const years = new Set(docs.map((d) => d.createdDate?.slice(0, 4)))
  const [year] = years
  if (years.size !== 1 || !year) return null
  const last = String(Number(year) - 1)
  const before = search(ctx.all, withoutDates(filter, ctx)).filter((d) => d.createdDate?.startsWith(last) && !ctx.excluded.has(d.id))
  const here = new Set(docs.map((d) => d.correspondent))
  return { year: last, senders: [...new Set(before.map((d) => d.correspondent))].filter((s): s is string => s !== null && !here.has(s)).sort() }
}

/** One folder per category; a document in several goes into the first, so that nothing is there twice. */
export function folderOf(doc: NormalizedDocument, dim: Dimension, ctx: Context): string {
  if (ctx.excluded.has(doc.id)) return 'Not counted'
  const [first] = keysOf(doc, dim, ctx)
  return first && first.key !== NONE ? first.label : noneLabel(dim, ctx.catalog)
}
