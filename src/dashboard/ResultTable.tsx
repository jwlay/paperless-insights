import type { Card } from '@/core/schema'
import { useApp } from '@/context/AppContext'
import { NONE, OTHER, isAdditive, type Cell, type Panel, type Result } from '@/core/aggregate'
import type { Csv } from '@/core/csv'
import { addUp, type Entry } from '@/core/totals'
import { formatCount } from '@/lib/format'
import { valueFormat } from './chartOptions'

export type OpenCell = (title: string, cell: { entries: Entry[]; value: number | null }, panel: Panel) => void

/** The same numbers as the chart, every one of them a way to its documents. */
export function ResultTable({ card, result, panel, onOpen }: { card: Card; result: Result; panel: Panel; onOpen: OpenCell }) {
  const { openSender } = useApp()
  const format = valueFormat(card, result, panel, true)
  const isSender = card.groupBy?.field === 'correspondent'
  const split = panel.segments.length > 0
  const button = (title: string, cell: Cell | undefined, bold = false) =>
    cell?.entries.length ? (
      <button type="button" className={`min-h-6 tabular-nums underline-offset-4 hover:text-primary hover:underline ${bold ? 'font-semibold' : ''}`} onClick={() => onOpen(title, cell, panel)}>
        {format(cell.value)}
      </button>
    ) : cell && card.running ? (
      format(cell.value)
    ) : null
  const columnTotal = (key: string): Cell => {
    const cells = panel.marks.map((m) => m.parts.get(key)).filter((c) => c !== undefined)
    return { entries: cells.flatMap((c) => c.entries), value: addUp(cells.map((c) => c.value ?? 0)) }
  }
  const totals = isAdditive(card.measure ?? { agg: 'count' }) && !card.running

  return (
    <div className="max-h-[32rem] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card">
          <tr className="border-b text-left">
            <th scope="col" className="py-1.5 pr-3 font-semibold">Group</th>
            {panel.segments.map((s) => (
              <th key={s.key} scope="col" className="px-3 py-1.5 text-right font-semibold whitespace-nowrap">{s.label}</th>
            ))}
            {card.kind !== 'compare' && <th scope="col" className="px-3 py-1.5 text-right font-semibold">{split ? 'Total' : 'Value'}</th>}
            {!split && <th scope="col" className="py-1.5 pl-3 text-right font-semibold">Documents</th>}
          </tr>
        </thead>
        <tbody>
          {panel.marks.map((m) => (
            <tr key={m.key} className="border-b">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal break-words">
                {isSender && m.key !== NONE && m.key !== OTHER ? <button type="button" title={`Everything from ${m.label}`} className="min-h-6 text-left hover:text-primary hover:underline" onClick={() => openSender(m.key)}>{m.label}</button> : m.label}
              </th>
              {panel.segments.map((s) => (
                <td key={s.key} className="px-3 py-1.5 text-right whitespace-nowrap">{button(`${m.label}, ${s.label}`, m.parts.get(s.key))}</td>
              ))}
              {card.kind !== 'compare' && <td className="px-3 py-1.5 text-right whitespace-nowrap">{button(m.label, m, split)}</td>}
              {!split && <td className="py-1.5 pl-3 text-right tabular-nums">{formatCount(m.entries.length)}</td>}
            </tr>
          ))}
        </tbody>
        {totals && (
          <tfoot>
            <tr className="font-semibold">
              <th scope="row" className="py-1.5 pr-3 text-left">Total</th>
              {panel.segments.map((s) => (
                <td key={s.key} className="px-3 py-1.5 text-right whitespace-nowrap">{button(s.label, columnTotal(s.key), true)}</td>
              ))}
              {card.kind !== 'compare' && <td className="px-3 py-1.5 text-right whitespace-nowrap">{button('Total', panel.total, true)}</td>}
              {!split && <td className="py-1.5 pl-3 text-right tabular-nums">{formatCount(panel.total.entries.length)}</td>}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export function resultRows(result: Result): Csv {
  const rows: Csv = []
  for (const panel of result.panels) {
    const split = panel.segments.length > 0
    if (rows.length === 0 || split) {
      rows.push(['Group', ...panel.segments.map((s) => s.label), split ? 'Total' : 'Value', 'Currency', 'Documents'])
    }
    for (const m of panel.marks) {
      rows.push([m.label, ...panel.segments.map((s) => m.parts.get(s.key)?.value), m.value, panel.currency, m.entries.length])
    }
  }
  return rows
}
