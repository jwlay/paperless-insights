import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Field, Select } from '@/components/form'
import { FilterBuilder } from '@/components/FilterBuilder'
import { RenameDialog } from '@/components/RenameDialog'
import { Thumbnail } from '@/components/Thumbnail'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context/AppContext'
import { mostUsed, qualityCards, spendingCards, taxCards } from '@/core/defaults'
import { isWide } from '@/core/aggregate'
import type { Card, Dashboard } from '@/core/schema'
import { CardDialog } from '@/dashboard/CardDialog'
import { CardFrame } from '@/dashboard/CardFrame'
import { formatDate } from '@/lib/format'
import { cn, newId } from '@/lib/utils'

/** The newest documents, as the pages themselves. */
function RecentShelf() {
  const { filtered, select, settings, updateSettings } = useApp()
  const [field, setField] = useState<'addedDate' | 'modifiedDate'>('addedDate')
  const place = settings.display?.recent ?? 'top'
  const recent = useMemo(
    () => filtered.filter((d) => d[field]).sort((a, b) => b[field]!.localeCompare(a[field]!)).slice(0, 8),
    [filtered, field],
  )
  const ids = recent.map((d) => d.id)
  const setPlace = (next: 'top' | 'bottom' | 'hidden') => updateSettings({ display: { ...settings.display, recent: next } })
  if (place === 'hidden') {
    return <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => setPlace('bottom')}>Show recent documents</button>
  }
  return (
    <section aria-label="Recent documents">
      <div className="mb-3 flex flex-wrap gap-4">
        {([['addedDate', 'Recently added'], ['modifiedDate', 'Recently changed']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={field === id} onClick={() => setField(id)} className={cn('text-base hover:text-foreground', field === id ? 'font-semibold' : 'text-muted-foreground')}>
            {label}
          </button>
        ))}
        <span className="ml-auto flex gap-4 text-sm">
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setPlace(place === 'top' ? 'bottom' : 'top')}>
            Move {place === 'top' ? 'below' : 'above'} the cards
          </button>
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setPlace('hidden')}>Hide</button>
        </span>
      </div>
      <ul className="grid auto-cols-[7rem] grid-flow-col gap-4 overflow-x-auto pb-2">
        {recent.map((doc) => (
          <li key={doc.id}>
            <button type="button" onClick={() => select(doc.id, ids)} className="group w-full text-left text-sm">
              <Thumbnail id={doc.id} className="mb-2 group-hover:border-primary" />
              <span className="line-clamp-2 leading-snug font-semibold group-hover:text-primary">{doc.title}</span>
              <span className="block text-muted-foreground">{formatDate(doc[field])}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NewDashboardDialog({ onCreate, onClose }: { onCreate: (name: string, cards: Card[]) => void; onClose: () => void }) {
  const { catalog, all, settings } = useApp()
  const moneyFields = catalog.fields.filter((f) => f.type === 'money')
  const [template, setTemplate] = useState('empty')
  const [money, setMoney] = useState(mostUsed(catalog, all, ['money'])?.ref ?? moneyFields[0]?.ref ?? '')
  const [category, setCategory] = useState(mostUsed(catalog, all, ['choice'])?.ref ?? 'correspondent')
  const [name, setName] = useState('')
  const names: Record<string, string> = { empty: 'New dashboard', spending: 'Spending', taxes: 'Taxes', quality: 'Metadata quality' }
  const needsFields = template === 'spending' || template === 'taxes'
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-lg">New dashboard</DialogTitle>
          <DialogDescription>Every card can be changed afterwards.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            const cards = template === 'spending' ? spendingCards(money, category) : template === 'taxes' ? taxCards(money, category) : template === 'quality' ? qualityCards() : []
            onCreate(name.trim() || names[template], cards)
          }}
        >
          <Field label="Start with">
            {(id) => (
              <Select id={id} className="w-full" value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="empty">No cards</option>
                {moneyFields.length > 0 && <option value="spending">Spending</option>}
                {moneyFields.length > 0 && <option value="taxes">Taxes</option>}
                <option value="quality">Metadata quality</option>
              </Select>
            )}
          </Field>
          {needsFields && (
            <>
              <Field label="Amounts are in">
                {(id) => <Select id={id} className="w-full" value={money} onChange={(e) => setMoney(e.target.value)}>{moneyFields.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}</Select>}
              </Field>
              <Field label="Categories are in">
                {(id) => (
                  <Select id={id} className="w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {settings.tagSets?.map((s) => <option key={s.name} value={`set:${s.name}`}>{s.name} (tag set)</option>)}
                    {catalog.fields.filter((f) => f.type === 'choice' || f.type === 'tags').map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                  </Select>
                )}
              </Field>
            </>
          )}
          <Field label="Name">{(id) => <Input id={id} className="bg-card" placeholder={names[template]} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Create dashboard</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DashboardPage() {
  const app = useApp()
  const { dashboards, dashboard, saveDashboard, updateSettings, replaceSettings, own, hasFile, filtered, setUrl, settings } = app
  const [editing, setEditing] = useState<{ card: Card; isNew: boolean } | null>(null)
  const [limiting, setLimiting] = useState(false)
  const [dialog, setDialog] = useState<'new' | 'rename' | null>(null)
  const noFilter = useMemo(() => [], [])
  if (!dashboard) return null
  const { cards } = dashboard
  const filter = dashboard.filter ?? noFilter

  const saveCards = (next: Card[], undoText?: string) => saveDashboard({ ...dashboard, cards: next }, undoText)
  const saveAll = (next: Dashboard[], undoText?: string) => updateSettings({ dashboards: next }, undoText)
  const create = (name: string, newCards: Card[], newFilter = dashboard.filter) => {
    const created = { id: newId(), name, cards: newCards, ...(newFilter && { filter: newFilter }) }
    saveAll([...dashboards, created])
    setUrl({ dashboard: created.id })
    setDialog(null)
  }
  const index = dashboards.findIndex((d) => d.id === dashboard.id)
  const moveDashboard = (by: -1 | 1) => {
    const next = [...dashboards]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    saveAll(next)
  }

  let onLeft = true
  const layout = cards.map((card, i) => {
    // A half card with nothing to sit beside takes the whole row.
    const next = cards[i + 1]
    const wide = isWide(card) || (card.width === undefined && onLeft && (!next || isWide(next)))
    onLeft = wide || !onLeft
    return { card, wide }
  })
  const shelf = <RecentShelf />

  return (
    <div className="space-y-5 px-4 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <nav aria-label="Dashboards" className="flex flex-wrap gap-x-5 gap-y-1">
          {dashboards.map((d) => (
            <button key={d.id} type="button" aria-current={d.id === dashboard.id ? 'page' : undefined} onClick={() => setUrl({ dashboard: d.id })} className={cn('text-xl', d.id === dashboard.id ? 'font-semibold' : 'text-muted-foreground hover:text-foreground')}>
              {d.name}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline">Dashboard <ChevronDown /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => setDialog('new')}>New dashboard…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => create(`${dashboard.name} (copy)`, cards)}>Duplicate</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('rename')}>Rename…</DropdownMenuItem>
              {filter.length === 0 && <DropdownMenuItem onSelect={() => setLimiting(true)}>Limit to certain documents…</DropdownMenuItem>}
              {index > 0 && <DropdownMenuItem onSelect={() => moveDashboard(-1)}>Move left</DropdownMenuItem>}
              {index < dashboards.length - 1 && <DropdownMenuItem onSelect={() => moveDashboard(1)}>Move right</DropdownMenuItem>}
              {dashboards.length > 1 && (
                <DropdownMenuItem onSelect={() => { saveAll(dashboards.filter((d) => d.id !== dashboard.id), `Removed “${dashboard.name}”`); setUrl({ dashboard: undefined }, true) }}>
                  Remove
                </DropdownMenuItem>
              )}
              {own.dashboards && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => { const { dashboards: _dropped, ...rest } = own; replaceSettings(rest, 'Dashboards were reset') }}>
                    Reset all to {hasFile ? 'the shared setup' : 'the defaults'}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => setEditing({ isNew: true, card: { id: newId(), kind: 'chart', measure: { agg: 'count' }, groupBy: { field: 'correspondent' }, visual: 'bar' } })}>
            Add card
          </Button>
        </div>
      </div>

      {(filter.length > 0 || limiting) && (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">This dashboard only shows</span>
        <FilterBuilder
          filter={filter}
          docs={filtered}
          addLabel="Add condition"
          onChange={(next) => {
            const { filter: _old, ...rest } = dashboard
            saveDashboard(next.length ? { ...rest, filter: next } : rest)
          }}
        />
      </div>
      )}

      {(settings.display?.recent ?? 'top') === 'top' && shelf}
      {cards.length === 0 && <p>This dashboard has no cards yet. Add the first one.</p>}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {layout.map(({ card, wide }, i) => (
          <CardFrame
            key={card.id}
            card={card}
            wide={wide}
            isFirst={i === 0}
            isLast={i === cards.length - 1}
            dashboardFilter={filter}
            actions={{
              edit: () => setEditing({ card, isNew: false }),
              duplicate: () => saveCards([...cards.slice(0, i + 1), { ...card, id: newId(), title: `${card.title ?? ''} (copy)` }, ...cards.slice(i + 1)]),
              remove: () => saveCards(cards.filter((c) => c.id !== card.id), `Removed “${card.title || 'text'}”`),
              update: (next) => saveCards(cards.map((c) => (c.id === next.id ? next : c))),
              move: (by) => {
                const next = [...cards]
                ;[next[i], next[i + by]] = [next[i + by], next[i]]
                saveCards(next)
              },
              drop: (id) => {
                const from = cards.findIndex((c) => c.id === id)
                if (from < 0 || from === i) return
                const next = cards.filter((c) => c.id !== id)
                next.splice(i, 0, cards[from])
                saveCards(next)
              },
            }}
          />
        ))}
      </div>
      {settings.display?.recent && settings.display.recent !== 'top' && shelf}

      {editing && (
        <CardDialog
          key={editing.card.id}
          card={editing.card}
          isNew={editing.isNew}
          dashboardFilter={filter}
          onClose={() => setEditing(null)}
          onSave={(card) => {
            saveCards(editing.isNew ? [...cards, card] : cards.map((c) => (c.id === card.id ? card : c)))
            setEditing(null)
          }}
        />
      )}
      {dialog === 'new' && <NewDashboardDialog onClose={() => setDialog(null)} onCreate={(name, newCards) => create(name, newCards, undefined)} />}
      {dialog === 'rename' && <RenameDialog name={dashboard.name} onClose={() => setDialog(null)} onRename={(name) => { saveDashboard({ ...dashboard, name }); setDialog(null) }} />}
    </div>
  )
}
