import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChartColumn } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { computeResult } from '@/core/aggregate'
import { computeStretches } from '@/core/edge'
import type { Clause, Condition } from '@/core/schema'
import { moneyTotals } from '@/core/totals'
import { formatCount, formatDate, formatMoney, formatMonth } from '@/lib/format'
import { cn } from '@/lib/utils'

const HEIGHT = 72
const TOTALS = 4

interface Range {
  from: string
  to: string
}

const isRange = (c: Clause): c is Condition & Range =>
  !('any' in c) && c.field === 'created' && c.op === 'between' && !!c.from && !!c.to
const isMissing = (c: Clause) => !('any' in c) && c.field === 'missing' && c.op === 'set'

function rangeName({ from, to }: Range) {
  const year = from.slice(0, 4)
  if (from === `${year}-01-01` && to === `${year}-12-31`) return year
  // Whole months are named, anything else is given to the day.
  const nextDay = new Date(`${to}T12:00`)
  nextDay.setDate(nextDay.getDate() + 1)
  if (!from.endsWith('-01') || nextDay.getDate() !== 1) return `${formatDate(from)} to ${formatDate(to)}`
  return from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from) : `${formatMonth(from)} to ${formatMonth(to)}`
}

/** How many documents, and what they add up to. */
function Totals({ slim }: { slim: boolean }) {
  const { all, onPage, leftOut, excluded, catalog, settings, url, dashboard, setUrl, setFilter, setDrill } = useApp()
  const [showAll, setShowAll] = useState(false)
  const totals = useMemo(() => moneyTotals(onPage, catalog, excluded), [onPage, catalog, excluded])
  const base = settings.baseCurrency
  const converted = useMemo(() => {
    if (!base) return []
    return catalog.fields.filter((f) => f.type === 'money').flatMap((field) => {
      const own = totals.filter((t) => t.field === field.ref)
      if (own.length === 0 || (own.length === 1 && own[0].currency === base)) return []
      const result = computeResult(onPage, { id: '', kind: 'number', measure: { agg: 'sum', field: field.ref }, currency: 'base' }, { catalog, settings, all, excluded })
      return [{ field, cell: result.panels[0].total, note: result.notes.find((n) => n.kind === 'rate') }]
    })
  }, [base, totals, onPage, catalog, settings, all, excluded])
  const missing = useMemo(() => onPage.reduce((n, d) => n + Number(d.gaps.length > 0), 0), [onPage])
  const onlyMissing = url.filter.some(isMissing)
  const isFiltered = onPage.length !== all.length || url.filter.length > 0 || url.search !== ''

  // One converted total says it all; the parts are a click away.
  const separate = totals.filter((t) => !converted.some((c) => c.field.ref === t.field))
  const listed = showAll ? totals : separate
  const hiddenWide = totals.length - (converted.length ? separate.length : Math.min(TOTALS, totals.length))
  const hiddenSmall = converted.length ? totals.length : totals.length - 1
  const size = slim ? 'text-sm' : 'text-base'
  const extra = slim && !showAll && 'max-sm:hidden'
  return (
    <>
      <p className={cn('font-semibold tracking-tight tabular-nums', slim ? 'text-base' : 'text-3xl')} aria-live="polite">
        {formatCount(onPage.length)}{' '}
        {isFiltered ? `of ${formatCount(all.length)} documents` : onPage.length === 1 ? 'document' : 'documents'}
        {url.tab === 'dashboard' && dashboard?.filter && <span className="sr-only"> on this dashboard</span>}
      </p>
      {converted.map(({ field, cell, note }) => (
        <span key={field.ref} className={size}>
          <button type="button" className="min-h-6 hover:text-primary" onClick={() => setDrill({ title: `${field.label}, converted to ${base}`, entries: cell.entries, unit: { field: field.ref, currency: base!, base: true } })}>
            <span className="text-muted-foreground">{field.label}</span>{' '}
            <span className="font-semibold tabular-nums">{formatMoney(cell.value ?? 0, base!)}</span>
            <span className="text-muted-foreground max-sm:sr-only"> converted</span>
          </button>
          {note && (
            <button type="button" className="ml-2 min-h-6 underline underline-offset-4 hover:text-primary" onClick={() => setDrill({ title: note.text, entries: note.entries! })}>{note.text}</button>
          )}
        </span>
      ))}
      {listed.map(({ field, label, currency, entries, total }, i) => (
        <button
          key={`${field} ${currency}`}
          type="button"
          onClick={() => setDrill({ title: `${label}${currency ? `, ${currency}` : ''}`, entries, unit: { field, currency } })}
          className={cn('min-h-6 hover:text-primary', size, !showAll && i >= TOTALS && 'hidden', !showAll && i >= 1 && 'max-sm:hidden')}
        >
          <span className="text-muted-foreground">{label}</span>{' '}
          <span className="font-semibold tabular-nums">{formatMoney(total, currency)}</span>
        </button>
      ))}
      {(hiddenSmall > 0 || hiddenWide > 0) && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className={cn('min-h-6 text-sm font-semibold text-primary hover:underline', hiddenWide <= 0 && 'sm:hidden', slim && converted.length > 0 && 'max-sm:hidden')}
        >
          {showAll ? 'Fewer totals' : converted.length ? 'By currency' : (
            <>
              <span className="sm:hidden">{formatCount(hiddenSmall)} more</span>
              <span className="max-sm:hidden">{formatCount(hiddenWide)} more</span>
            </>
          )}
        </button>
      )}
      {leftOut.length > 0 && (
        <button
          type="button"
          aria-pressed={url.includeExcluded}
          onClick={() => setUrl({ includeExcluded: !url.includeExcluded })}
          title={url.includeExcluded ? 'Leave them out again' : 'Count them too'}
          className={cn('min-h-6 underline underline-offset-4 hover:text-primary', size, extra)}
        >
          {url.includeExcluded
            ? `Counting ${formatCount(leftOut.length)} normally left out`
            : `${formatCount(leftOut.length)} left out of totals`}
        </button>
      )}
      {(missing > 0 || onlyMissing) && (
        <button
          type="button"
          aria-pressed={onlyMissing}
          onClick={() => setFilter(onlyMissing ? url.filter.filter((c) => !isMissing(c)) : [...url.filter, { field: 'missing', op: 'set' }])}
          className={cn('min-h-6 underline decoration-flag decoration-2 underline-offset-4 hover:decoration-4', size, extra)}
        >
          {formatCount(missing)} missing metadata
        </button>
      )}
    </>
  )
}

