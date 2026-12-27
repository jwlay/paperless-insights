import '@/grid/setup'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AgGridReact } from 'ag-grid-react'
import { themeQuartz } from 'ag-grid-community'
import type { CellKeyDownEvent, ColDef, FullWidthCellKeyDownEvent, GridApi, RowClassRules } from 'ag-grid-community'
import { ChevronDown } from 'lucide-react'
import { Popover } from 'radix-ui'
import { NothingFound } from '@/components/FilterBar'
import { Check } from '@/components/form'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context/AppContext'
import { numberOf } from '@/core/catalog'
import { download, toCsv } from '@/core/csv'
import { moneyTotals } from '@/core/totals'
import { arrangeColumns, buildColumnDefs, documentRows, sortDocuments } from '@/grid/columns'
import { formatCount, formatDate, formatMoney } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'

// Colors come from index.css, so light and dark need no separate themes.
const gridTheme = themeQuartz.withParams({
  accentColor: 'var(--primary)',
  backgroundColor: 'var(--card)',
  foregroundColor: 'var(--foreground)',
  borderColor: 'var(--border)',
  headerBackgroundColor: 'var(--card)',
  headerTextColor: 'var(--muted-foreground)',
  rowHoverColor: 'var(--accent)',
  menuBackgroundColor: 'var(--card)',
  browserColorScheme: 'inherit',
  fontFamily: 'var(--font-sans)',
  headerFontFamily: 'var(--font-condensed)',
  headerFontWeight: 600,
  headerFontSize: 14,
  fontSize: 14,
  rowHeight: 40,
  headerHeight: 40,
  borderRadius: 4,
  wrapperBorderRadius: 0,
})

const rowClassRules: RowClassRules<NormalizedDocument> = {
  'row-flagged': ({ data }) => (data?.gaps.length ?? 0) > 0,
}
const defaultColDef: ColDef<NormalizedDocument> = { sortable: true, resizable: true }
const PHONE_PAGE = 50

const phoneQuery = window.matchMedia('(max-width: 639px)')
const useIsPhone = () =>
  useSyncExternalStore(
    (listener) => {
      phoneQuery.addEventListener('change', listener)
      return () => phoneQuery.removeEventListener('change', listener)
    },
    () => phoneQuery.matches,
  )

