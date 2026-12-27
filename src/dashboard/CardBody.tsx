import { useMemo } from 'react'
import { DocumentList } from '@/components/DocumentList'
import { useApp } from '@/context/AppContext'
import {
  axisCap, cardDocuments, comparedRanges, computeResult, currenciesOf, findView, type Context, type Panel, type Result,
} from '@/core/aggregate'
import { dateOf, numberOf } from '@/core/catalog'
import { today } from '@/core/dates'
import { completeness, findHints, hintDocs, plain } from '@/core/quality'
import type { Card, Filter } from '@/core/schema'
import type { Entry } from '@/core/totals'
import { formatChange, formatCount, formatDate, formatPercent } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'
import { cn } from '@/lib/utils'
import { autoHeight, calendarOption, chartOption, drawnAs, valueFormat } from './chartOptions'
import { EChart, type ChartHandle } from './EChart'
import { Notes } from './Notes'
import { ResultTable, type OpenCell } from './ResultTable'
import { AttentionBody, BudgetBody, DeadlinesBody, RecurringBody } from './WatchCards'

/** Cards that are drawn from a Result and so can be tables and CSV files too. */
export const hasResult = (card: Card) => ['chart', 'number', 'pivot', 'compare', 'largest'].includes(card.kind)

interface CardResult {
  docs: NormalizedDocument[]
  result: Result | null
}
// The dashboard, the frame and the body of a card all need the same numbers.
const latest = new WeakMap<Card, { basis: unknown[]; value: CardResult }>()

export function cardResult(card: Card, dashboardFilter: Filter, filtered: NormalizedDocument[], ctx: Context): CardResult {
  const basis = [dashboardFilter, filtered, ctx.catalog, ctx.settings, ctx.all, ctx.excluded, ctx.textHits]
  const known = latest.get(card)
  if (known?.basis.every((b, i) => b === basis[i])) return known.value
  const docs = cardDocuments(card, filtered, dashboardFilter, ctx)
  const value = { docs, result: hasResult(card) ? computeResult(docs, card, ctx) : null }
  latest.set(card, { basis, value })
  return value
}

export function useCardResult(card: Card, dashboardFilter: Filter): CardResult {
  const { catalog, settings, all, excluded, textHits, filtered } = useApp()
  return useMemo(
    () => cardResult(card, dashboardFilter, filtered, { catalog, settings, all, excluded, textHits }),
    [card, dashboardFilter, catalog, settings, all, excluded, textHits, filtered],
  )
}

/** Why there is nothing to see, and the way out. */
function Empty({ card, docs, onEdit }: { card: Card; docs: NormalizedDocument[]; onEdit?: () => void }) {
  const { catalog, url, clearFilters, all } = useApp()
  const field = catalog.byRef.get(card.measure?.field ?? '')
  const pageFiltered = !card.ignorePage && (url.filter.length > 0 || url.search !== '')
  if (docs.length === 0 && card.emptyText && !pageFiltered) return <p className="py-2">{card.emptyText}</p>
  const others = field?.type === 'money' ? currenciesOf(docs, field.ref) : []
  const reason =
    all.length === 0
      ? 'There are no documents in Paperless yet.'
      : docs.length === 0
        ? `No document matches ${pageFiltered ? 'the filters of this page' : 'the filter of this card'}.`
        : field && others.length > 0 && card.currency && !others.includes(card.currency)
          ? `None of the ${formatCount(docs.length)} documents here has an amount in ${card.currency}, only in ${others.join(', ')}.`
          : field
            ? `None of the ${formatCount(docs.length)} documents here has a value for ${field.label}.`
            : 'Nothing to show for these documents.'
  return (
    <div className="space-y-2 py-4 text-sm">
      <p>{reason}</p>
      <div className="flex gap-4">
        {docs.length === 0 && pageFiltered && (
          <button type="button" className="min-h-6 font-semibold text-primary hover:underline" onClick={clearFilters}>Clear filters</button>
        )}
        {onEdit && <button type="button" className="min-h-6 font-semibold text-primary hover:underline" onClick={onEdit}>Edit card</button>}
      </div>
    </div>
  )
}

