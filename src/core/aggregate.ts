import type { NormalizedDocument } from '@/models/document'
import { dateOf, idsOf, isEmpty, numberOf, optionLabel, textOf, type Catalog } from './catalog'
import { fittingPeriod, periodLabel, periodsBetween, periodStart, shift, today } from './dates'
import { isIncome } from './drill'
import { applyFilter, searchDocuments, type TextHits } from './filter'
import type { Card, Dimension, Filter, Measure, Period, Settings, View } from './schema'
import { addUp, rateFor, type Entry, type Rate } from './totals'
import { formatCount, formatNumber } from '@/lib/format'

export const NONE = '\0none'
export const OTHER = '\0other'
export const MAX_SEGMENTS = 8
/** More bars than this are unreadable, so a finer period gives way to a coarser one. */
export const MAX_PERIODS = 60

export interface Context {
  catalog: Catalog
  settings: Settings
  /** Every document of the archive, for anything that must not change with filters. */
  all: NormalizedDocument[]
  /** IDs left out of totals. */
  excluded: Set<number>
  /** What Paperless found in the text of documents, by search. */
  textHits?: TextHits
}

export interface Cell {
  value: number | null
  entries: Entry[]
}
export interface Mark extends Cell {
  key: string
  label: string
  /** By segment key, when split. */
  parts: Map<string, Cell>
}
/** One chart: everything in it has the same unit. */
export interface Panel {
  currency: string | null
  marks: Mark[]
  segments: { key: string; label: string }[]
  total: Cell
}
export interface Note {
  /** What it is about, so that a dashboard can say the same thing once for all cards. */
  kind: 'excluded' | 'counted' | 'without' | 'rate' | 'currency' | 'period' | 'other' | 'none' | 'complete' | 'zero' | 'multiple'
  text: string
  /** The documents it is about, to open them. */
  entries?: Entry[]
}
export interface Result {
  panels: Panel[]
  notes: Note[]
  /** Fields the card uses that no longer exist. */
  missing: string[]
  isMoney: boolean
  /** After switching to a coarser one if needed. */
  period?: Period
  converted?: Conversion
}
export interface Conversion {
  base: string
  rates: Rate[]
  /** Months without a rate of their own, although the currency has monthly ones. */
  fallback: { currency: string; months: string[] }[]
}

export const isTime = (dim: Dimension | undefined, catalog: Catalog) =>
  dim !== undefined && catalog.byRef.get(dim.field)?.type === 'date'
/** Tables and overviews need the whole row unless told otherwise. */
export const isWide = (card: Card) =>
  card.width === 'full' || (card.width === undefined && ['pivot', 'quality', 'calendar', 'recurring', 'attention', 'deadlines'].includes(card.kind))

/** In a fixed order of its own, rather than ranked by size. */
export const isOrdered = (dim: Dimension | undefined, catalog: Catalog) =>
  isTime(dim, catalog) || (dim?.breaks?.length ?? 0) > 0

/** Groups with an order someone chose: a tag set keeps the order of its tags. */
function chosenOrder(dim: Dimension, settings: Settings): string[] | undefined {
  if (dim.field === 'flow') return ['income', 'expenses']
  return dim.field.startsWith('set:') ? settings.tagSets?.find((s) => `set:${s.name}` === dim.field)?.tags : undefined
}

/** Names what is missing: "No Category" says more than "No value". */
export function noneLabel(dim: Dimension, catalog: Catalog): string {
  if (dim.field.startsWith('set:')) return `None of ${dim.field.slice(4)}`
  if (dim.field === 'missing') return 'Complete'
  return `No ${catalog.byRef.get(dim.field)?.label ?? 'value'}`
}

/** Averages and the like can't be stacked, shared out or added up over time. */
export const isAdditive = (measure: Measure) => ['count', 'sum', 'filled'].includes(measure.agg)

