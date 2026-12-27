import { useState } from 'react'
import { ArrowUp, Check as CheckIcon, ChevronDown, Copy, Trash2 } from 'lucide-react'
import { Check, Field } from '@/components/form'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context/AppContext'
import type { View } from '@/core/schema'
import { builtInFilter } from '@/core/settings'
import { newId } from '@/lib/utils'

const BUILT_IN = [
  { id: 'last30', label: 'Added in the last 30 days' },
  { id: 'inbox', label: 'In the inbox' },
  { id: 'missing', label: 'Missing metadata' },
]

function SaveDialog({ onClose }: { onClose: () => void }) {
  const { url, setUrl, sort, columns, settings, updateSettings } = useApp()
  const [name, setName] = useState('')
  const [keepColumns, setKeepColumns] = useState(false)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-lg">Save as view</DialogTitle>
          <DialogDescription>Keeps the current filters, search and sorting. Cards on a dashboard can use it too.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            const view: View = {
              id: newId(), name: name.trim(), filter: url.filter,
              ...(url.search && { search: url.search }),
              ...(url.search && url.inText && { inText: true }),
              ...(sort?.length && { sort }),
              ...(keepColumns && { columns }),
            }
            updateSettings({ views: [...(settings.views ?? []), view] })
            setUrl({ view: view.id })
            onClose()
          }}
        >
          <Field label="Name">{(id) => <Input id={id} className="bg-card" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Check label="Keep its own table columns" checked={keepColumns} onChange={setKeepColumns} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!name.trim()}>Save view</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ManageDialog({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings } = useApp()
  const views = settings.views ?? []
  const save = (next: View[], undoText?: string) => updateSettings({ views: next }, undoText)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Manage views</DialogTitle>
          <DialogDescription>Change a name by typing. Everything is saved at once.</DialogDescription>
        </DialogHeader>
        {views.length === 0 && <p className="text-sm">There are no saved views.</p>}
        <ul className="space-y-2">
          {views.map((view, i) => (
            <li key={view.id} className="flex items-center gap-1">
              <Input
                aria-label={`Name of view ${view.name}`}
                className="bg-card"
                defaultValue={view.name}
                onBlur={(e) => {
                  const name = e.target.value.trim()
                  if (!name) e.target.value = view.name
                  else if (name !== view.name) save(views.map((v) => (v.id === view.id ? { ...v, name } : v)))
                }}
              />
              <Button variant="ghost" size="icon" aria-label={`Move ${view.name} up`} disabled={i === 0} onClick={() => save(views.toSpliced(i - 1, 2, view, views[i - 1]))}>
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Duplicate ${view.name}`} onClick={() => save(views.toSpliced(i + 1, 0, { ...view, id: newId(), name: `${view.name} (copy)` }))}>
                <Copy />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Delete ${view.name}`} onClick={() => save(views.filter((v) => v.id !== view.id), `Deleted view “${view.name}”`)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <Button className="justify-self-end" onClick={onClose}>Done</Button>
      </DialogContent>
    </Dialog>
  )
}

export function ViewsMenu() {
  const { catalog, settings, updateSettings, url, setUrl, clearFilters, view, applyView, sort } = useApp()
  const [dialog, setDialog] = useState<'save' | 'manage' | null>(null)
  const views = settings.views ?? []
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
  const modified = view !== undefined && !(same(view.filter, url.filter) && (view.search ?? '') === url.search && !view.inText === !url.inText && same(view.sort, sort))
  const hasInbox = catalog.tags.some((t) => t.isInbox)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="max-w-64 max-sm:max-w-28">
            <span className="truncate">{view ? `View: ${view.name}${modified ? ' (changed)' : ''}` : 'Views'}</span>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuItem onSelect={clearFilters}>All documents</DropdownMenuItem>
          {BUILT_IN.filter((v) => v.id !== 'inbox' || hasInbox).map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => setUrl({ filter: builtInFilter(v.id, catalog), search: '', inText: undefined, view: undefined })}>
              {v.label}
            </DropdownMenuItem>
          ))}
          {views.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Saved views</DropdownMenuLabel>
              {views.map((v) => (
                <DropdownMenuItem key={v.id} onSelect={() => applyView(v)}>
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                  {v.id === view?.id && <CheckIcon aria-label="Active" />}
                </DropdownMenuItem>
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          {modified && (
            <DropdownMenuItem
              onSelect={() =>
                updateSettings(
                  { views: views.map((v) => (v.id === view.id ? { id: v.id, name: v.name, filter: url.filter, ...(url.search && { search: url.search }), ...(url.search && url.inText && { inText: true }), ...(sort?.length && { sort }), ...(v.columns && { columns: v.columns }) } : v)) },
                  `Updated view “${view.name}”`,
                )
              }
            >
              Save changes to “{view.name}”
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog('save')}>Save as new view…</DropdownMenuItem>
          {views.length > 0 && <DropdownMenuItem onSelect={() => setDialog('manage')}>Manage views…</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'save' && <SaveDialog onClose={() => setDialog(null)} />}
      {dialog === 'manage' && <ManageDialog onClose={() => setDialog(null)} />}
    </>
  )
}
