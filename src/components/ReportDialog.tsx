import { useMemo, useState } from 'react'
import { Check, Select } from '@/components/form'
import { TaxPackage } from '@/components/TaxPackage'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { download, toCsv } from '@/core/csv'
import { today } from '@/core/dates'
import { applyFilter, describeClause } from '@/core/filter'
import { buildReport, reportCsv } from '@/core/report'
import type { PdfLine } from '@/lib/pdf'
import { formatCount, formatDate, formatMoney, formatNumber } from '@/lib/format'

/** The current selection on paper: filters, totals per group and currency, and every document. */
export function ReportDialog({ onClose }: { onClose: () => void }) {
  const { filtered, all, catalog, settings, excluded, settled, textHits, url, dashboard, keyFields } = useApp()
  const ctx = useMemo(() => ({ catalog, settings, all, excluded, textHits }), [catalog, settings, all, excluded, textHits])
  const moneyFields = catalog.fields.filter((f) => f.type === 'money')
  const [group, setGroup] = useState(keyFields.category ?? 'correspondent')
  const [second, setSecond] = useState('')
  const [money, setMoney] = useState(keyFields.money ?? '')
  const [convert, setConvert] = useState(false)
  const [onlyWithAmount, setOnlyWithAmount] = useState(false)
  const [packing, setPacking] = useState(false)
  // Opened from a dashboard, it is about what that dashboard shows.
  const limit = (url.tab === 'dashboard' && dashboard?.filter) || null
  const [limited, setLimited] = useState(true)
  const docs = useMemo(() => (limit && limited ? applyFilter(filtered, limit, catalog) : filtered), [filtered, limit, limited, catalog])
  const filter = useMemo(() => [...url.filter, ...(limit && limited ? limit : [])], [url.filter, limit, limited])

  const options = useMemo(
    () => ({ money, group: { field: group }, ...(second && second !== group && { second: { field: second } }), convert: convert && !!money && !!settings.baseCurrency, onlyWithAmount }),
    [money, group, second, convert, onlyWithAmount, settings.baseCurrency],
  )
  const report = useMemo(() => buildReport(docs, options, ctx), [docs, options, ctx])
  const { result, rows, skipped } = report
  const converting = options.convert
  const amountLabel = catalog.byRef.get(money)?.label ?? ''
  const leftOut = rows.filter((r) => settled.has(r.doc.id)).length

  const selection = [
    ...filter.map((c) => describeClause(c, catalog)),
    ...(url.search ? [`Search: ${url.search}${url.inText ? ', also in the text of documents' : ''}`] : []),
    ...(!filter.length && !url.search ? ['All documents'] : []),
    ...(skipped > 0 ? [`Only documents with ${amountLabel}, which leaves out ${formatCount(skipped)}`] : []),
    ...(leftOut > 0 ? [`${formatCount(leftOut)} ${url.includeExcluded ? 'counted that are normally left out of totals' : 'left out of totals, marked below'}`] : []),
  ]
  const totalText = (value: number | null, currency: string | null) => (money ? formatMoney(value ?? 0, currency) : formatCount(value ?? 0))
  const heading = (currency: string | null) => (money ? `${amountLabel}, ${converting ? `converted to ${currency}` : (currency ?? 'no currency')}` : 'Documents')

  /** The same report as lines of text, for the PDF in the package. */
  function toLines(open: string[]): PdfLine[] {
    const full = (text: string, more?: Partial<PdfLine>): PdfLine => ({ cells: [{ text, width: 1 }], ...more })
    const totals = (cells: [string, string, string], more?: Partial<PdfLine>): PdfLine => ({
      cells: [{ text: cells[0], width: 0.5 }, { text: cells[1], width: 0.15, right: true }, { text: cells[2], width: 0.25, right: true }], ...more,
    })
    const wide = converting ? [0.12, 0.35, 0.17, 0.23, 0.13] : [0.13, 0.42, 0.2, 0.25]
    return [
      full('Report', { size: 18, bold: true }),
      full(`${formatDate(today())}, ${formatCount(rows.length)} documents`),
      full('Selection', { bold: true, size: 11, gap: 10 }),
      ...selection.map((t) => full(t)),
      ...(open.length ? [full('Still open', { bold: true, size: 11, gap: 10 }), ...open.map((t) => full(t))] : []),
      ...result.panels.flatMap((panel) => [
        full(heading(panel.currency), { bold: true, size: 11, gap: 10 }),
        totals(['Group', 'Documents', 'Total'], { bold: true, rule: true }),
        ...panel.marks.flatMap((m) => [
          totals([m.label, formatCount(m.entries.length), totalText(m.value, panel.currency)]),
          ...panel.segments.filter((s) => m.parts.has(s.key)).map((s) => totals([`      ${s.label}`, formatCount(m.parts.get(s.key)!.entries.length), totalText(m.parts.get(s.key)!.value, panel.currency)])),
        ]),
        totals(['Total', formatCount(panel.total.entries.length), totalText(panel.total.value, panel.currency)], { bold: true }),
      ]),
      ...result.notes.map((n) => full(n.text)),
      full('Documents', { bold: true, size: 11, gap: 10 }),
      ...[
        ['Date', 'Title', 'Correspondent', ...(money ? [amountLabel] : ['']), ...(converting ? [`In ${settings.baseCurrency}`] : [])],
        ...rows.map((r) => [
          formatDate(r.doc.createdDate), r.doc.title, r.doc.correspondent ?? '',
          `${r.amount === null ? '' : formatMoney(r.amount, r.currency)}${r.amount !== null && !r.counted ? ' (not counted)' : ''}`,
          ...(converting ? [r.converted == null ? '' : formatMoney(r.converted, null)] : []),
        ]),
      ].map((cells, i): PdfLine => ({ cells: cells.map((text, n) => ({ text, width: wide[n], right: n > 2 })), size: 8, ...(i === 0 && { bold: true, rule: true }) })),
    ]
  }

  const th = 'py-1 pr-3 text-left font-semibold'
  const dimensions = [
    ...(settings.tagSets?.map((s) => ({ ref: `set:${s.name}`, label: s.name })) ?? []),
    ...(settings.income?.length ? [{ ref: 'flow', label: 'Income and expenses' }] : []),
    ...catalog.fields.filter((f) => f.type === 'choice' || f.type === 'tags').map((f) => ({ ref: f.ref, label: f.label })),
  ]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="report flex max-h-[92vh] flex-col sm:max-w-4xl">
        <div className="space-y-1">
          <DialogTitle className="text-2xl">Report</DialogTitle>
          <DialogDescription>
            {formatDate(today())}, {formatCount(rows.length)} {rows.length === 1 ? 'document' : 'documents'}
          </DialogDescription>
        </div>
        <div className="space-y-2 text-sm print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            {moneyFields.length > 1 && <Select aria-label="Amount" value={money} onChange={(e) => setMoney(e.target.value)}>{moneyFields.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}</Select>}
            <Select aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value)}>
              {dimensions.map((d) => <option key={d.ref} value={d.ref}>By {d.label.toLowerCase()}</option>)}
            </Select>
            <Select aria-label="Then by" value={second} onChange={(e) => setSecond(e.target.value)}>
              <option value="">No second group</option>
              {dimensions.filter((d) => d.ref !== group).map((d) => <option key={d.ref} value={d.ref}>Then by {d.label.toLowerCase()}</option>)}
            </Select>
            <span className="ml-auto flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => download(`Report ${today()}.csv`, toCsv(reportCsv(report, options, ctx), settings.display?.csvSeparator))}>Export CSV</Button>
              <Button variant="outline" aria-expanded={packing} onClick={() => setPacking(!packing)}>With all files…</Button>
              <Button onClick={() => window.print()}>Print or save as PDF</Button>
            </span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {limit && <Check label={`Limit to what “${dashboard!.name}” shows`} checked={limited} onChange={setLimited} />}
            {money && settings.baseCurrency && <Check label={`Convert to ${settings.baseCurrency}`} checked={convert} onChange={setConvert} />}
            {money && <Check label={`Only documents with ${amountLabel}`} checked={onlyWithAmount} onChange={setOnlyWithAmount} />}
          </div>
          {packing && <TaxPackage key={rows.map((r) => r.doc.id).join()} report={report} options={options} filter={filter} toLines={toLines} />}
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto text-sm print:overflow-visible" tabIndex={0} role="region" aria-label="Report">
          <section>
            <h3 className="mb-1 text-base font-semibold">Selection</h3>
            <ul>{selection.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
          {result.panels.map((panel) => (
            <section key={panel.currency}>
              <h3 className="mb-1 text-base font-semibold">{heading(panel.currency)}</h3>
              <table className="w-full max-w-xl table-fixed">
                <thead><tr className="border-b"><th scope="col" className={th}>Group</th><th scope="col" className={`${th} text-right!`}>Documents</th><th scope="col" className="py-1 text-right font-semibold">Total</th></tr></thead>
                {panel.marks.map((m) => (
                  <tbody key={m.key}>
                    <tr className="border-b"><th scope="row" className={`py-1 pr-3 text-left ${panel.segments.length ? 'font-semibold' : 'font-normal'}`}>{m.label}</th><td className="pr-3 text-right tabular-nums">{formatCount(m.entries.length)}</td><td className="text-right tabular-nums">{totalText(m.value, panel.currency)}</td></tr>
                    {panel.segments.filter((s) => m.parts.has(s.key)).map((s) => (
                      <tr key={s.key} className="border-b"><th scope="row" className="py-1 pr-3 pl-5 text-left font-normal">{s.label}</th><td className="pr-3 text-right tabular-nums">{formatCount(m.parts.get(s.key)!.entries.length)}</td><td className="text-right tabular-nums">{totalText(m.parts.get(s.key)!.value, panel.currency)}</td></tr>
                    ))}
                  </tbody>
                ))}
                <tfoot><tr className="font-semibold"><td className="py-1">Total</td><td className="pr-3 text-right tabular-nums">{formatCount(panel.total.entries.length)}</td><td className="text-right tabular-nums">{totalText(panel.total.value, panel.currency)}</td></tr></tfoot>
              </table>
            </section>
          ))}
          {result.notes.length > 0 && <ul className="text-muted-foreground">{result.notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>}
          <section>
            <h3 className="mb-1 text-base font-semibold">Documents</h3>
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full">
                <thead>
                  <tr className="border-b">
                    <th scope="col" className={th}>Date</th><th scope="col" className={th}>Title</th><th scope="col" className={th}>Correspondent</th>
                    {money && <th scope="col" className="py-1 text-right font-semibold">{amountLabel}</th>}
                    {converting && <><th scope="col" className="py-1 pl-3 text-right font-semibold">Rate</th><th scope="col" className="py-1 pl-3 text-right font-semibold">In {settings.baseCurrency}</th></>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ doc: d, ...r }) => (
                    <tr key={d.id} className="break-inside-avoid border-b align-top">
                      <td className="py-1 pr-3 whitespace-nowrap">{formatDate(d.createdDate)}</td>
                      <td className="pr-3"><a href={d.paperlessUrl} target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 text-primary underline underline-offset-2">{d.title}</a></td>
                      <td className="pr-3">{d.correspondent}</td>
                      {money && <td className="text-right whitespace-nowrap tabular-nums">{r.amount !== null && formatMoney(r.amount, r.currency)}{r.amount !== null && !r.counted && <span className="block text-muted-foreground">not counted</span>}</td>}
                      {converting && <><td className="pl-3 text-right tabular-nums">{r.currency !== settings.baseCurrency && r.rate != null && r.rate}</td><td className="pl-3 text-right whitespace-nowrap tabular-nums">{r.converted != null ? formatNumber(r.converted) : r.amount !== null && 'no rate'}</td></>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
