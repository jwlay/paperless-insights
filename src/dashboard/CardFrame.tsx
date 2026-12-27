import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChartColumn, Copy, Download, EllipsisVertical, GripVertical, ImageDown, Pencil, Table, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context/AppContext'
import { findView } from '@/core/aggregate'
import { download, toCsv } from '@/core/csv'
import { describeClause } from '@/core/filter'
import type { Card, Filter } from '@/core/schema'
import { CardBody, useCardResult } from './CardBody'
import type { ChartHandle } from './EChart'
import { resultRows } from './ResultTable'

export interface CardActions {
  edit: () => void
  duplicate: () => void
  remove: () => void
  move: (by: -1 | 1) => void
  /** Another card was dropped here. */
  drop: (id: string) => void
}

export function CardFrame({ card: stored, editing, isFirst, isLast, dashboardFilter, actions }: {
  card: Card
  /** Only then can the card be changed. */
  editing: boolean
  isFirst: boolean
  isLast: boolean
  dashboardFilter: Filter
  actions: CardActions
}) {
  const { catalog, settings } = useApp()
  // For a look at the numbers; the saved card stays as it is.
  const [swapped, setSwapped] = useState(false)
  const card = useMemo(() => (swapped ? { ...stored, asTable: !stored.asTable } : stored), [stored, swapped])
  const { result } = useCardResult(card, dashboardFilter)
  const chart = useRef<ChartHandle | null>(null)
  const frame = useRef<HTMLElement>(null)
  const title = card.title || (card.kind === 'text' ? '' : 'Untitled')
  const view = findView(settings, card.view)
  const labels = [
    ...(card.ignorePage ? ['Ignores page filters'] : []),
    ...(view ? [`View: ${view.name}`] : []),
    ...(card.filter ?? []).map((c) => describeClause(c, catalog)),
  ]
  const canBeTable = card.kind === 'chart' || card.kind === 'compare'
  const drawn = (canBeTable && !card.asTable) || card.kind === 'calendar'
  const hasRows = result !== null && result.panels.length > 0

  return (
    <section
      ref={frame}
      aria-label={title || 'Text'}
      className="min-w-0 grow bg-card p-5 data-drop:outline-2 data-drop:outline-primary max-sm:p-4"
      onDragOver={(e) => {
        if (!editing || !e.dataTransfer.types.includes('text/x-card')) return
        e.preventDefault()
        frame.current?.setAttribute('data-drop', '')
      }}
      onDragLeave={() => frame.current?.removeAttribute('data-drop')}
      onDrop={(e) => {
        if (!editing) return
        e.preventDefault()
        frame.current?.removeAttribute('data-drop')
        actions.drop(e.dataTransfer.getData('text/x-card'))
      }}
    >
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {title && <h2 className="text-lg leading-tight font-semibold break-words">{title}</h2>}
          {labels.length > 0 && <p aria-label="Filter of this card" className="mt-0.5 text-sm text-muted-foreground">{labels.join('; ')}</p>}
        </div>
        {editing && (
          <span
            draggable
            aria-hidden="true"
            title="Drag to move"
            className="cursor-grab py-1.5 text-muted-foreground max-md:hidden"
            onDragStart={(e) => {
              e.dataTransfer.setData('text/x-card', card.id)
              e.dataTransfer.effectAllowed = 'move'
              if (frame.current) e.dataTransfer.setDragImage(frame.current, 20, 20)
            }}
          >
            <GripVertical className="size-4" />
          </span>
        )}
        {(editing || canBeTable || hasRows || drawn) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="-mt-1 -mr-2" aria-label={`Options for ${title || 'text'}`}><EllipsisVertical /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {editing && (
                <>
                  <DropdownMenuItem onSelect={actions.edit}><Pencil /> Edit</DropdownMenuItem>
                  <DropdownMenuItem onSelect={actions.duplicate}><Copy /> Duplicate</DropdownMenuItem>
                  {!isFirst && <DropdownMenuItem onSelect={() => actions.move(-1)}><ArrowUp /> Move up</DropdownMenuItem>}
                  {!isLast && <DropdownMenuItem onSelect={() => actions.move(1)}><ArrowDown /> Move down</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={actions.remove}><Trash2 /> Remove</DropdownMenuItem>
                  {(canBeTable || hasRows || drawn) && <DropdownMenuSeparator />}
                </>
              )}
              {canBeTable && (
                <DropdownMenuItem onSelect={() => setSwapped(!swapped)}>
                  {card.asTable ? <ChartColumn /> : <Table />} {card.asTable ? 'Show as chart' : 'Show as table'}
                </DropdownMenuItem>
              )}
              {hasRows && (
                <DropdownMenuItem onSelect={() => download(`${title}.csv`, toCsv(
                  card.kind === 'largest' || card.kind === 'number'
                    ? [['Document ID', 'Date', 'Title', 'Correspondent', 'Value', 'Currency'], ...result.panels.flatMap((p) => p.total.entries.map(({ doc, value }) => [doc.id, doc.createdDate, doc.title, doc.correspondent, value, p.currency]))]
                    : resultRows(result), settings.display?.csvSeparator))}>
                  <Download /> Export CSV
                </DropdownMenuItem>
              )}
              {drawn && (
                <DropdownMenuItem onSelect={() => {
                  const url = chart.current?.png()
                  if (url) void fetch(url).then((r) => r.blob()).then((blob) => download(`${title}.png`, blob))
                }}>
                  <ImageDown /> Export image
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <CardBody card={card} dashboardFilter={dashboardFilter} onEdit={actions.edit} onChart={(handle) => (chart.current = handle)} />
    </section>
  )
}
