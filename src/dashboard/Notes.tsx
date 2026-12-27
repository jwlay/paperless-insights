import { Info } from 'lucide-react'
import { Popover } from 'radix-ui'
import { createContext, useContext } from 'react'
import { useApp } from '@/context/AppContext'
import type { Conversion, Note } from '@/core/aggregate'
import type { Rate } from '@/core/totals'
import { formatCount } from '@/lib/format'

/** What the line at the top of the dashboard already says, so that cards needn't. */
export const SaidAbove = createContext<ReadonlySet<string>>(new Set())
export const noteKey = (note: Note, field?: string) => (note.kind === 'without' ? `without:${field}` : note.kind)

const link = 'min-h-6 text-left underline underline-offset-2 hover:text-foreground'

export function NoteText({ note }: { note: Note }) {
  const { setDrill } = useApp()
  return note.entries ? (
    <button type="button" className={link} onClick={() => setDrill({ title: note.text, entries: note.entries! })}>{note.text}</button>
  ) : (
    <span>{note.text}</span>
  )
}

function Rates({ converted }: { converted: Conversion }) {
  const byCurrency = new Map<string, Rate[]>()
  for (const r of converted.rates) byCurrency.set(r.currency, [...(byCurrency.get(r.currency) ?? []), r])
  return (
    <>
      {[...byCurrency].map(([currency, rates]) => (
        <table key={currency} className="w-full">
          <caption className="text-left font-semibold">1 {currency} in {converted.base}</caption>
          <tbody>{rates.map((r) => <tr key={r.period ?? ''}><td>{r.period ?? 'any time'}</td><td className="text-right tabular-nums">{r.rate}</td></tr>)}</tbody>
        </table>
      ))}
    </>
  )
}

const monthsText = (c: Conversion) => {
  const count = c.fallback.reduce((n, f) => n + f.months.length, 0)
  return `${formatCount(count)} ${count === 1 ? 'month uses' : 'months use'} a general exchange rate`
}

/** A small sign that holds everything a number leaves out or assumes. */
export function NotesSign({ notes, converted, text }: { notes: Note[]; converted?: Conversion; text?: string }) {
  const { settings } = useApp()
  const source = settings.ratesSource
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={text ? undefined : 'What this includes'} className="inline-flex min-h-6 min-w-6 items-center gap-1 rounded underline-offset-2 hover:text-foreground hover:underline">
        <Info aria-hidden="true" className="size-4" />
        {text}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} collisionPadding={12} aria-label="What this includes" className="z-50 max-h-[min(24rem,var(--radix-popover-content-available-height))] w-72 space-y-2 overflow-y-auto rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg">
          {notes.map((note) => <div key={note.text}><NoteText note={note} /></div>)}
          {converted && (
            <>
              <p>Converted to {converted.base}{source && `, with rates from ${source.name} loaded on ${source.date}`}.</p>
              {converted.fallback.map((f) => <p key={f.currency}>No monthly rate for {f.currency} in {f.months.join(', ')}, so a more general one was used.</p>)}
              <Rates converted={converted} />
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Below a number: what is special to it in words, everything else behind the sign. */
export function Notes({ notes, converted, field }: { notes: Note[]; converted?: Conversion; field?: string }) {
  const above = useContext(SaidAbove)
  if (notes.length === 0 && !converted) return null
  const own = notes.filter((n) => !above.has(noteKey(n, field)))
  const saysConversion = converted && !above.has('converted')
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
      <NotesSign notes={notes} converted={converted} text={saysConversion ? `Converted to ${converted.base}` : undefined} />
      {saysConversion && converted.fallback.length > 0 && <span>{monthsText(converted)}</span>}
      {own.map((note) => <NoteText key={note.text} note={note} />)}
    </div>
  )
}

/** Said once for the whole dashboard. */
export function SharedNotes({ notes, converted }: { notes: Note[]; converted?: Conversion }) {
  if (notes.length === 0 && !converted) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
      {converted && <NotesSign notes={[]} converted={converted} text={`Converted to ${converted.base}`} />}
      {converted && converted.fallback.length > 0 && <span>{monthsText(converted)}</span>}
      {notes.map((note) => <NoteText key={note.text} note={note} />)}
    </div>
  )
}
