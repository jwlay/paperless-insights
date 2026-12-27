import { useMemo, useState } from 'react'
import { Select } from '@/components/form'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { computeResult } from '@/core/aggregate'
import { numberOf } from '@/core/catalog'
import { today } from '@/core/dates'
import { mostUsed } from '@/core/defaults'
import { describeClause } from '@/core/filter'
import type { Card } from '@/core/schema'
import { formatCount, formatDate, formatMoney } from '@/lib/format'

/** The current selection on paper: filters, totals per group and currency, and every document. */
export function ReportDialog({ onClose }: { onClose: () => void }) {
  const { filtered, all, catalog, settings, excluded, leftOut, url } = useApp()
  const moneyFields = catalog.fields.filter((f) => f.type === 'money')
  const [group, setGroup] = useState(() => mostUsed(catalog, all, ['choice'])?.ref ?? 'correspondent')
  const [money, setMoney] = useState(() => mostUsed(catalog, all, ['money'])?.ref ?? '')

  const result = useMemo(() => {
    const card: Card = {
      id: 'report', kind: 'pivot',
      measure: money ? { agg: 'sum', field: money } : { agg: 'count' },
      ...(money && { currency: 'each' }),
      groupBy: { field: group },
    }
    return computeResult(filtered, card, { catalog, settings, all, excluded })
  }, [filtered, group, money, catalog, settings, all, excluded])
  const docs = useMemo(() => [...filtered].sort((a, b) => (a.createdDate ?? '').localeCompare(b.createdDate ?? '')), [filtered])
  const th = 'py-1 pr-3 text-left font-semibold'

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="report flex max-h-[92vh] flex-col sm:max-w-4xl">
        <div className="space-y-1">
          <DialogTitle className="text-2xl">Report</DialogTitle>
          <DialogDescription>
            {formatDate(today())}, {formatCount(docs.length)} {docs.length === 1 ? 'document' : 'documents'}
          </DialogDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm print:hidden">
          {moneyFields.length > 1 && <Select aria-label="Amount" value={money} onChange={(e) => setMoney(e.target.value)}>{moneyFields.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}</Select>}
          <Select aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value)}>
            {settings.tagSets?.map((s) => <option key={s.name} value={`set:${s.name}`}>By {s.name}</option>)}
            {catalog.fields.filter((f) => f.type === 'choice' || f.type === 'tags').map((f) => <option key={f.ref} value={f.ref}>By {f.label.toLowerCase()}</option>)}
          </Select>
          <Button className="ml-auto" onClick={() => window.print()}>Print or save as PDF</Button>
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto text-sm print:overflow-visible">
          <section>
            <h3 className="mb-1 text-base font-semibold">Selection</h3>
            <ul>
              {url.filter.map((c, i) => <li key={i}>{describeClause(c, catalog)}</li>)}
              {url.search && <li>Search: {url.search}</li>}
              {!url.filter.length && !url.search && <li>All documents</li>}
              {leftOut.length > 0 && <li>{formatCount(leftOut.length)} {url.includeExcluded ? 'counted that are normally left out of totals' : 'left out of totals, marked below'}</li>}
            </ul>
          </section>
          {result.panels.map((panel) => (
            <section key={panel.currency}>
              <h3 className="mb-1 text-base font-semibold">{money ? `${catalog.byRef.get(money)?.label}, ${panel.currency ?? 'no currency'}` : 'Documents'}</h3>
              <table className="w-full max-w-xl table-fixed">
                <thead><tr className="border-b"><th scope="col" className={th}>Group</th><th scope="col" className={`${th} text-right!`}>Documents</th><th scope="col" className="py-1 text-right font-semibold">Total</th></tr></thead>
                <tbody>
                  {panel.marks.map((m) => (
                    <tr key={m.key} className="border-b"><td className="py-1 pr-3">{m.label}</td><td className="pr-3 text-right tabular-nums">{formatCount(m.entries.length)}</td><td className="text-right tabular-nums">{money ? formatMoney(m.value ?? 0, panel.currency) : formatCount(m.value ?? 0)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr className="font-semibold"><td className="py-1">Total</td><td className="pr-3 text-right tabular-nums">{formatCount(panel.total.entries.length)}</td><td className="text-right tabular-nums">{money ? formatMoney(panel.total.value ?? 0, panel.currency) : formatCount(panel.total.value ?? 0)}</td></tr></tfoot>
              </table>
            </section>
          ))}
          {result.notes.length > 0 && <ul className="text-muted-foreground">{result.notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>}
          <section>
            <h3 className="mb-1 text-base font-semibold">Documents</h3>
            <table className="w-full">
              <thead><tr className="border-b"><th scope="col" className={th}>Date</th><th scope="col" className={th}>Title</th><th scope="col" className={th}>Correspondent</th>{money && <th scope="col" className="py-1 text-right font-semibold">{catalog.byRef.get(money)?.label}</th>}</tr></thead>
              <tbody>
                {docs.map((d) => {
                  const amount = money ? numberOf(d, money) : null
                  return (
                    <tr key={d.id} className="break-inside-avoid border-b align-top">
                      <td className="py-1 pr-3 whitespace-nowrap">{formatDate(d.createdDate)}</td>
                      <td className="pr-3"><a href={d.paperlessUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{d.title}</a></td>
                      <td className="pr-3">{d.correspondent}</td>
                      {money && <td className="text-right whitespace-nowrap tabular-nums">{amount && formatMoney(amount.value, amount.currency)}{amount && excluded.has(d.id) && <span className="block text-muted-foreground">not counted</span>}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