function NumberBody({ card, docs, result, panel, onOpen }: { card: Card; docs: NormalizedDocument[]; result: Result; panel: Panel; onOpen: OpenCell }) {
  const { catalog, settings, all, excluded } = useApp()
  const format = valueFormat(card, result, panel)
  const compared = useMemo(() => {
    if (!card.compare) return null
    const ctx = { catalog, settings, all, excluded }
    const ranges = comparedRanges(card.compare, today())
    const within = ({ from, to }: { from: string; to: string }) => {
      const part = docs.filter((d) => {
        const day = dateOf(d, card.dateField ?? 'created')
        return day !== null && day >= from && day <= to
      })
      // Same currency in both, whichever is the most common overall.
      const fixed = result.isMoney && panel.currency && card.currency !== 'base' ? { ...card, currency: panel.currency } : card
      return computeResult(part, { ...fixed, groupBy: undefined, splitBy: undefined }, ctx)
    }
    const current = within(ranges.current)
    return { current: current.panels[0], notes: current.notes, converted: current.converted, previous: within(ranges.previous).panels[0], ranges }
  }, [card, docs, result.isMoney, panel.currency, catalog, settings, all, excluded])

  const shown = compared ? compared.current : panel
  const before = compared?.previous?.total.value ?? null
  const now = shown?.total.value ?? null
  const change = before && now !== null ? formatChange(now, before) : null
  const difference = before !== null && now !== null ? now - before : 0
  return (
    <div>
      <button type="button" className="text-left text-3xl font-semibold tracking-tight tabular-nums hover:text-primary" onClick={() => shown && onOpen(card.title ?? 'Total', shown.total, shown)}>
        {format(now) || '0'}
      </button>
      <p className="mt-1 text-sm text-muted-foreground">
        {formatCount(shown?.total.entries.length ?? 0)} {shown?.total.entries.length === 1 ? 'document' : 'documents'}
      </p>
      {compared && compared.previous && (
        <button type="button" className="mt-1 text-left text-sm hover:text-primary" onClick={() => onOpen(`${formatDate(compared.ranges.previous.from)} to ${formatDate(compared.ranges.previous.to)}`, compared.previous!.total, compared.previous!)}>
          {change === null ? '' : `${change}, ${difference > 0 ? '+' : ''}${format(difference)} against `}
          <span className="underline underline-offset-2">{format(before) || '0'}</span> by the same day last {card.compare}
        </button>
      )}
      <Notes notes={compared?.notes ?? result.notes} converted={compared ? compared.converted : result.converted} field={card.measure?.field} />
    </div>
  )
}

