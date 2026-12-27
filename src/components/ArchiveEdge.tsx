import { useMemo, useState, type PointerEvent } from 'react'
import { useArchiveContext, type MonthRange } from '@/context/ArchiveContext'
import { computeBuckets } from '@/lib/archiveEdge'
import { formatAmount, formatCount, parseDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const HEIGHT = 72

function monthName(key: string) {
  return parseDate(`${key}-01`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

function rangeName({ from, to }: MonthRange) {
  if (from.slice(0, 4) === to.slice(0, 4) && from.endsWith('-01') && to.endsWith('-12')) {
    return from.slice(0, 4)
  }
  return from === to ? monthName(from) : `${monthName(from)} to ${monthName(to)}`
}

/** The whole archive seen from the side: one stack of paper per month. */
export function ArchiveEdge() {
  const { documents, filtered, range, setRange, view, setView, clearFilters } = useArchiveContext()
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)

  const buckets = useMemo(() => computeBuckets(documents), [documents])
  const matches = useMemo(() => {
    const counts = new Map<string, number>()
    for (const doc of filtered) {
      const month = doc.createdDate?.slice(0, 7)
      if (month) counts.set(month, (counts.get(month) ?? 0) + 1)
    }
    return buckets.map((bucket) => {
      let sum = 0
      for (const [month, count] of counts) if (month >= bucket.from && month <= bucket.to) sum += count
      return sum
    })
  }, [buckets, filtered])
  const years = useMemo(() => {
    const spans = new Map<number, number>()
    for (const { year } of buckets) spans.set(year, (spans.get(year) ?? 0) + 1)
    return [...spans.keys()]
  }, [buckets])

  const summary = useMemo(() => {
    let missing = 0
    const totals = new Map<string, { sum: number; docs: number }>()
    for (const doc of filtered) {
      if (doc.missingFields.length > 0) missing += 1
      for (const cf of doc.customFields) {
        if (cf.dataType !== 'monetary' || cf.numericValue == null) continue
        const key = [cf.fieldName, cf.currency].filter(Boolean).join(' ')
        const total = totals.get(key) ?? { sum: 0, docs: 0 }
        total.sum += cf.numericValue
        total.docs += 1
        totals.set(key, total)
      }
    }
    return { missing, totals: [...totals].sort((a, b) => b[1].docs - a[1].docs).slice(0, 4) }
  }, [filtered])

  const tallest = Math.max(1, ...buckets.map((b) => b.count))
  // Whole sheets only, and at least one wherever there is anything at all.
  const sheets = (count: number) => (count === 0 ? 0 : Math.max(1, Math.round((count / tallest) * (HEIGHT / 4))) * 4)

  function indexAt(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const index = Math.floor(((e.clientX - box.left) / box.width) * buckets.length)
    return Math.min(buckets.length - 1, Math.max(0, index))
  }
  function finishDrag() {
    if (!drag) return
    const next = {
      from: buckets[Math.min(drag.start, drag.end)].from,
      to: buckets[Math.max(drag.start, drag.end)].to,
    }
    toggleRange(next)
    setDrag(null)
  }
  function toggleRange(next: MonthRange) {
    setRange(range?.from === next.from && range.to === next.to ? null : next)
  }

  const isFiltered = filtered.length !== documents.length || range !== null || view !== 'all'
  const low = drag ? Math.min(drag.start, drag.end) : -1
  const high = drag ? Math.max(drag.start, drag.end) : -1
  const pointed = drag
    ? rangeName({ from: buckets[low].from, to: buckets[high].to })
    : hovered != null && buckets[hovered]
      ? `${rangeName(buckets[hovered])}: ${formatCount(buckets[hovered].count)} documents`
      : range
        ? rangeName(range)
        : ''

  return (
    <section aria-label="Archive overview" className="px-4 pt-5 pb-4 sm:px-6">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="text-3xl font-semibold tracking-tight tabular-nums" aria-live="polite">
          {formatCount(filtered.length)}{' '}
          {isFiltered
            ? `of ${formatCount(documents.length)} documents`
            : filtered.length === 1
              ? 'document'
              : 'documents'}
        </p>
        {summary.totals.map(([label, { sum }]) => (
          <p key={label} className="text-base">
            <span className="text-muted-foreground">{label}</span>{' '}
            <span className="font-semibold tabular-nums">{formatAmount(sum)}</span>
          </p>
        ))}
        {(summary.missing > 0 || view === 'missing') && (
          <button
            type="button"
            aria-pressed={view === 'missing'}
            onClick={() => setView(view === 'missing' ? 'all' : 'missing')}
            className="flex items-baseline gap-2 text-base underline decoration-flag decoration-2 underline-offset-4 hover:decoration-4"
          >
            {formatCount(summary.missing)} missing metadata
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
          {/* Pointer shortcut only. The year buttons below, and the grid's own
              date filter, do the same from the keyboard. */}
          <div
            aria-hidden="true"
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
                className={cn(
                  'relative h-full min-w-0 flex-1 px-px',
                  (drag ? i >= low && i <= high : i === hovered) && 'bg-primary/15',
                )}
              >
                <div
                  className="sheets absolute inset-x-px bottom-0 text-edge"
                  style={{ height: sheets(bucket.count) }}
                />
                <div
                  className="sheets absolute inset-x-px bottom-0 text-primary"
                  style={{ height: sheets(matches[i]) }}
                />
              </div>
            ))}
          </div>
          <div className="flex">
            {years.map((year) => {
              const span = { from: `${String(year).padStart(4, '0')}-01`, to: `${String(year).padStart(4, '0')}-12` }
              const active = range?.from === span.from && range.to === span.to
              return (
                <button
                  key={year}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Show only ${year}`}
                  onClick={() => toggleRange(span)}
                  className={cn(
                    'min-w-0 flex-1 overflow-hidden border-l border-edge py-1.5 pl-1.5 text-left font-condensed text-sm tabular-nums hover:text-primary',
                    active ? 'font-bold text-primary' : 'text-muted-foreground',
                  )}
                >
                  <span className={cn('max-sm:hidden', years.length > 24 && 'hidden')}>{year}</span>
                  <span className={cn('sm:hidden', years.length > 24 && 'sm:inline')}>
                    {String(year).slice(-2)}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