/**
 * The whole archive seen from the side: one stack of paper per month. Above a
 * dashboard only the first line, since its cards are what one came for.
 */
export function ArchiveEdge() {
  const { all, onPage, url, settings, updateSettings, setFilter } = useApp()
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)

  const slim = url.tab === 'dashboard'
  const open = !slim || (settings.display?.timeline ?? false)
  const stretches = useMemo(() => computeStretches(all), [all])
  const buckets = useMemo(() => stretches.flatMap((s) => ('buckets' in s ? s.buckets : [])), [stretches])
  const matches = useMemo(() => {
    const ids = new Set(onPage.map((d) => d.id))
    return new Map(buckets.map((b) => [b, b.docs.reduce((n, d) => n + Number(ids.has(d.id)), 0)]))
  }, [buckets, onPage])
  const range = url.filter.find(isRange) ?? null

  const tallest = Math.max(1, ...buckets.map((b) => b.docs.length))
  // Whole sheets only, and at least one wherever there is anything at all.
  const sheets = (count: number) => (count === 0 ? 0 : Math.max(1, Math.round((count / tallest) * (HEIGHT / 4))) * 4)

  /** The bucket at the pointer; over a gap or beyond the ends, the nearest one. */
  function indexAt(e: PointerEvent<HTMLDivElement>) {
    const bars = [...(strip.current?.querySelectorAll('[data-bucket]') ?? [])]
    const index = bars.findIndex((bar) => e.clientX < bar.getBoundingClientRect().right)
    return index < 0 ? buckets.length - 1 : index
  }
  function toggleRange({ from, to }: Range) {
    const rest = url.filter.filter((c) => !isRange(c))
    setFilter(range?.from === from && range.to === to ? rest : [...rest, { field: 'created', op: 'between', from, to }])
  }
  function finishDrag() {
    if (!drag) return
    toggleRange({ from: buckets[Math.min(drag.start, drag.end)].from, to: buckets[Math.max(drag.start, drag.end)].to })
    setDrag(null)
  }

  const low = drag ? Math.min(drag.start, drag.end) : -1
  const high = drag ? Math.max(drag.start, drag.end) : -1
  const pointed = drag
    ? rangeName({ from: buckets[low].from, to: buckets[high].to })
    : hovered != null && buckets[hovered]
      ? `${rangeName(buckets[hovered])}: ${formatCount(buckets[hovered].docs.length)} ${buckets[hovered].docs.length === 1 ? 'document' : 'documents'}`
      : range
        ? rangeName(range)
        : ''
  const yearCount = stretches.filter((s) => 'buckets' in s).length

  return (
    <section aria-label="Archive overview" className={cn('px-4 sm:px-6', slim ? 'pt-1' : 'pt-3 pb-4')}>
      <div className={cn('flex flex-wrap items-baseline gap-x-6 gap-y-1', open && 'mb-3', slim && 'max-sm:gap-x-3')}>
        <Totals slim={slim} />
        {open && <span className="ml-auto text-sm text-muted-foreground tabular-nums max-sm:sr-only">{pointed}</span>}
        {slim && buckets.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            title={open ? 'Hide the timeline' : 'Show the timeline'}
            onClick={() => updateSettings({ display: { ...settings.display, timeline: !open } })}
            className={cn('flex min-h-6 min-w-6 items-center gap-1 self-center text-sm font-semibold text-primary hover:underline max-sm:ml-auto', !open && 'sm:ml-auto')}
          >
            <ChartColumn aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">{open ? 'Hide timeline' : 'Timeline'}</span>
          </button>
        )}
      </div>

      {open && buckets.length > 0 && (
        <>
          {/* Pointer shortcut only. The year buttons below and the date filter do
              the same from the keyboard. */}
          <div
            ref={strip}
            aria-hidden="true"
            data-testid="edge"
            className="flex cursor-crosshair touch-pan-y items-end border-b border-edge select-none"
            style={{ height: HEIGHT }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              const index = indexAt(e)
              setDrag({ start: index, end: index })
            }}
            onPointerMove={(e) => {
              const index = indexAt(e)
              setHovered(index)
              if (drag && drag.end !== index) setDrag({ ...drag, end: index })
            }}
            onPointerUp={finishDrag}
            onPointerCancel={() => setDrag(null)}
            onPointerLeave={() => setHovered(null)}
          >
            {stretches.map((stretch) =>
              'buckets' in stretch ? (
                stretch.buckets.map((bucket) => {
                  const i = buckets.indexOf(bucket)
                  return (
                    <div
                      key={bucket.from}
                      data-bucket=""
                      className={cn('relative h-full min-w-0 flex-1 px-px', (drag ? i >= low && i <= high : i === hovered) && 'bg-primary/15')}
                    >
                      <div className="sheets absolute inset-x-px bottom-0 text-edge" style={{ height: sheets(bucket.docs.length) }} />
                      <div className="sheets absolute inset-x-px bottom-0 text-primary" style={{ height: sheets(matches.get(bucket) ?? 0) }} />
                    </div>
                  )
                })
              ) : (
                <div key={stretch.gapFrom} data-gap="" className="gap-hatch h-full w-8 shrink-0" />
              ),
            )}
          </div>
          <div className="flex">
            {stretches.map((stretch) => {
              if (!('buckets' in stretch)) {
                const years = `${stretch.gapFrom} to ${stretch.gapTo}: no documents`
                return <span key={stretch.gapFrom} title={years} className="w-8 shrink-0 border-l border-edge py-1.5 text-center font-condensed text-sm text-muted-foreground"><span aria-hidden="true">…</span><span className="sr-only">{years}</span></span>
              }
              const full = String(stretch.year).padStart(4, '0')
              const span = { from: `${full}-01-01`, to: `${full}-12-31` }
              const active = range?.from === span.from && range.to === span.to
              return (
                <button
                  key={full}
                  type="button"
                  aria-pressed={active}
                  title={`Show only ${full}`}
                  onClick={() => toggleRange(span)}
                  className={cn(
                    'min-w-0 flex-1 overflow-hidden border-l border-edge py-1.5 pl-1.5 text-left font-condensed text-sm tabular-nums hover:text-primary',
                    active ? 'font-bold text-primary' : 'text-muted-foreground',
                  )}
                >
                  {/* Narrow buttons clip the century, never the name. */}
                  <span className={cn('max-sm:sr-only', yearCount > 24 && 'sr-only')}>{full.slice(0, 2)}</span>
                  {full.slice(2)}
                </button>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
