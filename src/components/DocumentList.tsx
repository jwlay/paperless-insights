import { useApp } from '@/context/AppContext'
import type { Entry } from '@/core/totals'
import { formatDate } from '@/lib/format'

/** Documents as a plain list; choosing one opens its details. */
export function DocumentList({ entries, format, date = 'createdDate', limit }: {
  entries: Entry[]
  format?: (value: number) => string
  date?: 'createdDate' | 'addedDate'
  limit?: number
}) {
  const { select } = useApp()
  const shown = limit ? entries.slice(0, limit) : entries
  const ids = shown.map((e) => e.doc.id)
  return (
    <ul className="divide-y">
      {shown.map(({ doc, value }, i) => (
        <li key={`${doc.id}-${i}`}>
          <button type="button" onClick={() => select(doc.id, ids)} className="flex w-full items-baseline gap-3 py-2 text-left hover:text-primary">
            <span className="min-w-0 flex-1">
              <span className="block break-words font-semibold">{doc.title}</span>
              <span className="block text-sm text-muted-foreground">
                {[formatDate(doc[date]), doc.correspondent].filter(Boolean).join(', ')}
              </span>
            </span>
            {format && <span className="shrink-0 tabular-nums">{format(value)}</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

