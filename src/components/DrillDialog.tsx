import { useMemo, useState } from 'react'
import { DocumentDetails, StepButtons, useStepKeys } from '@/components/DocumentPanel'
import { DocumentList } from '@/components/DocumentList'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { computeResult } from '@/core/aggregate'
import type { Unit } from '@/core/drill'
import { findRecurring, missingPeriods, missingText } from '@/core/quality'
import { entryTotal, type Entry } from '@/core/totals'
import { formatCount, formatDate, formatMoney, formatNumber } from '@/lib/format'

const PAGE = 100
const EVERY = { weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year' }

export function useUnitFormat(unit: Unit | undefined): ((value: number) => string) | undefined {
  const { catalog } = useApp()
  if (!unit) return undefined
  const isMoney = catalog.byRef.get(unit.field)?.type === 'money'
  return (v) => (isMoney ? formatMoney(v, unit.currency) : formatNumber(v))
}

function LongList({ entries, format }: { entries: Entry[]; format?: (value: number) => string }) {
  const [shown, setShown] = useState(PAGE)
  return (
    <>
      <DocumentList entries={entries} limit={shown} format={format} />
      {entries.length > shown && <Button variant="outline" className="mt-3" onClick={() => setShown((n) => n + PAGE)}>Show more</Button>}
    </>
  )
}

/** Everything from one correspondent: per year, what repeats, what is missing, and the documents. */
function SenderPage({ id }: { id: string }) {
  const { all, catalog, settings, excluded, settled, keyFields, addFilter, setDrill } = useApp()
  const docs = useMemo(() => all.filter((d) => String(d.correspondentId) === id).sort((a, b) => (b.createdDate ?? '').localeCompare(a.createdDate ?? '')), [all, id])
  const { money } = keyFields
  const panels = useMemo(
    () =>
      computeResult(
        docs,
        { id: 'sender', kind: 'pivot', measure: money ? { agg: 'sum', field: money } : { agg: 'count' }, ...(money && { currency: 'each' }), groupBy: { field: 'created', period: 'year' } },
        { catalog, settings, all, excluded },
      ),
    [docs, money, catalog, settings, all, excluded],
  )
  const recurring = useMemo(() => (money ? findRecurring(docs, money, settled, undefined, settings.recurring) : []), [docs, money, settled, settings.recurring])
  return (
    <div className="space-y-5 text-sm">
      {panels.panels.filter((p) => p.marks.length).map((panel) => (
        <table key={panel.currency} className="w-full max-w-sm">
          <caption className="mb-1 text-left text-base font-semibold">{money ? `${catalog.byRef.get(money)?.label} per year${panel.currency ? `, ${panel.currency}` : ''}` : 'Documents per year'}</caption>
          <tbody>
            {[...panel.marks].reverse().filter((m) => m.entries.length).map((m) => (
              <tr key={m.key} className="border-b">
                <th scope="row" className="py-1 text-left font-normal">{m.label}</th>
                <td className="text-right tabular-nums">
                  <button type="button" className="min-h-6 hover:text-primary hover:underline" onClick={() => setDrill({ title: m.label, entries: m.entries, unit: money ? { field: money, currency: panel.currency } : undefined })}>
                    {money ? formatMoney(m.value ?? 0, panel.currency) : formatCount(m.value ?? 0)}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {panels.notes.length > 0 && <p className="text-muted-foreground">{panels.notes.map((n) => n.text).join('. ')}</p>}
      {recurring.map((r) => {
        const changes = r.entries.filter((e, i) => i > 0 && e.value !== r.entries[i - 1].value)
        return (
          <section key={r.key}>
            <h3 className="text-base font-semibold">{formatMoney(r.amount, r.currency)} every {EVERY[r.interval]}</h3>
            {r.stopped && <p>Seems to have stopped, last on {formatDate(r.last)}.</p>}
            {r.missing.length > 0 && <p className="border-l-[3px] border-flag pl-3">{missingText(r)}: {missingPeriods(r)}</p>}
            {changes.length === 0 ? (
              <p>The price has not changed since {formatDate(r.entries[0].doc.createdDate)}.</p>
            ) : (
              <>
                <p>Started at {formatMoney(r.entries[0].value, r.currency)} on {formatDate(r.entries[0].doc.createdDate)}, then:</p>
                <ul>{changes.slice(-12).map((e) => <li key={e.doc.id} className="tabular-nums">{formatDate(e.doc.createdDate)}: {formatMoney(e.value, r.currency)}</li>)}</ul>
              </>
            )}
          </section>
        )
      })}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-base font-semibold">{formatCount(docs.length)} {docs.length === 1 ? 'document' : 'documents'}</h3>
          <button type="button" className="min-h-6 font-semibold text-primary hover:underline" onClick={() => addFilter({ field: 'correspondent', op: 'anyOf', values: [id] })}>Filter the page by this correspondent</button>
        </div>
        <LongList entries={docs.map((doc) => ({ doc, value: 0 }))} />
      </section>
    </div>
  )
}

/** The documents behind a number, or everything from a correspondent. Closing it leaves every filter as it was. */
export function DrillDialog() {
  const { drill, url, catalog, selected, close, closeDocument } = useApp()
  const onKeyDown = useStepKeys()
  const format = useUnitFormat(drill?.unit)
  const entries = useMemo(
    () => [...(drill?.entries ?? [])].sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || (b.doc.createdDate ?? '').localeCompare(a.doc.createdDate ?? '')),
    [drill],
  )
  const open = !url.review && (drill !== null || url.sender !== undefined)
  const sender = catalog.byRef.get('correspondent')?.options.find((o) => o.id === url.sender)?.label
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      {open && selected ? (
        <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-2xl" onKeyDown={onKeyDown}>
          <DialogHeader>
            <div className="flex items-center gap-1 pr-8">
              <Button variant="outline" className="mr-auto" onClick={closeDocument}>
                {drill ? 'Back to the list' : 'Back'}
              </Button>
              <StepButtons />
            </div>
            <DialogTitle className="text-lg">{selected.title}</DialogTitle>
            <DialogDescription className="sr-only">Document details</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <DocumentDetails doc={selected} />
          </div>
        </DialogContent>
      ) : open && (
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="pr-8 text-lg">{drill ? drill.title : (sender ?? 'This correspondent no longer exists')}</DialogTitle>
            {drill ? (
              <DialogDescription className="text-base text-foreground">
                {formatCount(entries.length)} {entries.length === 1 ? 'document' : 'documents'}
                {format && <strong className="ml-3 tabular-nums">{format(drill.total ?? entryTotal(entries))}</strong>}
              </DialogDescription>
            ) : (
              <DialogDescription className="sr-only">Everything from this correspondent</DialogDescription>
            )}
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {drill ? <LongList key={url.list?.ids} entries={entries} format={format} /> : <SenderPage key={url.sender} id={url.sender!} />}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
