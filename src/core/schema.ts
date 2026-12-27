import { z } from 'zod'

// The one description of everything a person can configure. It validates what is
// loaded from the browser, from the mounted file and from an import, and is
// published as docs/insights.schema.json.
//
// Fields are referred to by "tags", "correspondent", "cf:12" and so on, values by
// Paperless ID. Files may use names instead; portable.ts translates both ways.

export const RELATIVE_PERIODS = [
  'thisMonth', 'lastMonth', 'thisYear', 'lastYear', 'last30Days', 'last90Days', 'next30Days', 'overdue',
] as const
export const PERIODS = ['day', 'week', 'month', 'quarter', 'year', 'monthOfYear'] as const
export const INTERVALS = ['weekly', 'monthly', 'quarterly', 'yearly'] as const
export const AGGREGATES = ['count', 'sum', 'average', 'median', 'min', 'max', 'filled'] as const

export const conditionSchema = z.object({
  field: z.string().describe('tags, correspondent, documentType, storagePath, title, fileName, created, added, modified, pageCount, missing, or the name of a custom field'),
  op: z.enum([
    'anyOf', 'allOf', 'noneOf', 'empty', 'set', 'between', 'greater', 'less', 'equal',
    'relative', 'contains', 'notContains', 'yes', 'no',
  ]),
  values: z.array(z.string()).optional().describe('For anyOf, allOf, noneOf: names or IDs'),
  value: z.number().optional().describe('For greater, less, equal'),
  min: z.number().optional(),
  max: z.number().optional(),
  currency: z.string().optional(),
  from: z.string().optional().describe('For dates: first day, YYYY-MM-DD'),
  to: z.string().optional().describe('For dates: last day, YYYY-MM-DD'),
  period: z.enum(RELATIVE_PERIODS).optional(),
  text: z.string().optional(),
})
export const clauseSchema = z.union([conditionSchema, z.object({ any: z.array(conditionSchema) })])
export const filterSchema = z.array(clauseSchema).describe('All must hold. Use {"any": [...]} for alternatives.')

export const dimensionSchema = z.object({
  field: z.string().describe('A field as in conditions, "set:<name>" for a tag set, or "flow" for income and expenses'),
  period: z.enum(PERIODS).optional(),
  breaks: z.array(z.number()).optional().describe('For numbers: where one range ends and the next begins'),
})
export const measureSchema = z.object({ agg: z.enum(AGGREGATES), field: z.string().optional() })

export const CARD_KINDS = ['chart', 'number', 'pivot', 'compare', 'largest', 'calendar', 'list', 'quality', 'recurring', 'attention', 'deadlines', 'budget', 'text'] as const
export const VISUALS = ['bar', 'line', 'area', 'pie'] as const

export const cardSchema = z.object({
  id: z.string().optional(),
  kind: z.enum(CARD_KINDS),
  title: z.string().optional(),
  groupBy: dimensionSchema.optional(),
  splitBy: dimensionSchema.optional(),
  measure: measureSchema.optional(),
  visual: z.enum(VISUALS).optional(),
  currency: z.string().optional().describe('A code, "each" for one chart per currency, or "base" to convert. Default: the most common one'),
  limit: z.number().int().positive().optional(),
  sort: z.enum(['value', 'label']).optional().describe('Default: by value, or for a tag set the order of the set'),
  hideOther: z.boolean().optional(),
  hideNone: z.boolean().optional(),
  share: z.boolean().optional().describe('Show percentages of the total'),
  running: z.boolean().optional().describe('Add up over time'),
  filter: filterSchema.optional(),
  view: z.string().optional().describe('Name or ID of a saved view to use as filter'),
  ignorePage: z.boolean().optional().describe('Ignore the filter of the page and the dashboard'),
  skipExcluded: z.boolean().optional().describe('When counting, leave out the documents that are left out of totals'),
  flow: z.enum(['income', 'expenses', 'net']).optional().describe('Only income, only expenses, or income minus expenses. Needs "income" in the settings'),
  capAxis: z.boolean().optional().describe('Cut off single bars that dwarf all others, and say so'),
  emptyText: z.string().optional().describe('Shown when no document matches, such as "Nothing overdue"'),
  noticeField: z.string().optional().describe('For deadlines: a number field with the notice period'),
  noticeUnit: z.enum(['days', 'weeks', 'months']).optional(),
  budgets: z
    .array(z.object({ value: z.string(), amount: z.number().positive() }))
    .optional()
    .describe('For budgets: the limit per value of the groupBy field'),
  dateField: z.string().optional(),
  compare: z.enum(['month', 'quarter', 'year']).optional(),
  sortField: z.string().optional(),
  ascending: z.boolean().optional(),
  text: z.string().optional(),
  asTable: z.boolean().optional(),
  width: z.enum(['third', 'half', 'full']).optional(),
  height: z.enum(['small', 'medium', 'large']).optional(),
})

