import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { Check, Field, NumberInput, Select } from '@/components/form'
import { FilterBuilder } from '@/components/FilterBuilder'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PreviewProvider, useApp } from '@/context/AppContext'
import { cardDocuments, currenciesOf, defaultMeasureCurrency, isAdditive, isTime, isWide, noneLabel } from '@/core/aggregate'
import { optionLabel, type Catalog } from '@/core/catalog'
import { PERIODS, type Card, type Dimension, type Filter, type Measure, type Period, type Settings } from '@/core/schema'
import { formatCount } from '@/lib/format'
import { CardBody } from './CardBody'

const KINDS: { kind: Card['kind']; label: string }[] = [
  { kind: 'chart', label: 'Chart' },
  { kind: 'number', label: 'Single number' },
  { kind: 'pivot', label: 'Pivot table' },
  { kind: 'compare', label: 'This year against last year' },
  { kind: 'largest', label: 'Largest documents' },
  { kind: 'list', label: 'Document list' },
  { kind: 'calendar', label: 'Activity calendar' },
  { kind: 'attention', label: 'What needs attention' },
  { kind: 'deadlines', label: 'Deadlines' },
  { kind: 'budget', label: 'Budgets' },
  { kind: 'recurring', label: 'Recurring costs' },
  { kind: 'quality', label: 'Metadata quality' },
  { kind: 'text', label: 'Text' },
]
const AGG_LABELS: Record<Measure['agg'], string> = {
  count: 'Number of documents', sum: 'Sum of', average: 'Average of', median: 'Median of', min: 'Smallest', max: 'Largest', filled: 'Documents with a value for',
}
const PERIOD_LABELS: Record<Period, string> = { day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year', monthOfYear: 'Month of the year' }

function dimensionLabel(dim: Dimension, catalog: Catalog) {
  if (dim.field === 'flow') return 'income and expenses'
  const name = dim.field.startsWith('set:') ? dim.field.slice(4) : (catalog.byRef.get(dim.field)?.label ?? 'deleted field')
  return isTime(dim, catalog) ? PERIOD_LABELS[dim.period ?? 'month'].toLowerCase() : name.toLowerCase()
}

function suggestTitle(card: Card, catalog: Catalog): string {
  const { agg, field } = card.measure ?? { agg: 'count' as const }
  const name = catalog.byRef.get(field ?? '')?.label ?? ''
  const flow = card.flow && { income: 'Income', expenses: 'Expenses', net: 'Income less expenses' }[card.flow]
  const what = flow && agg === 'sum' ? flow : agg === 'count' ? 'Documents' : agg === 'sum' ? name : `${AGG_LABELS[agg]} ${name}`
  if (card.kind === 'largest') return `Largest documents by ${name}`
  if (card.kind === 'number') return what
  if (card.kind === 'compare') return `${what}, this year and last year`
  if ((card.kind === 'chart' || card.kind === 'pivot') && card.groupBy) {
    return `${what} by ${dimensionLabel(card.groupBy, catalog)}${card.splitBy ? ` and ${dimensionLabel(card.splitBy, catalog)}` : ''}`
  }
  return KINDS.find((k) => k.kind === card.kind)!.label
}

/** Adds what a kind can't do without, keeping everything else. */
function withNeeds(card: Card, money: string | undefined, catalog: Catalog, category: string): Card {
  const measure: Measure = card.measure ?? { agg: 'count' }
  const moneyMeasure: Measure = measure.field ? measure : { agg: 'sum', field: money }
  switch (card.kind) {
    case 'chart':
      return { ...card, measure, groupBy: card.groupBy ?? { field: 'correspondent' } }
    case 'pivot':
      return { ...card, measure, groupBy: card.groupBy ?? { field: 'correspondent' }, splitBy: card.splitBy ?? { field: 'created', period: 'year' } }
    case 'largest':
    case 'recurring':
      return { ...card, measure: { ...moneyMeasure, agg: 'sum' } }
    case 'budget':
      return { ...card, measure: { ...moneyMeasure, agg: 'sum' }, groupBy: card.groupBy && !isTime(card.groupBy, catalog) ? card.groupBy : { field: category } }
    case 'deadlines':
      return { ...card, dateField: card.dateField ?? catalog.fields.find((f) => f.type === 'date' && f.ref.startsWith('cf:'))?.ref ?? 'created' }
    case 'number':
    case 'compare':
      return { ...card, measure }
    default:
      return card
  }
}

function DimensionInput({ label, value, onChange, settings, catalog, optional, groupsOnly = false }: {
  label: string
  value: Dimension | undefined
  onChange: (dim: Dimension | undefined) => void
  settings: Settings
  catalog: Catalog
  optional?: string
  /** Only what has a fixed list of values. */
  groupsOnly?: boolean
}) {
  const field = value && catalog.byRef.get(value.field)
  const known = !value || field || value.field === 'flow' || settings.tagSets?.some((s) => `set:${s.name}` === value.field)
  return (
    <Field label={label}>
      {(id) => (
        <div className="flex flex-wrap gap-2">
          <Select
            id={id}
            className="flex-1"
            value={value?.field ?? ''}
            onChange={(e) => {
              const ref = e.target.value
              onChange(ref ? { field: ref, ...(catalog.byRef.get(ref)?.type === 'date' && { period: 'month' as const }) } : undefined)
            }}
          >
            {optional && <option value="">{optional}</option>}
            {!known && <option value={value!.field}>Deleted field</option>}
            {settings.tagSets?.map((s) => (
              <option key={s.name} value={`set:${s.name}`}>{s.name} (tag set)</option>
            ))}
            {!groupsOnly && (settings.income || value?.field === 'flow') && <option value="flow">Income and expenses</option>}
            {catalog.fields.filter((f) => !['title', 'fileName'].includes(f.ref) && f.type !== 'link' && (!groupsOnly || f.type === 'choice' || f.type === 'tags')).map((f) => (
              <option key={f.ref} value={f.ref}>{f.type === 'money' ? `${f.label} (ranges or currency)` : f.label}</option>
            ))}
          </Select>
          {field?.type === 'date' && (
            <Select aria-label={`${label}, period`} value={value!.period ?? 'month'} onChange={(e) => onChange({ ...value!, period: e.target.value as Period })}>
              {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABELS[p]}</option>)}
            </Select>
          )}
          {(field?.type === 'money' || field?.type === 'number') && (
            <Input
              key={value!.field}
              aria-label="Ranges start at"
              placeholder="Ranges, e.g. 50, 200"
              className="w-44 bg-card"
              defaultValue={value!.breaks?.join(', ')}
              onChange={(e) => {
                const breaks = e.target.value.split(/[,;\s]+/).filter(Boolean).map(Number).filter(Number.isFinite)
                onChange({ field: value!.field, ...(breaks.length && { breaks }) })
              }}
            />
          )}
        </div>
      )}
    </Field>
  )
}

