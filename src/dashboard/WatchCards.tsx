import { useMemo, type ReactNode } from 'react'
import { CalendarPlus } from 'lucide-react'
import { Select } from '@/components/form'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context/AppContext'
import { findAttention, findDeadlines, toCalendar } from '@/core/attention'
import { computeBudget } from '@/core/budget'
import { download } from '@/core/csv'
import { findRecurring, hintDocs, missingPeriods, missingText, plain, type Decision, type Recurring } from '@/core/quality'
import { INTERVALS, type Card } from '@/core/schema'
import { formatCount, formatDate, formatMoney, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { NormalizedDocument } from '@/models/document'
import { Notes } from './Notes'

const FIRST = 3
const link = 'min-h-6 text-left underline underline-offset-2 hover:text-primary'
const action = 'min-h-6 shrink-0 font-semibold text-primary hover:underline'

/** Everything that may need someone, in one place. */
export function AttentionBody({ card, docs }: { card: Card; docs: NormalizedDocument[] }) {
  const { all, attention, settings, catalog, settled, dismiss, select, setDrill, openReview } = useApp()
  const groups = useMemo(
    () => (docs.length === all.length ? attention : findAttention(docs, settings, catalog, settled)),
    [docs, all, attention, settings, catalog, settled],
  )
  if (groups.length === 0) return <p>{card.emptyText || 'Nothing needs attention'}</p>
  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
      {groups.map(({ kind, label, items }) => {
        const listed = hintDocs(items)
        const ids = listed.map((d) => d.id)
        return (
          <section key={kind} className="min-w-0 text-sm">
            <div className="flex min-h-8 items-center gap-2 border-b">
              <h3 className={cn('font-semibold', kind === 'overdue' && 'text-destructive')}>{label}</h3>
              <span className="tabular-nums">{formatCount(items.length)}</span>
              <span className="ml-auto flex gap-4">
                {kind === 'inbox' && <button type="button" className={action} onClick={() => openReview(ids[0])}>Review</button>}
                {items.length > FIRST && <button type="button" className={action} onClick={() => setDrill({ title: label, entries: plain(listed) })}>Show all</button>}
              </span>
            </div>
            <ul className="divide-y">
              {items.slice(0, FIRST).map((item) => (
                <li key={item.key} className="flex items-start gap-3 py-1.5">
                  <div className="min-w-0 flex-1">
                    {item.docs.slice(0, 3).map((d) => (
                      <button key={d.id} type="button" className="block min-h-6 w-full truncate text-left hover:text-primary hover:underline" onClick={() => select(d.id, item.docs.length > 1 ? item.docs.map((x) => x.id) : ids)}>{d.title}</button>
                    ))}
                    {item.text && <p className="text-muted-foreground">{item.text}</p>}
                  </div>
                  {kind !== 'inbox' && <button type="button" className={action} aria-label={`This is fine: ${item.text ?? item.docs[0]?.title}`} onClick={() => dismiss(item.key)}>This is fine</button>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/** The last days to act, soonest first, with a way into any calendar. */
export function DeadlinesBody({ card, docs, empty }: { card: Card; docs: NormalizedDocument[]; empty: ReactNode }) {
  const { select } = useApp()
  const deadlines = useMemo(() => findDeadlines(docs, card), [docs, card])
  if (deadlines.length === 0) return docs.length ? <p>{card.emptyText || 'No date lies ahead'}</p> : empty
  const shown = deadlines.slice(0, card.limit ?? 10)
  const ids = shown.map((d) => d.doc.id)
  const label = { past: 'Date has passed', soon: 'Within 30 days', later: '' }
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="py-1.5 pr-3 font-semibold">{card.noticeField ? 'Give notice by' : 'Date'}</th>
              <th scope="col" className="pr-3 font-semibold">Document</th>
              {card.noticeField && <th scope="col" className="font-semibold">Ends</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((d) => (
              <tr key={d.doc.id} className="border-b align-top">
                <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">
                  {formatDate(d.day)}
                  {label[d.state] && <span className={cn('block font-semibold', d.state === 'past' && 'text-destructive')}>{d.state === 'soon' && <span aria-hidden="true" className="mr-1.5 inline-block size-2 rounded-full bg-flag" />}{label[d.state]}</span>}
                </td>
                <td className="py-1 pr-3"><button type="button" className={link} onClick={() => select(d.doc.id, ids)}>{d.doc.title}</button></td>
                {card.noticeField && <td className="py-1.5 whitespace-nowrap tabular-nums">{formatDate(d.ends)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
        <Button
          variant="outline"
          onClick={() =>
            download(
              `${card.title || 'Deadlines'}.ics`,
              toCalendar(deadlines.map((d) => ({ id: `${d.doc.id}-${card.dateField}`, day: d.day, title: `${card.noticeField ? 'Give notice: ' : ''}${d.doc.title}`, url: d.doc.paperlessUrl }))),
              'text/calendar;charset=utf-8',
            )
          }
        >
          <CalendarPlus /> Calendar file
        </Button>
        {deadlines.length > shown.length && <span className="text-muted-foreground">{formatCount(deadlines.length - shown.length)} later ones not shown, but in the calendar file</span>}
      </div>
    </>
  )
}

export function BudgetBody({ card, docs, onEdit }: { card: Card; docs: NormalizedDocument[]; onEdit?: () => void }) {
  const { catalog, settings, all, excluded, setDrill } = useApp()
  const { lines, currency, notes, result, period, passed } = useMemo(() => computeBudget(docs, card, { catalog, settings, all, excluded }), [docs, card, catalog, settings, all, excluded])
  if (lines.length === 0) {
    return <p className="text-sm">No limits yet. {onEdit && <button type="button" className={action} onClick={onEdit}>Set limits</button>}</p>
  }
  return (
    <>
      <p className="mb-2 text-sm text-muted-foreground">{formatPercent(1 - passed)} of this {period} left</p>
      <ul className="space-y-3 text-sm">
        {lines.map((line) => {
          const share = line.spent / line.limit
          const state = share > 1 ? 'Over the limit' : share > passed ? 'Ahead of time' : ''
          return (
            <li key={line.value}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="font-semibold">{line.label}</span>
                <button type="button" className={cn(link, 'tabular-nums')} onClick={() => setDrill({ title: `${card.title ?? 'Budget'}: ${line.label}`, entries: line.entries, unit: { field: card.measure!.field!, currency, base: !!result.converted } })}>
                  {formatMoney(line.spent, currency)} of {formatMoney(line.limit, null)}, {formatPercent(share)}
                </button>
              </div>
              <div className="relative mt-1 h-2.5 bg-muted" aria-hidden="true">
                <div className={cn('h-full', share > 1 ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }} />
                {/* Where spending evenly would be by today. */}
                <div className="absolute inset-y-[-3px] w-0.5 bg-foreground" style={{ left: `${passed * 100}%` }} />
              </div>
              {state && <span className={share > 1 ? 'font-semibold text-destructive' : ''}>{state}</span>}
            </li>
          )
        })}
      </ul>
      <Notes notes={notes} converted={result.converted} field={card.measure?.field} />
    </>
  )
}

const EVERY = { weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year' }

function DecisionSelect({ r }: { r: Recurring }) {
  const { settings, updateSettings } = useApp()
  const decide = (choice: string) => {
    const others = (settings.recurring ?? []).filter((d) => d !== r.decision)
    const interval = INTERVALS.find((i) => i === choice)
    const status = interval ? 'confirmed' : (choice as Decision['status'])
    const next: Decision = { correspondent: r.correspondentId, ...(r.currency && { currency: r.currency }), amount: r.amount, status, ...(interval && { interval }) }
    updateSettings({ recurring: choice ? [...others, next] : others }, choice === 'ignored' ? `${r.correspondent} is ignored` : 'Saved')
  }
  return (
    <Select aria-label={`${r.correspondent}: is this right?`} value={r.decision?.interval ?? r.decision?.status ?? ''} onChange={(e) => decide(e.target.value)}>
      <option value="">{r.uncertain ? 'Is this right?' : 'As recognised'}</option>
      <option value="confirmed">Confirmed</option>
      {INTERVALS.map((i) => <option key={i} value={i}>Every {EVERY[i]}</option>)}
      <option value="ended">Has ended</option>
      <option value="ignored">Not recurring</option>
    </Select>
  )
}

export function RecurringBody({ card, docs, empty }: { card: Card; docs: NormalizedDocument[]; empty: ReactNode }) {
  const { settled, settings, setDrill, openSender, updateSettings } = useApp()
  const field = card.measure?.field ?? ''
  const found = useMemo(() => findRecurring(docs, field, settled, undefined, settings.recurring), [docs, field, settled, settings.recurring])
  const ignored = settings.recurring?.filter((d) => d.status === 'ignored') ?? []
  if (docs.length === 0) return empty
  return (
    <>
      {found.length === 0 && <p className="text-sm">No payment repeats at a steady interval. Weekly, monthly and quarterly ones need three payments to the same correspondent, yearly ones two.</p>}
      {found.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                {['Correspondent', 'Every', 'Last amount', 'Per year', 'Last paid', 'Next expected', 'Your decision'].map((h) => (
                  <th key={h} scope="col" className="py-1.5 pr-3 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {found.map((r) => (
                <tr key={r.key} className="border-b align-top tabular-nums">
                  <th scope="row" className="max-w-72 min-w-40 py-1.5 pr-3 text-left font-normal">
                    <button type="button" className={link} onClick={() => openSender(r.correspondentId)}>{r.correspondent}</button>
                    {r.missing.length > 0 && <span className="block border-l-[3px] border-flag pl-2">{missingText(r)}<span className="block text-muted-foreground">{missingPeriods(r)}</span></span>}
                    {r.uncertain && <span className="block text-muted-foreground">Less certain, from only {formatCount(r.entries.length)} payments</span>}
                  </th>
                  <td className="py-1.5 pr-3">{EVERY[r.interval]}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    <button type="button" className={link} onClick={() => setDrill({ title: r.correspondent, entries: r.entries, unit: { field, currency: r.currency } })}>{formatMoney(r.amount, r.currency)}</button>
                    {r.change > 0 && <span className="block text-muted-foreground">up by {formatMoney(r.change, r.currency)}</span>}
                  </td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{r.stopped ? '' : formatMoney(r.yearly, r.currency)}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(r.last)}</td>
                  <td className="py-1.5 pr-3">{r.decision?.status === 'ended' ? 'Has ended' : r.stopped ? 'Seems to have stopped' : formatDate(r.next)}</td>
                  <td className="py-1 pr-1"><DecisionSelect r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {ignored.length > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          {formatCount(ignored.length)} ignored by you.{' '}
          <button type="button" className={link} onClick={() => updateSettings({ recurring: settings.recurring!.filter((d) => d.status !== 'ignored') }, 'Shown again')}>Show again</button>
        </p>
      )}
    </>
  )
}
