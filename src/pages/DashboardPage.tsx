import { useMemo, useState } from 'react'
import { Ellipsis, Pencil, Plus } from 'lucide-react'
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
import { computeResult, type Conversion, type Note } from '@/core/aggregate'
import { describeClause } from '@/core/filter'
import type { Card, Dashboard, Filter } from '@/core/schema'
import { cardResult } from '@/dashboard/CardBody'
import { CardDialog } from '@/dashboard/CardDialog'
import { CardFrame } from '@/dashboard/CardFrame'
import { layoutCards } from '@/dashboard/layout'
import { SaidAbove, SharedNotes, noteKey } from '@/dashboard/Notes'
import { formatDate } from '@/lib/format'
import { cn, newId } from '@/lib/utils'

/** The newest documents, as the pages themselves. */
function RecentShelf({ editing }: { editing: boolean }) {
  const { onPage, select, settings, updateSettings } = useApp()
  const [field, setField] = useState<'addedDate' | 'modifiedDate'>('addedDate')
  const place = settings.display?.recent ?? 'bottom'
  const recent = useMemo(
    () => onPage.filter((d) => d[field]).sort((a, b) => b[field]!.localeCompare(a[field]!)).slice(0, 12),
    [onPage, field],
  )
  const ids = recent.map((d) => d.id)
  const setPlace = (next: 'top' | 'bottom' | 'hidden') => updateSettings({ display: { ...settings.display, recent: next } }, 'Recent documents were moved')
  if (place === 'hidden') {
    return editing ? <button type="button" className="min-h-6 text-sm font-semibold text-primary hover:underline" onClick={() => setPlace('bottom')}>Show recent documents</button> : null
  }
  if (recent.length === 0) return null
  return (
    <section aria-label="Recent documents">
      <div className="mb-3 flex flex-wrap gap-4">
        {([['addedDate', 'Recently added'], ['modifiedDate', 'Recently changed']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={field === id} onClick={() => setField(id)} className={cn('min-h-6 text-base hover:text-foreground', field === id ? 'font-semibold' : 'text-muted-foreground')}>
            {label}
          </button>
        ))}
        {editing && (
          <span className="ml-auto flex gap-4 text-sm">
            <button type="button" className="min-h-6 text-muted-foreground hover:text-foreground" onClick={() => setPlace(place === 'top' ? 'bottom' : 'top')}>
              Move {place === 'top' ? 'below' : 'above'} the cards
            </button>
            <button type="button" className="min-h-6 text-muted-foreground hover:text-foreground" onClick={() => setPlace('hidden')}>Hide</button>
          </span>
        )}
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

/** What at least two cards would each have to say, said once over everything on the page. */
function useSharedNotes(dashboard: Dashboard | undefined, filter: Filter) {
  const { catalog, settings, all, excluded, textHits, filtered, onPage } = useApp()
  return useMemo(() => {
    const ctx = { catalog, settings, all, excluded, textHits }
    const seen = new Map<string, number>()
    const fields = new Set<string>()
    for (const card of dashboard?.cards ?? []) {
      const { result } = card.ignorePage ? { result: null } : cardResult(card, filter, filtered, ctx)
      if (!result) continue
      const keys = new Set([...result.notes.map((n) => noteKey(n, card.measure?.field)), ...(result.converted ? ['converted'] : [])])
      for (const key of keys) seen.set(key, (seen.get(key) ?? 0) + 1)
      if (card.measure?.field) fields.add(card.measure.field)
    }
    const shared = [...seen].filter(([key, n]) => n > 1 && /^(excluded|converted|without:)/.test(key)).map(([key]) => key)
    const notes: Note[] = []
    const said = new Set<string>()
    let converted: Conversion | undefined
    for (const field of fields) {
      const isMoney = catalog.byRef.get(field)?.type === 'money'
      const result = computeResult(onPage, { id: 'notes', kind: 'number', measure: { agg: 'sum', field }, ...(isMoney && shared.includes('converted') && { currency: 'base' }) }, ctx)
      for (const note of result.notes) {
        const key = noteKey(note, field)
        if (!shared.includes(key) || said.has(key)) continue
        said.add(key)
        notes.push(note)
      }
      if (shared.includes('converted') && result.converted) {
        converted ??= result.converted
        said.add('converted')
      }
    }
    return { notes, converted, said: said as ReadonlySet<string> }
  }, [dashboard, filter, catalog, settings, all, excluded, textHits, filtered, onPage])
}

const NO_FILTER: Filter = []
const NOTHING_SAID: ReadonlySet<string> = new Set()
const SPAN = { 2: '@xl:col-span-3 @5xl:col-span-2', 3: '@xl:col-span-6 @5xl:col-span-3', 6: '@xl:col-span-6' }

export function DashboardPage() {
  const app = useApp()
  const { dashboards, dashboard, saveDashboard, updateSettings, replaceSettings, own, hasFile, filtered, setUrl, settings, catalog } = app
  const [card, setCard] = useState<{ card: Card; isNew: boolean } | null>(null)
  // The dashboard as it was when editing began.
  const [before, setBefore] = useState<Dashboard | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | null>(null)
  const filter = dashboard?.filter ?? NO_FILTER
  const { notes, converted, said } = useSharedNotes(dashboard, filter)
  if (!dashboard) return null
  const { cards } = dashboard
  const editing = before?.id === dashboard.id
  const edit = () => { if (!editing) setBefore(dashboard) }
  const changed = editing && JSON.stringify(before) !== JSON.stringify(dashboard)

  const saveCards = (next: Card[], undoText?: string) => saveDashboard({ ...dashboard, cards: next }, undoText)
  const saveAll = (next: Dashboard[], undoText = 'The dashboards were changed') => updateSettings({ dashboards: next }, undoText)
  const create = (name: string, newCards: Card[], newFilter = dashboard.filter) => {
    const created = { id: newId(), name, cards: newCards, ...(newFilter && { filter: newFilter }) }
    saveAll([...dashboards, created], `Created “${name}”`)
    setUrl({ dashboard: created.id })
    setBefore(created)
    setDialog(null)
  }
  const index = dashboards.findIndex((d) => d.id === dashboard.id)
  const moveDashboard = (by: -1 | 1) => {
    const next = [...dashboards]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    saveAll(next)
  }
  const addCard = () => {
    edit()
    setCard({ isNew: true, card: { id: newId(), kind: 'chart', measure: { agg: 'count' }, groupBy: { field: 'correspondent' }, visual: 'bar' } })
  }

  const shelf = <RecentShelf editing={editing} />
  const frame = (c: Card) => {
    const i = cards.indexOf(c)
    return (
      <SaidAbove key={c.id} value={c.ignorePage ? NOTHING_SAID : said}>
        <CardFrame
          card={c}
          editing={editing}
          isFirst={i === 0}
          isLast={i === cards.length - 1}
          dashboardFilter={filter}
          actions={{
            edit: () => { edit(); setCard({ card: c, isNew: false }) },
            duplicate: () => saveCards([...cards.slice(0, i + 1), { ...c, id: newId(), title: `${c.title ?? ''} (copy)` }, ...cards.slice(i + 1)], 'The card was duplicated'),
            remove: () => saveCards(cards.filter((x) => x.id !== c.id), `Removed “${c.title || 'text'}”`),
            move: (by) => {
              const next = [...cards]
              ;[next[i], next[i + by]] = [next[i + by], next[i]]
              saveCards(next, 'The card was moved')
            },
            drop: (id) => {
              const from = cards.findIndex((x) => x.id === id)
              if (from < 0 || from === i) return
              const next = cards.filter((x) => x.id !== id)
              next.splice(i, 0, cards[from])
              saveCards(next, 'The card was moved')
            },
          }}
        />
      </SaidAbove>
    )
  }

  return (
    <div className="@container max-w-[110rem] space-y-3 px-4 pb-8 sm:px-6">
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <nav aria-label="Dashboards" className="flex min-w-0 flex-1 gap-x-5 overflow-x-auto whitespace-nowrap">
            {dashboards.map((d) => (
              <button key={d.id} type="button" aria-current={d.id === dashboard.id ? 'page' : undefined} onClick={() => setUrl({ dashboard: d.id })} className={cn('text-xl', d.id === dashboard.id ? 'font-semibold' : 'text-muted-foreground hover:text-foreground')}>
                {d.name}
              </button>
            ))}
          </nav>
          {!editing && <Button variant="outline" className="max-sm:hidden" onClick={edit}><Pencil /> Edit dashboard</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More for dashboards"><Ellipsis /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {!editing && <DropdownMenuItem className="sm:hidden" onSelect={edit}>Edit dashboard</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setDialog('new')}>New dashboard…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => create(`${dashboard.name} (copy)`, cards)}>Duplicate</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('rename')}>Rename…</DropdownMenuItem>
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
        </div>

        {editing ? (
          <div role="group" aria-label="Edit dashboard" className="flex flex-wrap items-center gap-2 border-l-[3px] border-l-primary bg-card px-3 py-2 text-sm">
            <span>{filter.length ? 'This dashboard only shows' : 'This dashboard shows all documents.'}</span>
            <FilterBuilder
              filter={filter}
              docs={filtered}
              addLabel="Add condition"
              onChange={(next) => {
                const { filter: _old, ...rest } = dashboard
                saveDashboard(next.length ? { ...rest, filter: next } : rest, 'The filter of the dashboard was changed')
              }}
            />
            <span className="ml-auto flex flex-wrap gap-2">
              <Button variant="outline" onClick={addCard}><Plus /> Add card</Button>
              {changed && <Button variant="outline" onClick={() => { saveDashboard(before, 'Changes were discarded'); setBefore(null) }}>Discard changes</Button>}
              <Button onClick={() => setBefore(null)}>Done</Button>
            </span>
          </div>
        ) : (
          filter.length > 0 && <p className="text-sm text-muted-foreground">Only shows: {filter.map((c) => describeClause(c, catalog)).join('; ')}</p>
        )}
        <SharedNotes notes={notes} converted={converted} />
      </div>

      {settings.display?.recent === 'top' && shelf}
      {cards.length === 0 && <p>This dashboard has no cards yet. <button type="button" className="min-h-6 font-semibold text-primary hover:underline" onClick={addCard}>Add the first one</button></p>}
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-6">
        {layoutCards(cards).map((place) =>
          <div key={place.cards[0].id} className={cn('grid min-w-0 gap-3', SPAN[place.span], place.cards.length > 1 && '@xl:grid-cols-2 @5xl:grid-cols-1')}>
            {place.cards.map(frame)}
          </div>,
        )}
      </div>
      {settings.display?.recent !== 'top' && shelf}

      {card && (
        <CardDialog
          key={card.card.id}
          card={card.card}
          isNew={card.isNew}
          dashboardFilter={filter}
          onClose={() => setCard(null)}
          onSave={(next) => {
            if (card.isNew) saveCards([...cards, next], `Added “${next.title || 'text'}”`)
            else if (JSON.stringify(next) !== JSON.stringify(card.card)) saveCards(cards.map((c) => (c.id === next.id ? next : c)), 'The card was changed')
            setCard(null)
          }}
        />
      )}
      {dialog === 'new' && <NewDashboardDialog onClose={() => setDialog(null)} onCreate={(name, newCards) => create(name, newCards, undefined)} />}
      {dialog === 'rename' && <RenameDialog name={dashboard.name} onClose={() => setDialog(null)} onRename={(name) => { saveDashboard({ ...dashboard, name }, 'The dashboard was renamed'); setDialog(null) }} />}
    </div>
  )
}