export function defaultMeasureCurrency(docs: NormalizedDocument[], field: string): string | null {
  const counts = new Map<string, number>()
  for (const doc of docs) {
    const currency = numberOf(doc, field)?.currency
    if (currency) counts.set(currency, (counts.get(currency) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null
}

export function currenciesOf(docs: NormalizedDocument[], field: string): string[] {
  return [...new Set(docs.map((d) => numberOf(d, field)?.currency).filter((c) => c != null))].sort()
}

function reduce(values: number[], agg: Measure['agg']): number | null {
  if (agg === 'count' || agg === 'filled') return values.length
  if (agg === 'sum') return addUp(values)
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  if (agg === 'min') return sorted[0]
  if (agg === 'max') return sorted[sorted.length - 1]
  const middle = sorted.length / 2
  const result =
    agg === 'average'
      ? addUp(values) / values.length
      : sorted.length % 2
        ? sorted[Math.floor(middle)]
        : (sorted[middle - 1] + sorted[middle]) / 2
  return addUp([result])
}

type Keyed = { key: string; label: string }
const byKey = (a: Keyed, b: Keyed) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** The group or groups a document belongs to. */
export function keysOf(doc: NormalizedDocument, dim: Dimension, ctx: Context): Keyed[] {
  const { catalog, settings } = ctx
  if (dim.field.startsWith('set:')) {
    const set = settings.tagSets?.find((s) => `set:${s.name}` === dim.field)
    return doc.tags
      .filter((t) => set?.tags.includes(String(t.id)))
      .map((t) => ({ key: String(t.id), label: t.name }))
  }
  if (dim.field === 'flow') {
    return [isIncome(doc, settings, catalog) ? { key: 'income', label: 'Income' } : { key: 'expenses', label: 'Expenses' }]
  }
  const field = catalog.byRef.get(dim.field)
  switch (field?.type) {
    case 'tags':
    case 'choice':
    case 'gaps':
      return idsOf(doc, field.ref).map((id) => ({ key: id, label: optionLabel(field, id) }))
    case 'date': {
      const day = dateOf(doc, field.ref)
      if (!day) return []
      const period = dim.period ?? 'month'
      const key = periodStart(day, period, settings.display?.weekStart)
      return [{ key, label: periodLabel(key, period) }]
    }
    case 'money':
    case 'number': {
      const amount = numberOf(doc, field.ref)
      if (!amount) return []
      const breaks = [...(dim.breaks ?? [])].sort((a, b) => a - b)
      // Without ranges, a money field groups by the one thing it can: its currency.
      if (breaks.length === 0) {
        const label = field.type === 'money' ? (amount.currency ?? 'No currency') : formatNumber(amount.value)
        return [{ key: label, label }]
      }
      const index = breaks.findIndex((b) => amount.value < b)
      return [rangeAt(breaks, index === -1 ? breaks.length : index)]
    }
    default: {
      const text = field && !isEmpty(doc, field) ? textOf(doc, field.ref) : null
      return text == null ? [] : [{ key: text, label: text }]
    }
  }
}

function rangeAt(breaks: number[], i: number): Keyed {
  const label =
    i === 0
      ? `Under ${formatNumber(breaks[0])}`
      : i === breaks.length
        ? `${formatNumber(breaks[i - 1])} and over`
        : `${formatNumber(breaks[i - 1])} to ${formatNumber(breaks[i])}`
  return { key: String(i).padStart(3, '0'), label }
}

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`

/**
 * The numbers behind a chart or pivot table. Whatever is not in the result is
 * named in `notes`, so that marks plus notes always account for every document.
 */
export function computeResult(docs: NormalizedDocument[], card: Card, ctx: Context, now = today()): Result {
  const { catalog, settings } = ctx
  const measure: Measure = card.measure ?? { agg: 'count' }
  let groupBy = card.groupBy
  let splitBy = card.splitBy
  const notes: Note[] = []

  const exists = (ref: string) =>
    ref.startsWith('set:') ? settings.tagSets?.some((s) => `set:${s.name}` === ref) : ref === 'flow' ? !!settings.income?.length : catalog.byRef.has(ref)
  const missing = [card.flow && 'flow', groupBy?.field, splitBy?.field, measure.field, card.dateField, ...filterFields(card.filter ?? [])]
    .filter((ref): ref is string => ref !== undefined)
    .filter((ref) => !exists(ref))
  const valueField = measure.agg === 'count' ? undefined : catalog.byRef.get(measure.field ?? '')
  if (measure.agg !== 'count' && !measure.field) missing.push('nothing chosen to measure')
  const isMoney = valueField?.type === 'money' && measure.agg !== 'filled'
  if (missing.length > 0) return { panels: [], notes, missing: [...new Set(missing)], isMoney }

  // This period against the one before it, up to the same day in both.
  if (card.kind === 'compare') {
    const dateField = card.dateField ?? 'created'
    splitBy = { field: dateField, period: 'year' }
    groupBy ??= { field: dateField, period: 'monthOfYear' }
    const lastYear = `${Number(now.slice(0, 4)) - 1}`
    docs = docs.filter((d) => {
      const year = dateOf(d, dateField)?.slice(0, 4)
      return year === now.slice(0, 4) || year === lastYear
    })
  }

  // ---- which documents count, and for how much
  type Amount = Entry & { currency: string | null }
  let amounts: Amount[] = []
  const left: Entry[] = []
  if (!isMoney) {
    const uncounted = docs.filter((d) => ctx.excluded.has(d.id))
    if (card.skipExcluded) {
      docs = docs.filter((d) => !ctx.excluded.has(d.id))
      left.push(...uncounted.map((doc) => ({ doc, value: 0 })))
    } else if (uncounted.length) {
      notes.push({
        kind: 'counted',
        text: `${formatCount(uncounted.length)} of these ${uncounted.length === 1 ? 'is' : 'are'} left out of totals`,
        entries: uncounted.map((doc) => ({ doc, value: 0 })),
      })
    }
  }
  if (!valueField) {
    amounts = docs.map((doc) => ({ doc, value: 1, currency: null }))
  } else {
    const without: Entry[] = []
    for (const doc of docs) {
      const amount = numberOf(doc, valueField.ref)
      if (measure.agg === 'filled') {
        if (!isEmpty(doc, valueField)) amounts.push({ doc, value: 1, currency: null })
      } else if (!amount) without.push({ doc, value: 0 })
      else if (isMoney && ctx.excluded.has(doc.id)) left.push({ doc, value: 0 })
      else amounts.push({ doc, currency: amount.currency, value: card.flow === 'net' && !isIncome(doc, settings, catalog) ? -amount.value : amount.value })
    }
    if (without.length)
      notes.push({ kind: 'without', text: `${plural(without.length, 'document')} without ${valueField.label}`, entries: without })
  }

  if (left.length) notes.unshift({ kind: 'excluded', text: `${plural(left.length, 'document')}${isMoney ? ` with ${valueField.label}` : ''} left out of totals`, entries: left })
  if (groupBy?.field === 'missing' && card.hideNone) {
    // Nothing is missing from these, so they are no part of the number.
    const complete = amounts.filter((a) => a.doc.gaps.length === 0)
    amounts = amounts.filter((a) => a.doc.gaps.length > 0)
    if (complete.length) notes.push({ kind: 'complete', text: `${formatCount(complete.length)} ${complete.length === 1 ? 'is' : 'are'} complete`, entries: complete })
  }

  // ---- one unit per panel
  let converted: Result['converted']
  let perCurrency: [string | null, Amount[]][] = [[null, amounts]]
  if (isMoney) {
    const groups = new Map<string | null, Amount[]>()
    for (const a of amounts) groups.set(a.currency, [...(groups.get(a.currency) ?? []), a])
    const ranked = [...groups].sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
    if (card.currency === 'each') {
      perCurrency = ranked
    } else if (card.currency === 'base' && settings.baseCurrency) {
      const base = settings.baseCurrency
      const used = new Map<string, Rate>()
      const monthly = new Set(settings.rates?.filter((r) => r.period?.length === 7).map((r) => r.currency))
      const fallback = new Map<string, Set<string>>()
      const done: Amount[] = []
      const failed: Entry[] = []
      for (const a of amounts) {
        const rate = a.currency && rateFor(settings, a.currency, a.doc.createdDate)
        if (!rate) {
          failed.push(a)
          continue
        }
        if (a.currency !== base) {
          used.set(`${rate.currency} ${rate.period ?? ''}`, rate)
          if (monthly.has(rate.currency) && rate.period?.length !== 7) {
            fallback.set(rate.currency, (fallback.get(rate.currency) ?? new Set()).add(a.doc.createdDate?.slice(0, 7) ?? 'no date'))
          }
        }
        // Rounded per document, so the parts add up to the whole.
        done.push({ doc: a.doc, currency: base, value: Math.round(a.value * rate.rate * 100) / 100 })
      }
      if (failed.length)
        notes.push({ kind: 'rate', text: `${plural(failed.length, 'document')} without an exchange rate not included`, entries: failed })
      converted = {
        base,
        rates: [...used].sort(([a], [b]) => a.localeCompare(b)).map(([, rate]) => rate),
        fallback: [...fallback].map(([currency, months]) => ({ currency, months: [...months].sort() })),
      }
      perCurrency = [[base, done]]
    } else {
      const wanted = card.currency && card.currency !== 'base' ? card.currency : (ranked[0]?.[0] ?? null)
      perCurrency = [[wanted, groups.get(wanted) ?? []]]
      const others = ranked.filter(([currency]) => currency !== wanted).flatMap(([, list]) => list)
      if (others.length)
        notes.push({
          kind: 'currency',
          text: `${plural(others.length, 'document')} in other currencies not included`,
          entries: others,
        })
    }
  }

  // ---- a period coarse enough to read
  const limitPeriod = (dim: Dimension | undefined, max: number): Dimension | undefined => {
    if (!dim || !isTime(dim, catalog)) return dim
    const wanted = dim.period ?? 'month'
    const days = amounts.map((a) => dateOf(a.doc, dim.field)).filter((d) => d !== null)
    const period = fittingPeriod(days, wanted, max)
    if (period !== wanted) notes.push({ kind: 'period', text: `Shown by ${period}, because there are too many ${wanted}s to show each` })
    return { ...dim, period }
  }
  const isLine = card.visual === 'line' || card.visual === 'area'
  groupBy = limitPeriod(groupBy, card.kind === 'pivot' ? 400 : isLine ? 400 : MAX_PERIODS)
  splitBy = limitPeriod(splitBy, card.kind === 'pivot' ? 60 : 24)

  // ---- group
  let multiple = false
  const group = (entries: Amount[], dim: Dimension) => {
    const groups = new Map<string, Keyed & { entries: Amount[] }>()
    for (const entry of entries) {
      const keys = keysOf(entry.doc, dim, ctx)
      if (keys.length > 1) multiple = true
      for (const { key, label } of keys.length ? keys : [{ key: NONE, label: noneLabel(dim, catalog) }]) {
        const found = groups.get(key)
        if (found) found.entries.push(entry)
        else groups.set(key, { key, label, entries: [entry] })
      }
    }
    return groups
  }
  const cell = (entries: Entry[]): Cell => ({
    entries,
    value: reduce(entries.map((e) => e.value), measure.agg),
  })
  const bySize = (a: { entries: Entry[] }, b: { entries: Entry[] }) =>
    Math.abs(cell(b.entries).value ?? 0) - Math.abs(cell(a.entries).value ?? 0)

  const hidden = { none: [] as Entry[], other: [] as Entry[], zero: [] as Entry[] }

  /** Sorts, fills gaps in time and folds the tail into "Other". */
  const arrange = (groups: Map<string, Keyed & { entries: Amount[] }>, dim: Dimension, limit: number, isSplit: boolean) => {
    const none = groups.get(NONE)
    const chosen = card.sort ? undefined : chosenOrder(dim, settings)
    const inOrder = (a: Keyed, b: Keyed) => chosen!.indexOf(a.key) - chosen!.indexOf(b.key)
    groups.delete(NONE)
    let list = [...groups.values()]
    let other: Amount[] = []
    if (isTime(dim, catalog)) {
      list.sort(byKey)
      const period = dim.period ?? 'month'
      if (list.length && !isSplit) {
        list = periodsBetween(list[0].key, list[list.length - 1].key, period).map(
          (key) => groups.get(key) ?? { key, label: periodLabel(key, period), entries: [] },
        )
      }
    } else if (dim.breaks?.length) {
      const breaks = [...dim.breaks].sort((a, b) => a - b)
      list = Array.from({ length: breaks.length + 1 }, (_, i) => rangeAt(breaks, i)).map(
        (range) => groups.get(range.key) ?? { ...range, entries: [] },
      )
    } else {
      const zero = list.filter((g) => !cell(g.entries).value)
      list = list.filter((g) => cell(g.entries).value).sort((a, b) => bySize(a, b) || a.label.localeCompare(b.label))
      if (!isSplit) hidden.zero.push(...zero.flatMap((g) => g.entries))
    }
    if (list.length > limit && !(isOrdered(dim, catalog) && !isSplit)) {
      // Of periods, keep the latest; of everything else, the largest.
      const tail = isTime(dim, catalog) ? list.slice(0, -limit) : list.slice(limit)
      list = isTime(dim, catalog) ? list.slice(-limit) : list.slice(0, limit)
      other = [...new Map(tail.flatMap((g) => g.entries).map((e) => [e.doc.id, e])).values()]
      // A document with a tag above the cut is already shown there.
      if (isAdditive(measure)) other = tail.flatMap((g) => g.entries)
    }
    if (chosen) list.sort(inOrder)
    else if (card.kind !== 'compare' && !isSplit && !isOrdered(dim, catalog)) {
      list.sort((a, b) =>
        card.sort === 'label'
          ? a.label.localeCompare(b.label, undefined, { numeric: true })
          : (cell(b.entries).value ?? 0) - (cell(a.entries).value ?? 0),
      )
    }
    const extra = (key: string, label: string, entries: Amount[], hide: boolean | undefined, bin: Entry[]) => {
      if (entries.length === 0) return
      if (hide && !isSplit) bin.push(...entries)
      else if (cell(entries).value || isSplit) list.push({ key, label, entries })
      else hidden.zero.push(...entries)
    }
    extra(OTHER, isTime(dim, catalog) ? 'Earlier' : 'Other', other, card.hideOther, hidden.other)
    extra(NONE, noneLabel(dim, catalog), none?.entries ?? [], card.hideNone, hidden.none)
    return list
  }

  const panels = perCurrency.map(([currency, entries]): Panel => {
    if (!groupBy) return { currency, marks: [], segments: [], total: cell(entries) }
    const marks = arrange(group(entries, groupBy), groupBy, card.kind === 'pivot' ? Infinity : card.visual === 'pie' ? Math.min(card.limit ?? MAX_SEGMENTS, MAX_SEGMENTS) : (card.limit ?? 10), false)

    let segments: Keyed[] = []
    const segmentOf = new Map<string, string>()
    if (splitBy) {
      const all = group(entries, splitBy)
      const keys = [...all.keys()]
      const shown = arrange(all, splitBy, card.kind === 'pivot' ? Infinity : MAX_SEGMENTS, true)
      segments = shown.map(({ key, label }) => ({ key, label }))
      if (card.kind === 'compare') {
        // Both years, even when one of them is still empty.
        segments = [Number(now.slice(0, 4)) - 1, Number(now.slice(0, 4))].map((y) => ({ key: `${y}-01-01`, label: String(y) }))
      }
      for (const key of keys) segmentOf.set(key, segments.some((s) => s.key === key) ? key : OTHER)
    }

    return {
      currency,
      segments,
      total: cell(entries),
      marks: marks.map((mark) => {
        const parts = new Map<string, Cell>()
        if (splitBy) {
          const bins = new Map<string, Entry[]>()
          for (const [key, part] of group(mark.entries, splitBy)) {
            const segment = segmentOf.get(key) ?? key
            bins.set(segment, [...(bins.get(segment) ?? []), ...part.entries])
          }
          for (const [key, list] of bins) parts.set(key, cell(list))
        }
        return { key: mark.key, label: mark.label, ...cell(mark.entries), parts }
      }),
    }
  })

  if (card.running && isAdditive(measure) && isTime(groupBy, catalog)) {
    for (const panel of panels) {
      const running = new Map<string, number>()
      let sum = 0
      for (const mark of panel.marks) {
        if (mark.key === NONE) continue
        mark.value = sum = addUp([sum, mark.value ?? 0])
        for (const { key } of panel.segments) {
          const next = addUp([running.get(key) ?? 0, mark.parts.get(key)?.value ?? 0])
          running.set(key, next)
          mark.parts.set(key, { entries: mark.parts.get(key)?.entries ?? [], value: next })
        }
      }
    }
  }

  const count = (list: Entry[]) => plural(new Set(list.map((e) => e.doc.id)).size, 'document')
  if (hidden.other.length) notes.push({ kind: 'other', text: `${count(hidden.other)} in smaller groups not shown`, entries: hidden.other })
  if (hidden.none.length) notes.push({ kind: 'none', text: `${count(hidden.none)} without a group not shown`, entries: hidden.none })
  if (hidden.zero.length) notes.push({ kind: 'zero', text: `${count(hidden.zero)} in groups that add up to zero not shown`, entries: hidden.zero })
  if (multiple && isAdditive(measure))
    notes.push({ kind: 'multiple', text: 'Documents in several groups count in each, so the parts add up to more than the total' })

  return { panels, notes, missing, isMoney, converted, period: groupBy?.period }
}

export function filterFields(filter: Filter): string[] {
  return filter.flatMap((clause) => ('any' in clause ? clause.any.map((c) => c.field) : [clause.field]))
}

/** Setups may name a view instead of giving its ID. */
export const findView = (settings: Settings, ref: string | undefined): View | undefined =>
  ref === undefined ? undefined : (settings.views?.find((v) => v.id === ref) ?? settings.views?.find((v) => v.name === ref))

/** The same documents for a view wherever it is used: page, card or report. */
export const viewDocuments = (docs: NormalizedDocument[], view: Pick<View, 'filter' | 'search' | 'inText'>, ctx: Context) =>
  searchDocuments(applyFilter(docs, view.filter, ctx.catalog), view.search ?? '', ctx.all, view.inText ? ctx.textHits : undefined)

/** The documents a card is about, given what the page currently shows. */
export function cardDocuments(card: Card, page: NormalizedDocument[], dashboard: Filter, ctx: Context): NormalizedDocument[] {
  let docs = card.ignorePage ? ctx.all : applyFilter(page, dashboard, ctx.catalog)
  const view = findView(ctx.settings, card.view)
  if (view) docs = viewDocuments(docs, view, ctx)
  if ((card.flow === 'income' || card.flow === 'expenses') && ctx.settings.income?.length) {
    docs = docs.filter((d) => isIncome(d, ctx.settings, ctx.catalog) === (card.flow === 'income'))
  }
  return applyFilter(docs, card.filter ?? [], ctx.catalog)
}

/** The running period up to today, and the same stretch of the one before. */
export function comparedRanges(compare: 'month' | 'quarter' | 'year', now = today()) {
  const months = { month: 1, quarter: 3, year: 12 }[compare]
  const from = periodStart(now, compare)
  return {
    current: { from, to: now },
    previous: { from: shift(from, { months: -months }), to: shift(now, { months: -months }) },
  }
}

/** Colors belong to a category for good: the biggest eight of the whole archive own one. */
export function colorSlots(dim: Dimension, segments: { key: string }[], ctx: Context): Map<string, number> {
  const slots = new Map<string, number>()
  const real = segments.filter((s) => s.key !== OTHER && s.key !== NONE)
  if (isOrdered(dim, ctx.catalog)) {
    real.forEach((s, i) => slots.set(s.key, i % MAX_SEGMENTS))
    // Years keep theirs too, whichever of them are on screen.
    if (dim.period === 'year') real.forEach((s) => slots.set(s.key, Number(s.key.slice(0, 4)) % MAX_SEGMENTS))
    return slots
  }
  const counts = new Map<string, number>()
  for (const doc of ctx.all) for (const { key } of keysOf(doc, dim, ctx)) counts.set(key, (counts.get(key) ?? 0) + 1)
  const owners = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_SEGMENTS)
  owners.forEach(([key], i) => slots.set(key, i))
  // Smaller categories borrow colors whose owners are not in this chart.
  const free = owners.map((_, i) => i).filter((i) => !real.some((s) => slots.get(s.key) === i))
  for (let i = owners.length; i < MAX_SEGMENTS; i++) free.push(i)
  for (const s of [...real].sort(byKeyOnly)) if (!slots.has(s.key)) slots.set(s.key, free.shift() ?? 0)
  return slots
}
const byKeyOnly = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key)

/**
 * Where to cut an axis so that a few giants don't flatten everything else:
 * a quarter above the largest ordinary value, or null if nothing stands out.
 */
export function axisCap(values: number[]): number | null {
  const sorted = values.map(Math.abs).filter((v) => v > 0).sort((a, b) => b - a)
  for (let i = Math.min(2, sorted.length - 2); i >= 0; i--) if (sorted[i] > sorted[i + 1] * 2) return sorted[i + 1] * 1.25
  return null
}
