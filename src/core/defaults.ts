import type { NormalizedDocument } from '@/models/document'
import { isEmpty, type Catalog } from './catalog'
import type { Card, Dashboard } from './schema'

/** The field of these types that most documents fill in. */
export function mostUsed(catalog: Catalog, docs: NormalizedDocument[], types: string[]): { ref: string; label: string; count: number } | undefined {
  return catalog.fields
    .filter((f) => f.ref.startsWith('cf:') && types.includes(f.type))
    .map((f) => ({ ref: f.ref, label: f.label, count: docs.filter((d) => !isEmpty(d, f)).length }))
    .filter((f) => f.count > 0)
    .sort((a, b) => b.count - a.count)[0]
}

export function spendingCards(money: string, category: string): Card[] {
  const measure = { agg: 'sum', field: money } as const
  return [
    { id: 'total-year', kind: 'number', title: 'This year so far', measure, compare: 'year', dateField: 'created' },
    { id: 'total-month', kind: 'number', title: 'This month so far', measure, compare: 'month', dateField: 'created' },
    { id: 'attention', kind: 'attention', title: 'Needs attention' },
    { id: 'by-month', kind: 'chart', title: 'By month', measure, groupBy: { field: 'created', period: 'month' }, visual: 'bar', width: 'full' },
    { id: 'by-category', kind: 'chart', title: 'Largest groups', measure, groupBy: { field: category }, visual: 'bar' },
    { id: 'largest', kind: 'largest', title: 'Largest documents', measure, limit: 10 },
    { id: 'recurring', kind: 'recurring', title: 'Recurring costs', measure, width: 'full' },
  ]
}

export function taxCards(money: string, category: string): Card[] {
  const measure = { agg: 'sum', field: money } as const
  return [
    { id: 'pivot', kind: 'pivot', title: 'Totals by year', measure, groupBy: { field: category }, splitBy: { field: 'created', period: 'year' }, currency: 'each', width: 'full' },
    { id: 'count', kind: 'number', title: 'Documents', measure: { agg: 'count' } },
    { id: 'gaps', kind: 'chart', title: 'Missing metadata', groupBy: { field: 'missing' }, visual: 'bar', hideNone: true },
    { id: 'list', kind: 'list', title: 'Latest documents', sortField: 'created', limit: 10, width: 'full' },
  ]
}

export const qualityCards = (): Card[] => [
  { id: 'quality', kind: 'quality', title: 'Completeness and hints', width: 'full' },
  { id: 'gaps', kind: 'chart', title: 'Missing metadata', groupBy: { field: 'missing' }, visual: 'bar', hideNone: true },
  { id: 'untagged', kind: 'list', title: 'Without tags', filter: [{ field: 'tags', op: 'empty' }], sortField: 'added', limit: 10 },
]

/** What to show before anyone has set anything up, chosen from what the archive uses. */
export function defaultDashboards(catalog: Catalog, docs: NormalizedDocument[]): Dashboard[] {
  const cards: Card[] = []
  const uses = (ref: string) => docs.some((d) => !isEmpty(d, catalog.byRef.get(ref)!))
  const money = mostUsed(catalog, docs, ['money'])
  if (money) {
    const measure = { agg: 'sum', field: money.ref } as const
    cards.push(
      { id: 'monthly-total', kind: 'chart', title: `${money.label} per month`, groupBy: { field: 'created', period: 'month' }, measure, visual: 'bar', width: 'full' },
      ...(uses('correspondent')
        ? [{ id: 'total-by-correspondent', kind: 'chart', title: `${money.label} by correspondent`, groupBy: { field: 'correspondent' }, measure, visual: 'bar' } as Card]
        : []),
      { id: 'largest', kind: 'largest', title: `Largest documents by ${money.label}`, measure, limit: 10 },
    )
  }
  const countBy = (field: string, title: string) =>
    cards.push({ id: `count-${field}`, kind: 'chart', title, groupBy: { field }, measure: { agg: 'count' }, visual: 'bar' })
  if (uses('correspondent')) countBy('correspondent', 'Documents by correspondent')
  if (uses('documentType')) countBy('documentType', 'Documents by type')
  if (uses('tags')) countBy('tags', 'Documents by tag')
  const category = mostUsed(catalog, docs, ['choice', 'boolean'])
  if (category && category.count >= docs.length / 4) countBy(category.ref, `Documents by ${category.label}`)
  // Second, so that the page still opens with a number.
  cards.splice(1, 0, { id: 'attention', kind: 'attention', title: 'Needs attention' })
  cards.push({ id: 'activity', kind: 'calendar', title: 'Added to Paperless, day by day', dateField: 'added', width: 'full' })
  return [
    { id: 'overview', name: 'Overview', cards },
    { id: 'quality', name: 'Metadata quality', cards: qualityCards() },
  ]
}
