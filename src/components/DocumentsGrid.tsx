import { useCallback, useEffect, useMemo, useState } from 'react'
import { AgGridReact } from 'ag-grid-react'
import { themeQuartz } from 'ag-grid-community'
import type { ColDef, FullWidthCellKeyDownEvent, CellKeyDownEvent, RowClassRules } from 'ag-grid-community'
import type { NormalizedDocument } from '@/models/document'
import { buildDocumentColumnDefs, defaultHiddenColumns, getColId } from '@/grid/columns'
import { getColumnChoices, saveColumnChoices } from '@/grid/columnChoices'
import { getSavedViews, type SavedView } from '@/grid/savedViews'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ColumnVisibilityMenu } from '@/components/ColumnVisibilityMenu'
import { ViewsMenu } from '@/components/ViewsMenu'
import { useArchiveContext, type BuiltInViewId } from '@/context/ArchiveContext'
import { inRange } from '@/lib/archiveEdge'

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
  'row-flagged': (params) => (params.data?.missingFields.length ?? 0) > 0,
}
const defaultColDef: ColDef = { sortable: true, filter: true, resizable: true }

function matchesView(doc: NormalizedDocument, view: BuiltInViewId, cutoff: string): boolean {
  switch (view) {
    case 'missing':
      return doc.missingFields.length > 0
    case 'inbox':
      return doc.tags.some((tag) => tag.isInbox)
    case 'last30':
      return (doc.addedDate ?? '') >= cutoff
    default:
      return true
  }
}

export function DocumentsGrid() {
  const { documents, customFieldDefs, setFiltered, range, view, search, setSearch, gridApiRef, select } =
    useArchiveContext()
  const [choices, setChoices] = useState(getColumnChoices)
  const [savedViews, setSavedViews] = useState<SavedView[]>(getSavedViews)

  const rowData = useMemo(() => {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    return documents.filter((doc) => inRange(doc, range) && matchesView(doc, view, cutoff))
  }, [documents, range, view])

  const baseColumnDefs = useMemo(() => buildDocumentColumnDefs(customFieldDefs), [customFieldDefs])
  const hiddenFields = useMemo(() => {
    const hidden = defaultHiddenColumns(documents, customFieldDefs)
    for (const [colId, visible] of Object.entries(choices)) {
      if (visible) hidden.delete(colId)
      else hidden.add(colId)
    }
    return hidden
  }, [documents, customFieldDefs, choices])

  // Column visibility is driven entirely by this state (not by imperative grid
  // API calls) so it can never fight with the declarative columnDefs prop.
  const columnDefs = useMemo<ColDef<NormalizedDocument>[]>(
    () =>
      baseColumnDefs.map((col) => {
        const colId = getColId(col)
        return colId ? { ...col, hide: hiddenFields.has(colId) } : col
      }),
    [baseColumnDefs, hiddenFields],
  )

  function toggleColumn(colId: string, visible: boolean) {
    const next = { ...choices, [colId]: visible }
    setChoices(next)
    saveColumnChoices(next)
  }

  // Publishes whatever the grid currently shows so the overview and Dashboard
  // use the same set instead of re-implementing AG Grid's filter logic.
  const publish = useCallback(() => {
    const api = gridApiRef.current
    if (!api) return
    const rows: NormalizedDocument[] = []
    api.forEachNodeAfterFilter((node) => {
      if (node.data) rows.push(node.data)
    })
    setFiltered(rows)
  }, [gridApiRef, setFiltered])

  // Filters report their own changes, but a new range or view swaps rowData.
  useEffect(publish, [rowData, publish])

  return (
    <div className="flex h-full flex-col gap-3 px-4 pb-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Search documents"
          placeholder="Search documents"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-card sm:w-80"
        />
        <ViewsMenu savedViews={savedViews} onSavedViewsChange={setSavedViews} />
        <ColumnVisibilityMenu columnDefs={baseColumnDefs} hiddenFields={hiddenFields} onToggle={toggleColumn} />
        <Button
          variant="outline"
          onClick={() =>
            gridApiRef.current?.exportDataAsCsv({
              fileName: 'paperless-insights-documents.csv',
              columnKeys: columnDefs.filter((c) => !c.hide && c.headerName).map((c) => getColId(c)!),
            })
          }
        >
          Export CSV
        </Button>
      </div>

      <div className="min-h-0 flex-1">
        <AgGridReact<NormalizedDocument>
          theme={gridTheme}
          rowData={rowData}
          getRowId={(params) => String(params.data.id)}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          quickFilterText={search}
          // Fading rows stay clickable for a moment and swallow the click.
          animateRows={false}
          rowClassRules={rowClassRules}
          onGridReady={(e) => {
            gridApiRef.current = e.api
            publish()
          }}
          onFilterChanged={publish}
          onRowClicked={(e) => {
            // The link at the end of a row opens Paperless, not the panel.
            if (!(e.event?.target as HTMLElement | null)?.closest('a')) select(e.data?.id ?? null)
          }}
          onCellKeyDown={(e: CellKeyDownEvent<NormalizedDocument> | FullWidthCellKeyDownEvent<NormalizedDocument>) => {
            if ((e.event as KeyboardEvent | null)?.key === 'Enter') select(e.data?.id ?? null)
          }}
          overlayNoRowsTemplate="No documents match these filters."
        />
      </div>
    </div>
  )
}