function QualityBody({ docs }: { docs: NormalizedDocument[] }) {
  const { catalog, settings, settled, setDrill } = useApp()
  const { rows, years } = useMemo(() => completeness(docs, catalog), [docs, catalog])
  const hints = useMemo(() => {
    const fine = new Set(settings.dismissed)
    return findHints(docs, catalog, settled).map((h) => ({ ...h, items: h.items.filter((i) => !fine.has(i.key)) })).filter((h) => h.items.length)
  }, [docs, catalog, settled, settings.dismissed])
  const gaps = useMemo(() => {
    const found = new Map<string, Entry[]>()
    for (const doc of docs) for (const ref of doc.gaps) found.set(ref, [...(found.get(ref) ?? []), { doc, value: 0 }])
    return [...found].sort((a, b) => b[1].length - a[1].length)
  }, [docs])
  const line = 'min-h-6 text-left underline underline-offset-2 hover:text-primary'
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="mb-1 text-left font-semibold">Filled in, by year of the document</caption>
          <thead>
            <tr className="border-b text-right">
              <th scope="col" className="py-1 text-left font-semibold">Field</th>
              {years.map((y) => <th key={y} scope="col" className="px-2 py-1 font-semibold">{y}</th>)}
              <th scope="col" className="pl-2 font-semibold">All</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.ref} className="border-b text-right tabular-nums">
                <th scope="row" className="py-1 text-left font-normal">{row.label}</th>
                {years.map((y) => <td key={y} className="px-2">{formatPercent(row.years.get(y) ?? 0)}</td>)}
                <td className="pl-2">
                  {row.empty.length ? (
                    <button type="button" className={line} onClick={() => setDrill({ title: `Without ${row.label}`, entries: row.empty })}>{formatPercent(row.share)}</button>
                  ) : (
                    formatPercent(row.share)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-5 text-sm">
        <div>
          <h3 className="mb-1 font-semibold">Missing metadata</h3>
          {gaps.length === 0 && <p>Nothing is missing.</p>}
          <ul className="space-y-1">
            {gaps.map(([ref, entries]) => {
              const label = catalog.byRef.get(ref)?.label ?? ref
              return (
                <li key={ref}>
                  <button type="button" className={line} onClick={() => setDrill({ title: `Missing ${label}`, entries })}>
                    {formatCount(entries.length)} without {label}
                  </button>
                </li>
              )
            })}
          </ul>
          {!settings.requiredMetadata?.length && (
            <p className="mt-2 text-muted-foreground">Add rules in the settings, such as “invoices need an amount”, to find more.</p>
          )}
        </div>
        <div>
          <h3 className="mb-1 font-semibold">Worth a look</h3>
          {hints.length === 0 && <p>Nothing stands out.</p>}
          <ul className="space-y-1">
            {hints.map((hint) => (
              <li key={hint.text}>
                <button type="button" className={line} onClick={() => setDrill({ title: hint.text, entries: plain(hintDocs(hint.items)) })}>
                  {hint.text} ({formatCount(hint.items.length)})
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

export function CardBody({ card, dashboardFilter, onEdit, onChart }: {
  card: Card
  dashboardFilter: Filter
  onEdit?: () => void
  onChart?: (handle: ChartHandle | null) => void
}) {
  const app = useApp()
  const { catalog, settings, all, excluded, setDrill, select, dark, viewState } = app
  const { docs, result } = useCardResult(card, dashboardFilter)
  const ctx = useMemo(() => ({ catalog, settings, all, excluded }), [catalog, settings, all, excluded])
  const title = card.title || 'Untitled'

  const open: OpenCell = (name, cell, panel) => {
    const counts = !card.measure?.field || ['count', 'filled'].includes(card.measure.agg)
    setDrill({
      title: [card.title, name].filter((t, i, list) => t && list.indexOf(t) === i).join(': '),
      entries: cell.entries,
      unit: counts ? undefined : { field: card.measure!.field!, currency: panel.currency, ...(result?.converted && { base: true }), ...(card.flow === 'net' && { net: true }) },
      // A running total is drawn, but a click is about that one period.
      total: card.running || ['sum', 'count', 'filled'].includes(card.measure?.agg ?? 'count') ? undefined : cell.value,
    })
  }

  const options = useMemo(() => {
    if (card.kind === 'calendar') {
      const days = new Map<string, number>()
      for (const doc of docs) {
        const day = dateOf(doc, card.dateField ?? 'added')
        if (day) days.set(day, (days.get(day) ?? 0) + 1)
      }
      return days.size ? [calendarOption(days, dark, settings.display?.weekStart ?? 1)] : []
    }
    if (!result || !['chart', 'compare'].includes(card.kind) || card.asTable) return []
    return result.panels.map((panel) => chartOption(card, result, panel, ctx, dark))
  }, [card, docs, result, ctx, dark, settings.display?.weekStart])

  if (card.kind === 'text') return <p className="whitespace-pre-wrap">{card.text}</p>
  const view = findView(settings, card.view)
  if (card.view && !view) return <Broken what="The saved view this card uses no longer exists." onEdit={onEdit} />
  if (view && viewState(view) === 'pending') return <p className="text-sm">Searching the text of documents…</p>
  if (view && viewState(view) === 'failed') return <Broken what={`This card uses the view “${view.name}”, which searches the text of documents. Paperless did not answer that search, so nothing is shown rather than a wrong number.`} />
  if (result?.missing.includes('flow')) return <Broken what="This card tells income from expenses. Say which documents are income in the settings, under Totals." />
  if (result && result.missing.length > 0) {
    const named = result.missing.map((ref) => (ref.startsWith('set:') ? `the tag set “${ref.slice(4)}”` : ref.startsWith('cf:') ? 'a custom field' : ref))
    return <Broken what={result.missing[0].startsWith('nothing') ? 'Choose what this card should measure.' : `This card uses ${[...new Set(named)].join(' and ')} that no longer exists in Paperless.`} onEdit={onEdit} />
  }
  if (card.kind === 'quality') return docs.length ? <QualityBody docs={docs} /> : <Empty card={card} docs={docs} onEdit={onEdit} />
  const nothing = <Empty card={card} docs={docs} onEdit={onEdit} />
  if (card.kind === 'recurring') return <RecurringBody card={card} docs={docs} empty={nothing} />
  if (card.kind === 'attention') return <AttentionBody card={card} docs={docs} />
  if (card.kind === 'deadlines') return <DeadlinesBody card={card} docs={docs} empty={nothing} />
  if (card.kind === 'budget') return <BudgetBody card={card} docs={docs} onEdit={onEdit} />

  if (card.kind === 'list') {
    const sortField = card.sortField ?? 'created'
    const isNumber = ['money', 'number'].includes(catalog.byRef.get(sortField)?.type ?? '')
    const key = (d: NormalizedDocument) => (isNumber ? (numberOf(d, sortField)?.value ?? null) : dateOf(d, sortField))
    const sorted = docs
      .filter((d) => key(d) !== null)
      .sort((a, b) => (key(a)! < key(b)! ? -1 : key(a)! > key(b)! ? 1 : 0) * (card.ascending ? 1 : -1))
    if (sorted.length === 0) return <Empty card={card} docs={docs} onEdit={onEdit} />
    const limit = card.limit ?? 10
    return (
      <>
        <DocumentList entries={sorted.map((doc) => ({ doc, value: 0 }))} limit={limit} date={sortField === 'added' ? 'addedDate' : 'createdDate'} />
        {sorted.length > limit && (
          <button type="button" className="mt-2 text-sm font-semibold text-primary hover:underline" onClick={() => setDrill({ title, entries: sorted.map((doc) => ({ doc, value: 0 })) })}>
            Show all {formatCount(sorted.length)}
          </button>
        )}
      </>
    )
  }

  if (card.kind === 'calendar') {
    if (options.length === 0) return <Empty card={card} docs={docs} onEdit={onEdit} />
    return (
      <EChart
        option={options[0]}
        label={title}
        height={160}
        onReady={onChart}
        onPick={({ date }) => {
          if (!date) return
          setDrill({ title: formatDate(date), entries: docs.filter((d) => dateOf(d, card.dateField ?? 'added') === date).map((doc) => ({ doc, value: 0 })) })
        }}
      />
    )
  }

  if (!result) return null
  if (card.kind === 'largest') {
    if (result.panels.every((p) => p.total.entries.length === 0)) return <><Empty card={card} docs={docs} onEdit={onEdit} /><Notes notes={result.notes} converted={result.converted} field={card.measure?.field} /></>
    return (
      <>
        {result.panels.map((panel) => {
          const largest = [...panel.total.entries].sort((a, b) => b.value - a.value).slice(0, card.limit ?? 10)
          const top = Math.max(...largest.map((e) => e.value), 0)
          const ids = largest.map((e) => e.doc.id)
          return (
            <div key={panel.currency}>
            {result.isMoney && panel.currency && <p className="mb-1 text-sm text-muted-foreground">Amounts in {panel.currency}</p>}
            <ol className="mb-3 space-y-0.5">
              {largest.map(({ doc, value }) => (
                <li key={doc.id}>
                  <button type="button" onClick={() => select(doc.id, ids)} className="relative grid w-full grid-cols-[minmax(0,1fr)_auto] gap-4 px-2 py-1 text-left text-sm hover:text-primary">
                    <span aria-hidden="true" className="absolute inset-y-0 left-0 rounded-r-sm bg-primary/15" style={{ width: `${top > 0 ? Math.max(0, (value / top) * 100) : 0}%` }} />
                    <span className="relative truncate" title={doc.title}>{doc.title}</span>
                    <span className="relative tabular-nums">{valueFormat(card, result, panel, true)(value)}</span>
                  </button>
                </li>
              ))}
            </ol>
            </div>
          )
        })}
        <Notes notes={result.notes} converted={result.converted} field={card.measure?.field} />
      </>
    )
  }

  const empty = card.kind !== 'number' && result.panels.every((p) => p.marks.length === 0)
  if (empty || result.panels.length === 0) {
    return <><Empty card={card} docs={docs} onEdit={onEdit} /><Notes notes={result.notes} converted={result.converted} field={card.measure?.field} /></>
  }
  return (
    <>
      <div className={cn(result.panels.length > 1 && card.kind === 'chart' && !card.asTable && 'grid gap-x-6 gap-y-4 sm:grid-cols-2')}>
        {result.panels.map((panel, i) => {
          const shape = card.kind === 'number' ? null : drawnAs(card, panel, ctx)
          const isTable = card.kind === 'pivot' || card.asTable
          const cap = card.capAxis && !isTable && shape !== 'pie' && shape !== null ? axisCap(panel.marks.map((m) => m.value ?? 0)) : null
          const cut = cap === null ? [] : panel.marks.filter((m) => Math.abs(m.value ?? 0) > cap)
          return (
            <div key={panel.currency} className="min-w-0">
              {result.isMoney && isTable && <p className="mb-1 text-sm text-muted-foreground">Amounts in {panel.currency ?? 'no currency'}</p>}
              {result.isMoney && !isTable && (result.panels.length > 1 || card.kind !== 'number') && (
                <p className="mb-1 text-sm">
                  <button type="button" className="min-h-6 tabular-nums underline-offset-2 hover:underline" onClick={() => open(panel.currency ?? 'Total', panel.total, panel)}>
                    {valueFormat({ ...card, share: false }, result, panel)(panel.total.value) || (panel.currency ?? 'No currency')}
                  </button>
                </p>
              )}
              {card.kind === 'number' ? (
                <NumberBody card={card} docs={docs} result={result} panel={panel} onOpen={open} />
              ) : isTable ? (
                <ResultTable card={card} result={result} panel={panel} onOpen={open} />
              ) : (
                <>
                  <EChart
                    option={options[i]}
                    label={`${title}. Use “Show as table” for the numbers.`}
                    height={autoHeight(card, panel, ctx)}
                    onReady={i === 0 ? onChart : undefined}
                    onPick={({ index, series }) => {
                      const mark = panel.marks[shape === 'bar' ? panel.marks.length - 1 - index : index]
                      if (!mark) return
                      const segment = panel.segments[series]
                      if (segment) open(`${mark.label}, ${segment.label}`, mark.parts.get(segment.key) ?? { value: 0, entries: [] }, panel)
                      else open(mark.label, mark, panel)
                    }}
                  />
                  {cut.length > 0 && (
                    <p className="text-sm">
                      Cut off at the end of the axis: {cut.map((m) => `${m.label} with ${valueFormat(card, result, panel)(m.value)}`).join(', ')}
                    </p>
                  )}
                  {card.visual === 'pie' && shape !== 'pie' && (
                    <p className="text-sm text-muted-foreground">Shown as bars, because these values are not parts of one whole.</p>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      {card.kind !== 'number' && <Notes notes={result.notes} converted={result.converted} field={card.measure?.field} />}
    </>
  )
}

function Broken({ what, onEdit }: { what: string; onEdit?: () => void }) {
  return (
    <div className="space-y-2 border-l-[3px] border-flag py-1 pl-3 text-sm" role="note">
      <p>{what}</p>
      {onEdit && <button type="button" className="min-h-6 font-semibold text-primary hover:underline" onClick={onEdit}>Edit card</button>}
    </div>
  )
}