/** One limit per value, for the values that should have one. */
function BudgetInputs({ draft, set }: { draft: Card; set: (patch: Partial<Card>) => void }) {
  const { catalog, settings } = useApp()
  const ref = draft.groupBy?.field ?? ''
  const tags = settings.tagSets?.find((s) => `set:${s.name}` === ref)?.tags
  const field = catalog.byRef.get(tags ? 'tags' : ref)
  const budgets = draft.budgets ?? []
  const values = tags ?? field?.options.map((o) => o.id) ?? []
  const open = values.filter((v) => !budgets.some((b) => b.value === v))
  const save = (next: typeof budgets) => set({ budgets: next.length ? next : undefined })
  return (
    <>
      <Field label="Per">
        {(id) => (
          <Select id={id} value={draft.compare ?? 'year'} onChange={(e) => set({ compare: e.target.value as Card['compare'] })}>
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </Select>
        )}
      </Field>
      <DimensionInput label="Limits for" value={draft.groupBy} onChange={(groupBy) => set({ groupBy, budgets: undefined })} settings={settings} catalog={catalog} groupsOnly />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">Limits</legend>
        {budgets.map((b, i) => (
          <div key={b.value} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 break-words">{optionLabel(field, b.value)}</span>
            <NumberInput aria-label={`Limit for ${optionLabel(field, b.value)}`} min={0} value={b.amount} onChange={(amount) => amount && amount > 0 && save(budgets.with(i, { ...b, amount }))} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove limit for ${optionLabel(field, b.value)}`} onClick={() => save(budgets.filter((x) => x !== b))}><X /></Button>
          </div>
        ))}
        {open.length > 0 && (
          <Select aria-label="Add a limit" className="w-full" value="" onChange={(e) => save([...budgets, { value: e.target.value, amount: 100 }])}>
            <option value="" disabled>Add a limit for…</option>
            {open.map((v) => <option key={v} value={v}>{optionLabel(field, v)}</option>)}
          </Select>
        )}
      </fieldset>
    </>
  )
}

export function CardDialog({ card, dashboardFilter, isNew, onSave, onClose }: {
  card: Card
  dashboardFilter: Filter
  isNew: boolean
  onSave: (card: Card) => void
  onClose: () => void
}) {
  const app = useApp()
  const { catalog, settings, all, excluded, filtered, textHits, keyFields } = app
  const money = catalog.fields.find((f) => f.type === 'money')?.ref
  // The draft is the stored card itself, so whatever has no input here survives.
  const [draft, setDraft] = useState<Card>(card)
  const [autoTitle, setAutoTitle] = useState(isNew)
  const shown = autoTitle ? { ...draft, title: suggestTitle(draft, catalog) } : draft
  const set = (patch: Partial<Card>) => {
    const next = { ...draft, ...patch }
    // Unset is absent, so that saving without a change changes nothing.
    for (const key of Object.keys(patch) as (keyof Card)[]) if (next[key] === undefined || next[key] === false) delete next[key]
    setDraft(next)
  }

  const ctx = useMemo(() => ({ catalog, settings, all, excluded, textHits }), [catalog, settings, all, excluded, textHits])
  const pool = useMemo(() => cardDocuments({ ...draft, filter: undefined }, filtered, dashboardFilter, ctx), [draft, filtered, dashboardFilter, ctx])
  const docs = useMemo(() => cardDocuments(draft, filtered, dashboardFilter, ctx), [draft, filtered, dashboardFilter, ctx])

  const measure = draft.measure ?? { agg: 'count' as const }
  const measured = catalog.byRef.get(measure.field ?? '')
  const isMoney = measured?.type === 'money' && measure.agg !== 'filled' && measure.agg !== 'count'
  const currencies = isMoney ? currenciesOf(all, measured.ref) : []
  const common = isMoney ? defaultMeasureCurrency(docs, measured.ref) : null
  const measures = ['chart', 'number', 'pivot', 'compare'].includes(draft.kind)
  const groups = draft.kind === 'chart' || draft.kind === 'pivot'
  const time = isTime(draft.groupBy, catalog)
  const additive = isAdditive(measure)
  const dates = catalog.fields.filter((f) => f.type === 'date')

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-4 overflow-hidden sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="text-lg">{isNew ? 'Add card' : 'Edit card'}</DialogTitle>
          <DialogDescription className="sr-only">Settings of the card, with a live preview</DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            onSave(shown)
          }}
        >
          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto md:grid-cols-[22rem_minmax(0,1fr)] md:overflow-hidden">
            <div className="space-y-4 px-1 pb-2 md:overflow-y-auto">
              <Field label="Kind">
                {(id) => (
                  <Select id={id} className="w-full" value={draft.kind} onChange={(e) => setDraft(withNeeds({ ...draft, kind: e.target.value as Card["kind"] }, money, catalog, keyFields.category ?? 'correspondent'))}>
                    {KINDS.filter((k) => money || !['largest', 'recurring', 'budget'].includes(k.kind)).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                  </Select>
                )}
              </Field>

              {measures && (
                <Field label="Measure">
                  {(id) => (
                    <div className="flex flex-wrap gap-2">
                      <Select
                        id={id}
                        value={measure.agg}
                        onChange={(e) => {
                          const agg = e.target.value as Measure['agg']
                          const field = measure.field ?? money ?? catalog.fields.find((f) => f.type === 'number')?.ref
                          set({ measure: agg === 'count' ? { agg } : { agg, field }, ...(agg === 'count' && { currency: undefined }) })
                        }}
                      >
                        {Object.entries(AGG_LABELS).map(([agg, label]) => <option key={agg} value={agg}>{label}</option>)}
                      </Select>
                      {measure.agg !== 'count' && (
                        <Select aria-label="Measured field" value={measure.field ?? ''} onChange={(e) => set({ measure: { ...measure, field: e.target.value }, currency: undefined })}>
                          {!measured && <option value={measure.field ?? ''}>Deleted field</option>}
                          {catalog.fields.filter((f) => measure.agg === 'filled' || f.type === 'money' || f.type === 'number').map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                        </Select>
                      )}
                    </div>
                  )}
                </Field>
              )}
              {['largest', 'recurring', 'budget'].includes(draft.kind) && (
                <Field label="Amount">
                  {(id) => (
                    <Select id={id} value={measure.field ?? ''} onChange={(e) => set({ measure: { agg: 'sum', field: e.target.value }, currency: undefined })}>
                      {!measured && <option value={measure.field ?? ''}>Deleted field</option>}
                      {catalog.fields.filter((f) => f.type === 'money' || (f.type === 'number' && draft.kind === 'largest')).map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                    </Select>
                  )}
                </Field>
              )}

              {isMoney && draft.kind !== 'recurring' && (
                <Field label="Currency" hint={!settings.baseCurrency && currencies.length > 1 ? 'Set a base currency in the settings to convert between them.' : undefined}>
                  {(id) => (
                    <Select id={id} value={draft.currency ?? ''} onChange={(e) => set({ currency: e.target.value || undefined })}>
                      <option value="">Most common{common ? ` (${common})` : ''}</option>
                      {[...new Set([...currencies, ...(draft.currency && !['each', 'base'].includes(draft.currency) ? [draft.currency] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
                      <option value="each">Each one separately</option>
                      {(settings.baseCurrency || draft.currency === 'base') && <option value="base">Converted to {settings.baseCurrency ?? 'the base currency'}</option>}
                    </Select>
                  )}
                </Field>
              )}

              {(measures || draft.kind === 'largest') && isMoney && (settings.income || draft.flow) && (
                <Field label="Income and expenses">
                  {(id) => (
                    <Select id={id} value={draft.flow ?? ''} onChange={(e) => set({ flow: (e.target.value || undefined) as Card['flow'] })}>
                      <option value="">All together</option>
                      <option value="income">Only income</option>
                      <option value="expenses">Only expenses</option>
                      {measure.agg === 'sum' && draft.kind !== 'largest' && <option value="net">Income less expenses</option>}
                    </Select>
                  )}
                </Field>
              )}

              {draft.kind === 'budget' && <BudgetInputs draft={draft} set={set} />}
              {draft.kind === 'deadlines' && (
                <>
                  <Field label="Date">
                    {(id) => <Select id={id} value={draft.dateField ?? ''} onChange={(e) => set({ dateField: e.target.value })}>{dates.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}</Select>}
                  </Field>
                  <Field label="Notice period">
                    {(id) => (
                      <div className="flex flex-wrap gap-2">
                        <Select id={id} value={draft.noticeField ?? ''} onChange={(e) => set({ noticeField: e.target.value || undefined, ...(!e.target.value && { noticeUnit: undefined }) })}>
                          <option value="">None</option>
                          {catalog.fields.filter((f) => f.type === 'number' && f.ref.startsWith('cf:')).map((f) => <option key={f.ref} value={f.ref}>As in {f.label}</option>)}
                        </Select>
                        {draft.noticeField && (
                          <Select aria-label="Unit of the notice period" value={draft.noticeUnit ?? 'months'} onChange={(e) => set({ noticeUnit: e.target.value as Card['noticeUnit'] })}>
                            {['days', 'weeks', 'months'].map((u) => <option key={u} value={u}>in {u}</option>)}
                          </Select>
                        )}
                      </div>
                    )}
                  </Field>
                </>
              )}

              {groups && (
                <>
                  <DimensionInput label={draft.kind === 'pivot' ? 'Rows' : 'Group by'} value={draft.groupBy} onChange={(groupBy) => set({ groupBy })} settings={settings} catalog={catalog} />
                  <DimensionInput label={draft.kind === 'pivot' ? 'Columns' : 'Split by'} value={draft.splitBy} onChange={(splitBy) => set({ splitBy })} settings={settings} catalog={catalog} optional="Nothing" />
                </>
              )}
              {draft.kind === 'compare' && (
                <DimensionInput label="Compare by" value={draft.groupBy} onChange={(groupBy) => set({ groupBy })} settings={settings} catalog={catalog} optional="Month" />
              )}

              {draft.kind === 'chart' && (
                <Field label="Show as" hint={time ? undefined : 'Lines need a date to group by.'}>
                  {(id) => (
                    <Select id={id} value={draft.visual ?? 'bar'} onChange={(e) => set({ visual: e.target.value as Card['visual'] })}>
                      <option value="bar">Bars</option>
                      {(time || draft.visual === 'line') && <option value="line">Line</option>}
                      {((time && additive) || draft.visual === 'area') && <option value="area">Area</option>}
                      {((!time && !draft.splitBy && additive) || draft.visual === 'pie') && <option value="pie">Pie</option>}
                    </Select>
                  )}
                </Field>
              )}

              {(['number', 'compare', 'calendar'].includes(draft.kind)) && (
                <Field label="Date">
                  {(id) => (
                    <Select id={id} value={draft.dateField ?? (draft.kind === 'calendar' ? 'added' : 'created')} onChange={(e) => set({ dateField: e.target.value })}>
                      {dates.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                    </Select>
                  )}
                </Field>
              )}
              {draft.kind === 'number' && (
                <Field label="Period">
                  {(id) => (
                    <Select id={id} value={draft.compare ?? ''} onChange={(e) => set({ compare: (e.target.value || undefined) as Card['compare'] })}>
                      <option value="">All documents</option>
                      <option value="month">This month, against last month</option>
                      <option value="quarter">This quarter, against last quarter</option>
                      <option value="year">This year, against last year</option>
                    </Select>
                  )}
                </Field>
              )}
              {draft.kind === 'list' && (
                <Field label="Sort by">
                  {(id) => (
                    <div className="flex gap-2">
                      <Select id={id} value={draft.sortField ?? 'created'} onChange={(e) => set({ sortField: e.target.value })}>
                        {catalog.fields.filter((f) => ['date', 'money', 'number'].includes(f.type)).map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                      </Select>
                      <Select aria-label="Order" value={draft.ascending ? 'up' : 'down'} onChange={(e) => set({ ascending: e.target.value === 'up' })}>
                        <option value="down">Latest or largest first</option>
                        <option value="up">Earliest or smallest first</option>
                      </Select>
                    </div>
                  )}
                </Field>
              )}
              {draft.kind === 'text' && (
                <Field label="Text">
                  {(id) => <textarea id={id} rows={5} className="w-full rounded-lg border border-input bg-card p-2 text-sm" value={draft.text ?? ''} onChange={(e) => set({ text: e.target.value })} />}
                </Field>
              )}

              {!['text'].includes(draft.kind) && (
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-sm font-semibold">Only documents where</legend>
                  <FilterBuilder filter={draft.filter ?? []} docs={pool} onChange={(filter) => set({ filter: filter.length ? filter : undefined })} addLabel="Add condition" />
                  {(settings.views?.length || draft.view) && (
                    <Select aria-label="Saved view" value={draft.view ?? ''} onChange={(e) => set({ view: e.target.value || undefined })}>
                      <option value="">Not based on a saved view</option>
                      {draft.view && !settings.views?.some((v) => v.id === draft.view) && <option value={draft.view}>Deleted view</option>}
                      {settings.views?.map((v) => <option key={v.id} value={v.id}>From view: {v.name}</option>)}
                    </Select>
                  )}
                  <Check label="Ignore the filters of the page and dashboard" checked={draft.ignorePage ?? false} onChange={(ignorePage) => set({ ignorePage })} />
                </fieldset>
              )}

              {['chart', 'largest', 'list', 'deadlines'].includes(draft.kind) && !(draft.kind === 'chart' && time) && (
                <Field label="How many">
                  {(id) => <NumberInput id={id} min={1} step={1} placeholder="10" value={draft.limit} onChange={(n) => set({ limit: n && n >= 1 ? Math.round(n) : undefined })} />}
                </Field>
              )}
              {groups && (
                <div className="space-y-1.5">
                  {!time && (
                    <Field label="Order">
                      {(id) => (
                        <Select id={id} value={draft.sort ?? ''} onChange={(e) => set({ sort: (e.target.value || undefined) as Card['sort'] })}>
                          {draft.groupBy?.field.startsWith('set:') ? <><option value="">As in the tag set</option><option value="value">By size</option></> : <option value="">By size</option>}
                          <option value="label">By name</option>
                        </Select>
                      )}
                    </Field>
                  )}
                  {!time && draft.kind === 'chart' && <Check label="Leave out “Other”" checked={draft.hideOther ?? false} onChange={(hideOther) => set({ hideOther })} />}
                  <Check label={`Leave out “${draft.groupBy ? noneLabel(draft.groupBy, catalog) : 'No value'}”`} checked={draft.hideNone ?? false} onChange={(hideNone) => set({ hideNone })} />
                  {additive && <Check label="Show shares of the total" checked={draft.share ?? false} onChange={(share) => set({ share })} />}
                  {additive && time && <Check label="Add up over time" checked={draft.running ?? false} onChange={(running) => set({ running })} />}
                </div>
              )}
              {draft.kind === 'chart' && <Check label="Show as a table" checked={draft.asTable ?? false} onChange={(asTable) => set({ asTable })} />}
              {((draft.kind === 'chart' && draft.visual !== 'pie') || draft.kind === 'compare') && !draft.asTable && (
                <Check label="Cut off single bars that dwarf all others" checked={draft.capAxis ?? false} onChange={(capAxis) => set({ capAxis })} />
              )}
              {measures && ['count', 'filled'].includes(measure.agg) && (excluded.size > 0 || draft.skipExcluded) && (
                <Check label="Leave out documents that totals leave out" checked={draft.skipExcluded ?? false} onChange={(skipExcluded) => set({ skipExcluded })} />
              )}
              {!['text', 'quality', 'recurring'].includes(draft.kind) && (
                <Field label="Text when nothing matches">
                  {(id) => <Input id={id} className="bg-card" placeholder="For example: Nothing overdue" value={draft.emptyText ?? ''} onChange={(e) => set({ emptyText: e.target.value || undefined })} />}
                </Field>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Width">
                  {(id) => (
                    <Select id={id} className="w-full" value={isWide(draft) ? 'full' : (draft.width ?? 'half')} onChange={(e) => set({ width: e.target.value as Card['width'] })}>
                      <option value="third">A third</option>
                      <option value="half">Half</option>
                      <option value="full">Full</option>
                    </Select>
                  )}
                </Field>
                {(draft.kind === 'chart' || draft.kind === 'compare') && (
                  <Field label="Height">
                    {(id) => (
                      <Select id={id} className="w-full" value={draft.height ?? ''} onChange={(e) => set({ height: (e.target.value || undefined) as Card['height'] })}>
                        <option value="">Fitting</option>
                        <option value="small">Small</option>
                        <option value="medium">Medium</option>
                        <option value="large">Large</option>
                      </Select>
                    )}
                  </Field>
                )}
              </div>
              <Field label="Title">
                {(id) => (
                  <Input
                    id={id}
                    className="bg-card"
                    value={shown.title ?? ''}
                    onChange={(e) => {
                      setAutoTitle(false)
                      setDraft({ ...draft, title: e.target.value })
                    }}
                  />
                )}
              </Field>
            </div>
            <section aria-label="Preview" className="min-w-0 rounded-lg border p-4 md:overflow-y-auto">
              <h3 className="mb-1 text-lg leading-tight font-semibold">{shown.title}</h3>
              {draft.kind !== 'text' && <p className="mb-3 text-sm text-muted-foreground">Based on {formatCount(docs.length)} {docs.length === 1 ? 'document' : 'documents'}</p>}
              <PreviewProvider><CardBody card={shown} dashboardFilter={dashboardFilter} /></PreviewProvider>
            </section>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">{isNew ? 'Add card' : 'Save changes'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
