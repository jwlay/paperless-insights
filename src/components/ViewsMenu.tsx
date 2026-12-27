import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useArchiveContext, type BuiltInViewId } from '@/context/ArchiveContext'
import { newId } from '@/lib/utils'
import { addSavedView, removeSavedView, type SavedView } from '@/grid/savedViews'

const BUILT_IN_VIEWS: { id: BuiltInViewId; label: string }[] = [
  { id: 'all', label: 'All documents' },
  { id: 'last30', label: 'Added in the last 30 days' },
  { id: 'inbox', label: 'In the inbox' },
  { id: 'missing', label: 'Missing metadata' },
]

export function ViewsMenu({
  savedViews,
  onSavedViewsChange,
}: {
  savedViews: SavedView[]
  onSavedViewsChange: (views: SavedView[]) => void
}) {
  const { documents, gridApiRef, search, setSearch, range, setRange, view, setView, clearFilters } =
    useArchiveContext()
  const hasInbox = documents.some((doc) => doc.tags.some((tag) => tag.isInbox))
  const [open, setOpen] = useState(false)
  const [saveDialogOpen, setSaveDialogOpen] = useState(false)
  const [newViewName, setNewViewName] = useState('')

  function applyBuiltIn(id: BuiltInViewId) {
    clearFilters()
    setView(id)
  }

  function applySavedView(view: SavedView) {
    setView(view.builtInView ?? 'all')
    setRange(view.range ?? null)
    setSearch(view.quickFilterText)
    gridApiRef.current?.setFilterModel(view.filterModel)
    gridApiRef.current?.applyColumnState({
      state: view.sortModel,
      defaultState: { sort: null },
    })
    setOpen(false)
  }

  function saveCurrentView() {
    const name = newViewName.trim()
    const api = gridApiRef.current
    if (!name || !api) return

    const filterModel = api.getFilterModel()
    const sortModel = api
      .getColumnState()
      .filter((state) => state.sort != null)
      .map((state) => ({ colId: state.colId, sort: state.sort as 'asc' | 'desc' }))

    const saved: SavedView = {
      id: newId(),
      name,
      filterModel,
      sortModel,
      quickFilterText: search,
      range,
      builtInView: view,
    }
    onSavedViewsChange(addSavedView(saved))
    setNewViewName('')
    setSaveDialogOpen(false)
  }

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">Views</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
                    {BUILT_IN_VIEWS.filter((v) => v.id !== 'inbox' || hasInbox).map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => applyBuiltIn(v.id)}>
              {v.label}
            </DropdownMenuItem>
          ))}
          {savedViews.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Saved views</DropdownMenuLabel>
              {savedViews.map((view) => (
                <div
                  key={view.id}
                  className="flex items-center gap-1 rounded-md px-1.5 py-1 text-sm hover:bg-accent hover:text-accent-foreground"
                >
                  <button
                    type="button"
                    className="flex-1 truncate text-left"
                    onClick={() => applySavedView(view)}
                  >
                    {view.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete view ${view.name}`}
                    className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive"
                    onClick={() => onSavedViewsChange(removeSavedView(view.id))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault()
              setOpen(false)
              setSaveDialogOpen(true)
            }}
          >
            Save current view…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save current view</DialogTitle>
            <DialogDescription>
              Keeps the current filters, dates, sort order and search so you can switch back to them.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={newViewName}
            onChange={(e) => setNewViewName(e.target.value)}
            aria-label="View name"
            placeholder="e.g. Tax receipts 2026"
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveCurrentView()
            }}
          />
          <DialogFooter>
            <Button onClick={saveCurrentView} disabled={!newViewName.trim()}>
              Save view
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