function PhoneList({ docs, moneyRef }: { docs: NormalizedDocument[]; moneyRef: string | undefined }) {
  const { select } = useApp()
  const [shown, setShown] = useState(PHONE_PAGE)
  const ids = useMemo(() => docs.map((d) => d.id), [docs])
  return (
    <>
      <ul className="divide-y border-y bg-card">
        {docs.slice(0, shown).map((doc) => {
          const amount = moneyRef ? numberOf(doc, moneyRef) : null
          return (
            <li key={doc.id} className={doc.gaps.length ? 'border-l-[3px] border-l-flag' : undefined}>
              <button type="button" onClick={() => select(doc.id, ids)} className="flex w-full items-baseline gap-3 px-3 py-2.5 text-left">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold">{doc.title}</span>
                  <span className="block text-sm text-muted-foreground">{[doc.correspondent, formatDate(doc.createdDate)].filter(Boolean).join(', ')}</span>
                </span>
                {amount && <span className="shrink-0 tabular-nums">{formatMoney(amount.value, amount.currency)}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      {docs.length > shown && <Button variant="outline" className="mt-3" onClick={() => setShown((n) => n + PHONE_PAGE)}>Show more</Button>}
    </>
  )
}

export function DocumentsGrid() {
  const { all, filtered, catalog, settings, excluded, columns, setColumns, sort, setSort, select, selected, url, keyFields, openSender } = useApp()
  const api = useRef<GridApi<NormalizedDocument> | null>(null)
  const isPhone = useIsPhone()
  const [ticked, setTicked] = useState<Set<number>>(new Set())

  const arranged = useMemo(() => arrangeColumns(catalog, all, columns, keyFields), [catalog, all, columns, keyFields])
  const beside = !!selected && !url.list && !url.sender && !url.review
  const columnDefs = useMemo(() => buildColumnDefs(arranged, columns, sort, beside ? keyFields : undefined), [arranged, columns, sort, beside, keyFields])
  const hiddenTags = useMemo(() => new Set(settings.hiddenTags), [settings.hiddenTags])
  const sender = useRef(openSender)
  useEffect(() => {
    sender.current = openSender
  })
  const context = useMemo(() => ({ hiddenTags, openSender: (id: string) => sender.current(id) }), [hiddenTags])
  const visible = arranged.filter((c) => c.visible).map((c) => c.field)

  // Ticked rows that a filter has hidden don't count.
  const chosen = useMemo(() => filtered.filter((d) => ticked.has(d.id)), [filtered, ticked])
  const totals = useMemo(() => moneyTotals(chosen.length ? chosen : filtered, catalog, excluded), [chosen, filtered, catalog, excluded])

  const inOrder = (): NormalizedDocument[] => {
    const docs: NormalizedDocument[] = []
    api.current?.forEachNodeAfterFilterAndSort(({ data }) => {
      if (data) docs.push(data)
    })
    return docs
  }
  const open = (doc: NormalizedDocument | undefined) => {
    if (doc) select(doc.id, inOrder().map((d) => d.id))
  }
  const phoneDocs = useMemo(() => (isPhone ? sortDocuments(filtered, catalog, sort) : []), [isPhone, filtered, catalog, sort])

  // An open document follows the arrow keys through the table.
  const follow = useCallback(
    (doc: NormalizedDocument | undefined) => {
      if (doc && doc.id !== selected?.id) select(doc.id)
    },
    [select, selected],
  )

  return (
    <div className="flex h-full flex-col gap-3 px-4 pb-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!isPhone && (
          <Popover.Root>
            <Popover.Trigger asChild><Button variant="outline">Columns <ChevronDown /></Button></Popover.Trigger>
            <Popover.Portal>
              <Popover.Content align="end" sideOffset={6} collisionPadding={12} aria-label="Columns" className="z-50 max-h-(--radix-popover-content-available-height) w-72 space-y-1.5 overflow-y-auto rounded-lg border bg-popover p-3 shadow-lg">
                {arranged.map(({ field, visible: on }) => (
                  <Check key={field.ref} label={field.label} checked={on} onChange={(next) => setColumns({ ...columns, visible: { ...columns.visible, [field.ref]: next } })} />
                ))}
                <p className="pt-2 text-sm text-muted-foreground">Drag a column heading to move it.</p>
                <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => setColumns(undefined)}>Reset columns</button>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        <Button
          variant="outline"
          onClick={() => download('documents.csv', toCsv(documentRows(isPhone ? phoneDocs : inOrder(), visible, hiddenTags), settings.display?.csvSeparator))}
        >
          Export CSV
        </Button>
      </div>

      {filtered.length === 0 ? (
        <NothingFound />
      ) : isPhone ? (
        <PhoneList docs={phoneDocs} moneyRef={keyFields.money} />
      ) : (
        <div className="min-h-0 flex-1">
          <AgGridReact<NormalizedDocument>
            theme={gridTheme}
            rowData={filtered}
            getRowId={({ data }) => String(data.id)}
            columnDefs={columnDefs}
            defaultColDef={defaultColDef}
            context={context}
            rowSelection={{ mode: 'multiRow', enableClickSelection: false, selectAll: 'filtered' }}
            onSelectionChanged={(e) => setTicked(new Set(e.api.getSelectedRows().map((r) => r.id)))}
            // Fading rows stay clickable for a moment and swallow the click.
            animateRows={false}
            rowClassRules={rowClassRules}
            onGridReady={(e) => (api.current = e.api)}
            onSortChanged={(e) => {
              if (!e.source.startsWith('ui')) return
              setSort(
                e.api
                  .getColumnState()
                  .filter((c) => c.sort)
                  .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
                  .map((c) => ({ colId: c.colId, sort: c.sort as 'asc' | 'desc' })),
              )
            }}
            onDragStopped={(e) => {
              const order = e.api.getColumnState().map((c) => c.colId).filter((ref) => catalog.byRef.has(ref))
              if (order.join() !== arranged.map((c) => c.field.ref).join()) setColumns({ ...columns, order })
            }}
            onColumnResized={(e) => {
              if (!e.finished) return
              e.api.refreshCells({ columns: ['tags'], force: true })
              if (e.source === 'uiColumnResized' && e.column) {
                setColumns({ ...columns, widths: { ...columns.widths, [e.column.getColId()]: Math.round(e.column.getActualWidth()) } })
              }
            }}
            onRowClicked={(e) => {
              // Links, checkboxes and senders have a purpose of their own.
              if (!(e.event?.target as HTMLElement | null)?.closest('a, input, button')) open(e.data)
            }}
            onCellFocused={(e) => {
              if (beside && e.rowIndex !== null && document.activeElement?.closest('.ag-cell')) follow(e.api.getDisplayedRowAtIndex(e.rowIndex)?.data)
            }}
            onCellKeyDown={(e: CellKeyDownEvent<NormalizedDocument> | FullWidthCellKeyDownEvent<NormalizedDocument>) => {
              if ((e.event as KeyboardEvent | null)?.key === 'Enter') open(e.data)
            }}
          />
        </div>
      )}
      {!isPhone && totals.length > 0 && (
        // Below the table instead of inside it, so no amount is ever scrolled out of sight.
        <p aria-live="polite" className="-mt-3 flex flex-wrap gap-x-6 gap-y-1 border border-t-0 bg-card px-4 py-2 text-sm">
          <span className="font-semibold">{chosen.length ? `${formatCount(chosen.length)} selected` : 'Total'}</span>
          {totals.map((t) => (
            <span key={`${t.field} ${t.currency}`} className="tabular-nums">
              {new Set(totals.map((o) => o.field)).size > 1 && <span className="text-muted-foreground">{t.label} </span>}
              {formatMoney(t.total, t.currency)}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
