import { useId, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'

/** The browser's own select: accessible, searchable by typing and good on phones. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      {...props}
      className={cn(
        'h-8 max-w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60',
        className,
      )}
    />
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Check({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-baseline gap-2 text-sm">
      <input type="checkbox" className="translate-y-0.5 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

/** A number, or undefined when empty. Keeps what is typed until it makes sense. */
export function NumberInput({ value, onChange, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: number | undefined; onChange: (value: number | undefined) => void }) {
  return (
    <Input
      type="number"
      step="any"
      {...props}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' || Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber)}
      className={cn('w-28 bg-card', props.className)}
    />
  )
}

export interface PickerOption {
  id: string
  label: string
  count?: number
}

/** A searchable list of checkboxes, chosen ones first. */
export function OptionPicker({ label, options, chosen, onChange }: { label: string; options: PickerOption[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState('')
  // Order is fixed when it opens, so rows don't jump away while ticking them.
  const [first] = useState(() => new Set(chosen))
  const listed = useMemo(() => {
    const known = new Set(options.map((o) => o.id))
    const all = [...chosen.filter((id) => !known.has(id)).map((id) => ({ id, label: `${id} (not found)`, count: 0 })), ...options]
    return all.sort(
      (a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || (b.count ?? 0) - (a.count ?? 0) || a.label.localeCompare(b.label),
    )
  }, [options, chosen, first])
  const shown = listed.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="space-y-2">
      {options.length > 8 && (
        <Input type="search" aria-label={`Search ${label}`} placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="bg-card" />
      )}
      <ul aria-label={label} className="max-h-56 overflow-y-auto rounded-md border bg-card p-1">
        {shown.map((o) => (
          <li key={o.id}>
            <label className="flex cursor-pointer items-baseline gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
              <input
                type="checkbox"
                className="translate-y-0.5 accent-primary"
                checked={chosen.includes(o.id)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, o.id] : chosen.filter((id) => id !== o.id))}
              />
              <span className="min-w-0 flex-1 break-words">{o.label}</span>
              {o.count !== undefined && <span className="text-muted-foreground tabular-nums">{formatCount(o.count)}</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-1 text-sm text-muted-foreground">Nothing found</li>}
      </ul>
    </div>
  )
}
