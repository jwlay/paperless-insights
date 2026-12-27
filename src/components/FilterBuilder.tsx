import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import { NumberInput, OptionPicker, Select } from '@/components/form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context/AppContext'
import { currenciesOf } from '@/core/aggregate'
import { idsOf, type Field } from '@/core/catalog'
import { OPS, RELATIVE_LABELS, describeClause, finishedClause } from '@/core/filter'
import { RELATIVE_PERIODS, type Clause, type Condition, type Filter } from '@/core/schema'
import type { NormalizedDocument } from '@/models/document'
import { cn } from '@/lib/utils'

const conditionsOf = (clause: Clause): Condition[] => ('any' in clause ? clause.any : [clause])
const toClause = (conditions: Condition[]): Clause => (conditions.length === 1 ? conditions[0] : { any: conditions })

function freshCondition(field: Field): Condition {
  const op = OPS[field.type][0].op
  return {
    field: field.ref,
    op,
    ...(op === 'anyOf' && { values: [] }),
    ...(op === 'relative' && { period: 'thisYear' as const }),
  }
}

function ConditionEditor({ condition, onChange, docs }: { condition: Condition; onChange: (c: Condition) => void; docs: NormalizedDocument[] }) {
  const { catalog, settings } = useApp()
  const field = catalog.byRef.get(condition.field)
  const chosen = condition.values
  const options = useMemo(() => {
    if (!field?.options.length) return []
    const counts = new Map<string, number>()
    const hidden = new Set(field.type === 'tags' ? settings.hiddenTags : [])
    for (const doc of docs) for (const id of idsOf(doc, field.ref)) counts.set(id, (counts.get(id) ?? 0) + 1)
    // Chosen earlier or typed into a link, a hidden tag still has to be removable.
    return field.options.filter((o) => !hidden.has(o.id) || chosen?.includes(o.id)).map((o) => ({ ...o, count: counts.get(o.id) ?? 0 }))
  }, [field, docs, settings.hiddenTags, chosen])
  const set = (patch: Partial<Condition>) => onChange({ ...condition, ...patch })
  const currencies = field?.type === 'money' ? currenciesOf(docs, field.ref) : []

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Select
          aria-label="Field"
          className="flex-1"
          value={condition.field}
          onChange={(e) => onChange(freshCondition(catalog.byRef.get(e.target.value)!))}
        >
          {!field && <option value={condition.field}>Field no longer exists</option>}
          {catalog.fields.map((f) => (
            <option key={f.ref} value={f.ref}>
              {f.label}
            </option>
          ))}
        </Select>
        {field && (
          <Select
            aria-label="Condition"
            value={condition.op}
            onChange={(e) => {
              const op = e.target.value as Condition['op']
              const keepsValues = ['anyOf', 'allOf', 'noneOf'].includes(op)
              onChange({
                field: condition.field,
                op,
                ...(keepsValues && { values: condition.values ?? [] }),
                ...(op === 'relative' && { period: condition.period ?? 'thisYear' }),
                ...(condition.currency && { currency: condition.currency }),
              })
            }}
          >
            {OPS[field.type].map(({ op, label }) => (
              <option key={op} value={op}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </div>

      {condition.values && field && (
        <OptionPicker key={field.ref} label={field.label} options={options} chosen={condition.values} onChange={(values) => set({ values })} />
      )}
      {condition.op === 'relative' && (
        <Select aria-label="Period" value={condition.period} onChange={(e) => set({ period: e.target.value as Condition['period'] })}>
          {RELATIVE_PERIODS.map((p) => (
            <option key={p} value={p}>
              {RELATIVE_LABELS[p]}
            </option>
          ))}
        </Select>
      )}
      {condition.op === 'between' && field?.type === 'date' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Input type="date" aria-label="From" className="w-36 bg-card" value={condition.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} />
          and
          <Input type="date" aria-label="To" className="w-36 bg-card" value={condition.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} />
        </div>
      )}
      {condition.op === 'between' && field?.type !== 'date' && (
        <div className="flex items-center gap-2 text-sm">
          <NumberInput aria-label="Lowest" value={condition.min} onChange={(min) => set({ min })} />
          and
          <NumberInput aria-label="Highest" value={condition.max} onChange={(max) => set({ max })} />
        </div>
      )}
      {['greater', 'less', 'equal'].includes(condition.op) && (
        <NumberInput aria-label="Amount" value={condition.value} onChange={(value) => set({ value })} />
      )}
      {currencies.length > 1 && !['empty', 'set'].includes(condition.op) && (
        <Select aria-label="Currency" value={condition.currency ?? ''} onChange={(e) => set({ currency: e.target.value || undefined })}>
          <option value="">In any currency</option>
          {currencies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      )}
      {['contains', 'notContains'].includes(condition.op) && (
        <Input aria-label="Text" className="bg-card" value={condition.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
      )}
    </div>
  )
}

function ClauseEditor({ clause, onChange, docs }: { clause: Clause; onChange: (c: Clause) => void; docs: NormalizedDocument[] }) {
  const { catalog } = useApp()
  const conditions = conditionsOf(clause)
  return (
    <div className="space-y-3">
      {conditions.map((condition, i) => (
        <div key={i} className={cn('space-y-2', i > 0 && 'border-t pt-3')}>
          {i > 0 && (
            <div className="flex items-center justify-between text-sm font-semibold">
              or
              <button type="button" className="font-semibold text-primary hover:underline" onClick={() => onChange(toClause(conditions.filter((_, n) => n !== i)))}>
                Remove
              </button>
            </div>
          )}
          <ConditionEditor docs={docs} condition={condition} onChange={(next) => onChange(toClause(conditions.map((c, n) => (n === i ? next : c))))} />
        </div>
      ))}
      <button
        type="button"
        className="text-sm font-semibold text-primary hover:underline"
        onClick={() => onChange(toClause([...conditions, freshCondition(catalog.byRef.get(conditions.at(-1)!.field) ?? catalog.fields[0])]))}
      >
        Or something else
      </button>
    </div>
  )
}

const POPOVER = 'z-50 max-h-(--radix-popover-content-available-height) w-88 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg'

/**
 * One removable label per condition, each opening its editor, and a way to add
 * more. Only finished conditions are passed on, so choosing never empties the page.
 */
export function FilterBuilder({ filter, onChange, docs, addLabel = 'Add filter', slim = false }: { slim?: boolean; filter: Filter; onChange: (filter: Filter) => void; docs: NormalizedDocument[]; addLabel?: string }) {
  const { catalog } = useApp()
  const [draft, setDraft] = useState<{ index: number; clause: Clause } | null>(null)
  const shown = draft ? filter.toSpliced(draft.index, 1, draft.clause) : filter

  function edit(index: number, clause: Clause) {
    setDraft({ index, clause })
    const finished = finishedClause(clause)
    if (finished) onChange(filter.toSpliced(index, 1, finished))
  }
  function close() {
    // Emptied while editing means it isn't wanted any more.
    if (draft && draft.index < filter.length && !finishedClause(draft.clause)) onChange(filter.toSpliced(draft.index, 1))
    setDraft(null)
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-2', slim && 'max-sm:contents')}>
      {shown.map((clause, i) => {
        const text = describeClause(clause, catalog)
        return (
          <Popover.Root key={i} modal open={draft?.index === i} onOpenChange={(open) => (open ? setDraft({ index: i, clause }) : close())}>
            <span className={cn('inline-flex max-w-full items-center rounded-lg border border-primary/40 bg-accent text-sm', slim && 'max-sm:order-1')}>
              <Popover.Trigger className="min-w-0 truncate rounded-l-lg py-1 pl-2.5 text-left hover:underline">{text}</Popover.Trigger>
              <button
                type="button"
                aria-label={`Remove filter ${text}`}
                className="rounded-r-lg p-1.5 hover:text-destructive"
                onClick={() => {
                  setDraft(null)
                  onChange(filter.filter((_, n) => n !== i))
                }}
              >
                <X className="size-3.5" />
              </button>
            </span>
            <Popover.Portal>
              <Popover.Content align="start" sideOffset={6} collisionPadding={12} className={POPOVER} aria-label="Edit filter">
                <ClauseEditor docs={docs} clause={clause} onChange={(next) => edit(i, next)} />
                <Button type="button" className="mt-3 w-full" onClick={close}>Done</Button>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )
      })}
      <Button type="button" variant="outline" onClick={() => edit(filter.length, freshCondition(catalog.fields[0]))}>
        <Plus />
        <span className={cn(slim && 'max-sm:sr-only')}>{addLabel}</span>
      </Button>
    </div>
  )
}
