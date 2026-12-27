import { useMemo, useState, type PointerEvent } from 'react'
import { useApp } from '@/context/AppContext'
import { computeBuckets } from '@/core/edge'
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

function rangeName({ from, to }: Range) {
  const year = from.slice(0, 4)
  if (from === `${year}-01-01` && to === `${year}-12-31`) return year
  // Whole months are named, anything else is given to the day.
  const nextDay = new Date(`${to}T12:00`)
  nextDay.setDate(nextDay.getDate() + 1)
  if (!from.endsWith('-01') || nextDay.getDate() !== 1) return `${formatDate(from)} to ${formatDate(to)}`
  return from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from) : `${formatMonth(from)} to ${formatMonth(to)}`
}

/** The whole archive seen from the side: one stack of paper per month. */
export function ArchiveEdge() {
  const { all, filtered, leftOut, excluded, catalog, url, setUrl, setFilter, clearFilters, setDrill } = useApp()
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)

  const buckets = useMemo(() => computeBuckets(all), [all])
  const matches = useMemo(() => {
    const ids = new Set(filtered.map((d) => d.id))
    return buckets.map((b) => b.docs.reduce((n, d) => n + Number(ids.has(d.id)), 0))
  }, [buckets, filtered])
  const years = useMemo(() => [...new Set(buckets.map((b) => b.year))], [buckets])
  const totals = useMemo(() => moneyTotals(filtered, catalog, excluded), [filtered, catalog, excluded])
  const missing = useMemo(() => filtered.reduce((n, d) => n + Number(d.gaps.length > 0), 0), [filtered])

  const range = url.filter.find(isRange) ?? null
  const isMissing = (c: Clause) => !('any' in c) && c.field === 'missing' && c.op === 'set'
  const onlyMissing = url.filter.some(isMissing)

  const tallest = Math.max(1, ...buckets.map((b) => b.docs.length))
  // Whole sheets only, and at least one wherever there is anything at all.
  const sheets = (count: number) => (count === 0 ? 0 : Math.max(1, Math.round((count / tallest) * (HEIGHT / 4))) * 4)

  function indexAt(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const index = Math.floor(((e.clientX - box.left) / box.width) * buckets.length)
    return Math.min(buckets.length - 1, Math.max(0, index))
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

  const isFiltered = url.filter.length > 0 || url.search !== ''
  const low = drag ? Math.min(drag.start, drag.end) : -1
  const high = drag ? Math.max(drag.start, drag.end) : -1
  const pointed = drag
    ? rangeName({ from: buckets[low].from, to: buckets[high].to })
    : hovered != null && buckets[hovered]
      ? `${rangeName(buckets[hovered])}: ${formatCount(buckets[hovered].docs.length)} ${buckets[hovered].docs.length === 1 ? 'document' : 'documents'}`
      : range
        ? rangeName(range)
        : ''

  return (
    <section aria-label="Archive overview" className="px-4 pt-5 pb-4 sm:px-6">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="text-3xl font-semibold tracking-tight tabular-nums" aria-live="polite">
          {formatCount(filtered.length)}{' '}
          {isFiltered ? `of ${formatCount(all.length)} documents` : filtered.length === 1 ? 'document' : 'documents'}
        </p>
        {totals.map(({ field, label, currency, entries, total }, i) => (
          <button
            key={`${field} ${currency}`}
            type="button"
            onClick={() => setDrill({ title: `${label}${currency ? `, ${currency}` : ''}`, entries, format: (v) => formatMoney(v, currency) })}
            className={cn('text-base hover:text-primary', !showAll && i >= TOTALS && 'hidden', !showAll && i >= 1 && 'max-sm:hidden')}
          >
            <span className="text-muted-foreground">{label}</span>{' '}
            <span className="font-semibold tabular-nums">{formatMoney(total, currency)}</span>
          </button>
        ))}
        {totals.length > 1 && (
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
            className={cn('text-sm font-semibold text-primary hover:underline', totals.length <= TOTALS && 'sm:hidden')}
          >
            {showAll ? (
              'Fewer totals'
            ) : (
              <>
                <span className="sm:hidden">{formatCount(totals.length - 1)} more</span>
                <span className="max-sm:hidden">{formatCount(totals.length - TOTALS)} more</span>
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
            className="text-base underline underline-offset-4 hover:text-primary"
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
            className="text-base underline decoration-flag decoration-2 underline-offset-4 hover:decoration-4"
          >
            {formatCount(missing)} missing metadata
          </button>
        )}
        <span className="ml-auto flex items-baseline gap-4 text-sm">
          <span className="text-muted-foreground tabular-nums">{pointed}</span>
          {isFiltered && (
            <button type="button" onClick={clearFilters} className="font-semibold text-primary hover:underline">
              Clear filters
            </button>
          )}
        </span>
      </div>

      {buckets.length > 0 && (
        <>
          {/* Pointer shortcut only. The year buttons below and the date filter do
              the same from the keyboard. */}
          <div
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
            {buckets.map((bucket, i) => (
              <div
                key={bucket.from}
                className={cn('relative h-full min-w-0 flex-1 px-px', (drag ? i >= low && i <= high : i === hovered) && 'bg-primary/15')}
              >
                <div className="sheets absolute inset-x-px bottom-0 text-edge" style={{ height: sheets(bucket.docs.length) }} />
                <div className="sheets absolute inset-x-px bottom-0 text-primary" style={{ height: sheets(matches[i]) }} />
              </div>
            ))}
          </div>
          <div className="flex">
            {years.map((year) => {
              const full = String(year).padStart(4, '0')
              const span = { from: `${full}-01-01`, to: `${full}-12-31` }
              const active = range?.from === span.from && range.to === span.to
              return (
                <button
                  key={year}
                  type="button"
                  aria-pressed={active}
                  title={`Show only ${year}`}
                  onClick={() => toggleRange(span)}
                  className={cn(
                    'min-w-0 flex-1 overflow-hidden border-l border-edge py-1.5 pl-1.5 text-left font-condensed text-sm tabular-nums hover:text-primary',
                    active ? 'font-bold text-primary' : 'text-muted-foreground',
                  )}
                >
                  {/* Narrow buttons clip the century, never the name. */}
                  <span className={cn('max-sm:sr-only', years.length > 24 && 'sr-only')}>{full.slice(0, 2)}</span>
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