export const dashboardSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  filter: filterSchema.optional(),
  cards: z.array(cardSchema),
})

export const columnsSchema = z.object({
  visible: z.record(z.string(), z.boolean()).optional(),
  order: z.array(z.string()).optional(),
  widths: z.record(z.string(), z.number()).optional(),
})
export const viewSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  filter: filterSchema,
  search: z.string().optional(),
  inText: z.boolean().optional().describe('Search the text of the documents too'),
  sort: z.array(z.object({ colId: z.string(), sort: z.enum(['asc', 'desc']) })).optional(),
  columns: columnsSchema.optional(),
})

export const settingsSchema = z.object({
  version: z.literal(1),
  baseCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  rates: z
    .array(z.object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      period: z.string().regex(/^\d{4}(-\d{2})?$/).optional().describe('Year or month the rate is for. Leave out for all other times'),
      rate: z.number().positive().describe('What one unit is worth in the base currency'),
    }))
    .optional(),
  excluded: filterSchema.optional().describe('Documents left out of every total, such as duplicates'),
  linkedOnce: z
    .object({ field: z.string(), keep: z.enum(['oldest', 'newest', 'largest']) })
    .optional()
    .describe('Count documents connected by this document link field only once'),
  ratesSource: z.object({ name: z.string(), date: z.string() }).optional().describe('Where loaded exchange rates come from'),
  income: filterSchema.optional().describe('Documents that are income rather than expenses'),
  due: z
    .object({
      field: z.string().describe('The date field that says when something is due'),
      unless: filterSchema.optional().describe('Documents that are settled, such as those with a tag for paid'),
      days: z.number().int().positive().optional().describe('How many days ahead counts as due soon. Default 14'),
    })
    .optional(),
  recurring: z
    .array(z.object({
      correspondent: z.string(),
      currency: z.string().optional(),
      amount: z.number(),
      status: z.enum(['confirmed', 'ignored', 'ended']),
      interval: z.enum(INTERVALS).optional(),
    }))
    .optional()
    .describe('What a person has said about recurring payments'),
  dismissed: z.array(z.string()).optional().describe('Hints marked as fine. Only meaningful for the archive they were made in'),
  tagSets: z.array(z.object({ name: z.string(), tags: z.array(z.string()) })).optional().describe('Groups of tags to group by'),
  requiredMetadata: z
    .array(z.object({ when: filterSchema, fields: z.array(z.string()) }))
    .optional()
    .describe('Documents matching "when" must have these fields'),
  hiddenTags: z.array(z.string()).optional().describe('Tags not shown in the table, the details and the lists to choose from'),
  display: z
    .object({
      locale: z.string().optional(),
      theme: z.enum(['light', 'dark']).optional(),
      weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]).optional(),
      csvSeparator: z.enum([',', ';']).optional(),
      recent: z.enum(['top', 'bottom', 'hidden']).optional(),
      timeline: z.boolean().optional().describe('Show the timeline above dashboards'),
      currencySigns: z.boolean().optional().describe('Write € instead of EUR'),
      start: z.string().optional().describe('What opens first: "documents" or the name of a dashboard. Default: where you left off'),
    })
    .optional(),
  views: z.array(viewSchema).optional(),
  dashboards: z.array(dashboardSchema).optional(),
  columns: columnsSchema.optional(),
})

type WithId<T> = T & { id: string }
export type Condition = z.infer<typeof conditionSchema>
export type Clause = z.infer<typeof clauseSchema>
export type Filter = Clause[]
export type Dimension = z.infer<typeof dimensionSchema>
export type Measure = z.infer<typeof measureSchema>
export type Period = (typeof PERIODS)[number]
export type Card = WithId<z.infer<typeof cardSchema>>
export type Columns = z.infer<typeof columnsSchema>
export type View = WithId<z.infer<typeof viewSchema>>
export type Dashboard = WithId<Omit<z.infer<typeof dashboardSchema>, 'cards'>> & { cards: Card[] }
export type Settings = Omit<z.infer<typeof settingsSchema>, 'views' | 'dashboards'> & {
  views?: View[]
  dashboards?: Dashboard[]
}
