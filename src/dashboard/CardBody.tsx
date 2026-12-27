import { useMemo } from 'react'
import { DocumentList } from '@/components/DocumentList'
import { useApp } from '@/context/AppContext'
import {
  NONE, cardDocuments, comparedRanges, computeResult, currenciesOf, type Note, type Panel, type Result,
} from '@/core/aggregate'
import { dateOf, numberOf } from '@/core/catalog'
import { today } from '@/core/dates'
import { completeness, findHints, findRecurring } from '@/core/quality'
import type { Card, Filter } from '@/core/schema'
import type { Entry } from '@/core/totals'
import { formatCount, formatDate, formatMoney, formatPercent } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'
import { cn } from '@/lib/utils'
import { autoHeight, calendarOption, chartOption, drawnAs, valueFormat } from './chartOptions'
import { EChart, type ChartHandle } from './EChart'
import { ResultTable, type OpenCell } from './ResultTable'

/** Cards that are drawn from a Result and so can be tables and CSV files too. */
export const hasResult = (card: Card) => ['chart', 'number', 'pivot', 'compare', 'largest'].includes(card.kind)

export function useCardResult(card: Card, dashboardFilter: Filter): { docs: NormalizedDocument[]; result: Result | null } {
  const { catalog, settings, all, excluded, filtered } = useApp()
  return useMemo(() => {
    const ctx = { catalog, settings, all, excluded }
    const docs = cardDocuments(card, filtered, dashboardFilter, ctx)
    return { docs, result: hasResult(card) ? computeResult(docs, card, ctx) : null }
  }, [card, dashboardFilter, catalog, settings, all, excluded, filtered])
}

function Notes({ notes, result }: { notes: Note[]; result?: Result }) {
  const { setDrill } = useApp()
  const converted = result?.converted
  if (notes.length === 0 && !converted) return null
  return (
    <ul className="mt-3 space-y-0.5 text-sm text-muted-foreground">
      {converted && (
        <li>
          Converted to {converted.base}
          {converted.rates.length > 0 &&
            ` at ${converted.rates.map((r) => `${r.currency} ${r.rate}${r.period ? ` (${r.period})` : ''}`).join(', ')}`}
        </li>
      )}
      {notes.map((note) => (
        <li key={note.text}>
          {note.entries ? (
            <button type="button" className="text-left underline underline-offset-2 hover:text-foreground" onClick={() => setDrill({ title: note.text, entries: note.entries! })}>
              {note.text}
            </button>
          ) : (
            note.text
          )}
        </li>
      ))}
    </ul>
  )
}

/** Why there is nothing to see, and the way out. */
function Empty({ card, docs, onEdit }: { card: Card; docs: NormalizedDocument[]; onEdit?: () => void }) {
  const { catalog, url, clearFilters, all } = useApp()
  const field = catalog.byRef.get(card.measure?.field ?? '')
  const pageFiltered = !card.ignorePage && (url.filter.length > 0 || url.search !== '')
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
          <button type="button" className="font-semibold text-primary hover:underline" onClick={clearFilters}>Clear filters</button>
        )}
        {onEdit && <button type="button" className="font-semibold text-primary hover:underline" onClick={onEdit}>Edit card</button>}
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
    return { current: current.panels[0], notes: current.notes, previous: within(ranges.previous).panels[0], ranges }
  }, [card, docs, result.isMoney, panel.currency, catalog, settings, all, excluded])

  const shown = compared ? compared.current : panel
  const before = compared?.previous?.total.value ?? null
  const now = shown?.total.value ?? null
  const change = before && now !== null ? (now - before) / Math.abs(before) : null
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
          {change === null ? '' : `${change > 0 ? '+' : ''}${formatPercent(change)} against `}
          <span className="underline underline-offset-2">{format(before) || '0'}</span> by the same day last {card.compare}
        </button>
      )}
      <Notes notes={compared?.notes ?? result.notes} result={result} />
    </div>
  )
}

