import type { NormalizedDocument } from '@/models/document'
import type { CustomFieldDef } from '@/parsing/customFields'
import type { Dimension } from './aggregate'

export type ChartVisual = 'bar' | 'line' | 'pie'
export type Metric = { kind: 'count' } | { kind: 'sum'; fieldId: number; currency: string | null }

export interface GroupedChartConfig {
  id: string
  title: string
  kind: 'grouped'
  dimension: Dimension
  metric: Metric
  visual: ChartVisual
  limit?: number
}

export interface LargestValuesChartConfig {
  id: string
  title: string
  kind: 'largest-values'
  fieldId: number
  currency: string | null
}

export interface CurrencyDistributionChartConfig {
  id: string
  title: string
  kind: 'currency-distribution'
  fieldId: number
}

export interface AddedOverTimeChartConfig {
  id: string
  title: string
  kind: 'added-over-time'
}

export interface MissingFieldsChartConfig {
  id: string
  title: string
  kind: 'missing-fields'
}

export interface StackedBarChartConfig {
  id: string
  title: string
  kind: 'stacked-bar'
  primary: Dimension
  stack: Dimension
  metric: Metric
}

export interface ActivityCalendarChartConfig {
  id: string
  title: string
  kind: 'activity-calendar'
  field: 'added' | 'created'
}

export type ChartConfig =
  | GroupedChartConfig
  | LargestValuesChartConfig
  | CurrencyDistributionChartConfig
  | AddedOverTimeChartConfig
  | MissingFieldsChartConfig
  | StackedBarChartConfig
  | ActivityCalendarChartConfig

function mostCommonCurrency(docs: NormalizedDocument[], fieldId: number): string | null {
  const counts = new Map<string, number>()
  for (const doc of docs) {
    const cf = doc.customFields.find((c) => c.fieldId === fieldId)
    if (cf?.currency) counts.set(cf.currency, (counts.get(cf.currency) ?? 0) + 1)
  }
  let best: string | null = null
  let bestCount = 0
  for (const [currency, count] of counts) {
    if (count > bestCount) {
      best = currency
      bestCount = count
    }
  }
  return best
}

/**
 * Live defaults, chosen from what this archive actually contains: a chart only
 * appears if the metadata behind it is in use. Money leads when there is any,
 * since that is what a chart answers better than Paperless itself.
 */
export function getDefaultCharts(customFieldDefs: CustomFieldDef[], docs: NormalizedDocument[]): ChartConfig[] {
  const charts: ChartConfig[] = []
  const filled = (fieldId: number) =>
    docs.filter((d) => d.customFields.some((c) => c.fieldId === fieldId && c.display != null)).length
  const mostFilled = (types: string[]) =>
    customFieldDefs
      .filter((d) => types.includes(d.dataType))
      .map((def) => ({ def, count: filled(def.id) }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count)[0]

  const money = mostFilled(['monetary'])?.def
  if (money) {
    const currency = mostCommonCurrency(docs, money.id)
    const unit = currency ? ` in ${currency}` : ''
    const metric: Metric = { kind: 'sum', fieldId: money.id, currency }
    charts.push(
      {
        id: 'default-monthly-total',
        title: `${money.name} per month${unit}`,
        kind: 'grouped',
        dimension: { kind: 'builtin', key: 'month' },
        metric,
        visual: 'line',
      },
      {
        id: 'default-by-correspondent-total',
        title: `${money.name} by correspondent${unit}`,
        kind: 'grouped',
        dimension: { kind: 'builtin', key: 'correspondent' },
        metric,
        visual: 'bar',
        limit: 10,
      },
      {
        id: 'default-largest-values',
        title: `Largest documents by ${money.name}${unit}`,
        kind: 'largest-values',
        fieldId: money.id,
        currency,
      },
    )
  }

  const countBy = (id: string, title: string, dimension: Dimension) =>
    charts.push({
      id,
      title,
      kind: 'grouped',
      dimension,
      metric: { kind: 'count' },
      visual: 'bar',
      limit: 10,
    })
  if (docs.some((d) => d.correspondent))
    countBy('default-by-correspondent', 'Documents by correspondent', { kind: 'builtin', key: 'correspondent' })
  if (docs.some((d) => d.documentType))
    countBy('default-by-type', 'Documents by type', { kind: 'builtin', key: 'documentType' })
  if (docs.some((d) => d.tags.length > 0))
    countBy('default-by-tag', 'Documents by tag', { kind: 'builtin', key: 'tag' })
  const category = mostFilled(['select', 'boolean'])
  if (category && category.count >= docs.length / 4)
    countBy('default-by-field', `Documents by ${category.def.name}`, {
      kind: 'customField',
      fieldId: category.def.id,
    })
  if (docs.some((d) => d.missingFields.length > 0))
    charts.push({ id: 'default-missing-fields', title: 'Missing metadata', kind: 'missing-fields' })
  charts.push({
    id: 'default-activity-calendar',
    title: 'Added to Paperless, day by day',
    kind: 'activity-calendar',
    field: 'added',
  })
  return charts
}

const STORAGE_KEY = 'paperless-insights:dashboard-charts:v2'

/** null means "no explicit customization yet — use live defaults." */
export function getSavedCharts(): ChartConfig[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as ChartConfig[]) : null
  } catch {
    return null
  }
}

export function saveDashboardCharts(charts: ChartConfig[] | null) {
  if (charts === null) {
    localStorage.removeItem(STORAGE_KEY)
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(charts))
  }
}