function QualityBody({ docs }: { docs: NormalizedDocument[] }) {
  const { catalog, settings, setDrill } = useApp()
  const { rows, years } = useMemo(() => completeness(docs, catalog), [docs, catalog])
  const hints = useMemo(() => findHints(docs, catalog), [docs, catalog])
  const gaps = useMemo(() => {
    const found = new Map<string, Entry[]>()
    for (const doc of docs) for (const ref of doc.gaps) found.set(ref, [...(found.get(ref) ?? []), { doc, value: 0 }])
    return [...found].sort((a, b) => b[1].length - a[1].length)
  }, [docs])
  const line = 'text-left underline underline-offset-2 hover:text-primary'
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
                <button type="button" className={line} onClick={() => setDrill({ title: hint.text, entries: hint.entries })}>
                  {hint.text} ({formatCount(hint.entries.length)})
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

function RecurringBody({ card, docs, onEdit }: { card: Card; docs: NormalizedDocument[]; onEdit?: () => void }) {
  const { excluded, setDrill } = useApp()
  const field = card.measure?.field ?? ''
  const found = useMemo(() => findRecurring(docs, field, excluded), [docs, field, excluded])
  if (docs.length === 0) return <Empty card={card} docs={docs} onEdit={onEdit} />
  if (found.length === 0) return <p className="text-sm">No payment repeats at a steady interval. At least three to the same correspondent are needed.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            {['Correspondent', 'Every', 'Last amount', 'Per year', 'Last paid', 'Next expected'].map((h) => (
              <th key={h} scope="col" className="py-1.5 pr-3 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {found.map((r) => (
            <tr key={r.key} className="border-b tabular-nums">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                <button type="button" className="text-left underline underline-offset-2 hover:text-primary" onClick={() => setDrill({ title: r.correspondent, entries: r.entries, format: (v) => formatMoney(v, r.currency) })}>
                  {r.correspondent}
                </button>
              </th>
              <td className="pr-3">{{ weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year' }[r.interval]}</td>
              <td className="pr-3">
                {formatMoney(r.amount, r.currency)}
                {r.change > 0 && <span className="block text-muted-foreground">up by {formatMoney(r.change, r.currency)}</span>}
              </td>
              <td className="pr-3">{r.stopped ? '' : formatMoney(r.yearly, r.currency)}</td>
              <td className="pr-3">{formatDate(r.last)}</td>
              <td className="pr-3">{r.stopped ? 'Seems to have stopped' : formatDate(r.next)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
  const { catalog, settings, all, excluded, setDrill, select, dark } = app
  const { docs, result } = useCardResult(card, dashboardFilter)
  const ctx = useMemo(() => ({ catalog, settings, all, excluded }), [catalog, settings, all, excluded])
  const title = card.title || 'Untitled'

  const open: OpenCell = (name, cell, panel) => {
    // A running total is drawn, but a click is about that one period.
    const format = result && !card.running ? valueFormat({ ...card, share: false }, result, panel) : undefined
    const counts = !card.measure || ['count', 'filled'].includes(card.measure.agg)
    setDrill({
      title: [card.title, name].filter((t, i, list) => t && list.indexOf(t) === i).join(': '),
      entries: cell.entries,
      format: counts ? undefined : (format ?? ((v) => formatMoney(v, panel.currency))),
      total: card.running ? undefined : cell.value,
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
  if (card.view && !settings.views?.some((v) => v.id === card.view)) {
    return <Broken what="The saved view this card uses no longer exists." onEdit={onEdit} />
  }
  if (result && result.missing.length > 0) {
    const named = result.missing.map((ref) => (ref.startsWith('set:') ? `the tag set “${ref.slice(4)}”` : ref.startsWith('cf:') ? 'a custom field' : ref))
    return <Broken what={result.missing[0].startsWith('nothing') ? 'Choose what this card should measure.' : `This card uses ${[...new Set(named)].join(' and ')} that no longer exists in Paperless.`} onEdit={onEdit} />
  }
  if (card.kind === 'quality') return docs.length ? <QualityBody docs={docs} /> : <Empty card={card} docs={docs} onEdit={onEdit} />
  if (card.kind === 'recurring') return <RecurringBody card={card} docs={docs} onEdit={onEdit} />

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
    if (result.panels.every((p) => p.total.entries.length === 0)) return <><Empty card={card} docs={docs} onEdit={onEdit} /><Notes notes={result.notes} result={result} /></>
    return (
      <>
        {result.panels.map((panel) => {
          const largest = [...panel.total.entries].sort((a, b) => b.value - a.value).slice(0, card.limit ?? 10)
          const top = Math.max(...largest.map((e) => e.value), 0)
          const ids = largest.map((e) => e.doc.id)
          return (
            <ol key={panel.currency} className="mb-3 space-y-0.5">
              {largest.map(({ doc, value }) => (
                <li key={doc.id}>
                  <button type="button" onClick={() => select(doc.id, ids)} className="relative grid w-full grid-cols-[minmax(0,1fr)_auto] gap-4 px-2 py-1 text-left text-sm hover:text-primary">
                    <span aria-hidden="true" className="absolute inset-y-0 left-0 rounded-r-sm bg-primary/15" style={{ width: `${top > 0 ? Math.max(0, (value / top) * 100) : 0}%` }} />
                    <span className="relative truncate" title={doc.title}>{doc.title}</span>
                    <span className="relative tabular-nums">{valueFormat(card, result, panel)(value)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )
        })}
        <Notes notes={result.notes} result={result} />
      </>
    )
  }

  const empty = card.kind !== 'number' && result.panels.every((p) => p.marks.length === 0)
  if (empty || result.panels.length === 0) {
    return <><Empty card={card} docs={docs} onEdit={onEdit} /><Notes notes={result.notes} result={result} /></>
  }
  return (
    <>
      <div className={cn(result.panels.length > 1 && card.kind === 'chart' && !card.asTable && 'grid gap-x-6 gap-y-4 sm:grid-cols-2')}>
        {result.panels.map((panel, i) => {
          const shape = card.kind === 'number' ? null : drawnAs(card, panel, ctx)
          return (
            <div key={panel.currency} className="min-w-0">
              {result.isMoney && (result.panels.length > 1 || card.kind !== 'number') && (
                <p className="mb-1 text-sm">
                  <button type="button" className="tabular-nums underline-offset-2 hover:underline" onClick={() => open(panel.currency ?? 'Total', panel.total, panel)}>
                    {valueFormat({ ...card, share: false }, result, panel)(panel.total.value) || (panel.currency ?? 'No currency')}
                  </button>
                </p>
              )}
              {card.kind === 'number' ? (
                <NumberBody card={card} docs={docs} result={result} panel={panel} onOpen={open} />
              ) : card.kind === 'pivot' || card.asTable ? (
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
                      else open(mark.key === NONE ? 'No value' : mark.label, mark, panel)
                    }}
                  />
                  {card.visual === 'pie' && shape !== 'pie' && (
                    <p className="text-sm text-muted-foreground">Shown as bars, because these values are not parts of one whole.</p>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      {card.kind !== 'number' && <Notes notes={result.notes} result={result} />}
    </>
  )
}

function Broken({ what, onEdit }: { what: string; onEdit?: () => void }) {
  return (
    <div className="space-y-2 border-l-[3px] border-flag py-1 pl-3 text-sm" role="note">
      <p>{what}</p>
      {onEdit && <button type="button" className="font-semibold text-primary hover:underline" onClick={onEdit}>Edit card</button>}
    </div>
  )
}
