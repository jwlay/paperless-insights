import type { ZodType } from 'zod'
import type { Catalog } from './catalog'
import { shift } from './dates'
import { fromPortable } from './portable'
import {
  cardSchema, dashboardSchema, settingsSchema, viewSchema,
  type Card, type Clause, type Condition, type Dashboard, type Filter, type Settings, type View,
} from './schema'

export const STORAGE_KEY = 'paperless-insights:settings'
/** What was stored before anything unreadable was dropped from it. */
export const BACKUP_KEY = 'paperless-insights:settings-backup'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'item'

/** Gives everything without an ID a stable one, and makes duplicates unique. */
function withIds<T extends { id?: string }>(items: T[], name: (item: T) => string): (T & { id: string })[] {
  const used = new Set<string>()
  return items.map((item) => {
    const base = item.id ?? slug(name(item))
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    return { ...item, id }
  })
}

/** Keeps every readable part and names the rest, so one bad entry never costs the others. */
export function parseSettings(raw: unknown): { settings: Settings; problems: string[] } {
  const problems: string[] = []
  const settings: Settings = { version: 1 }
  if (!isObject(raw)) return { settings, problems: ['not a settings object'] }
  if (raw.version !== undefined && raw.version !== 1) {
    return { settings, problems: [`version ${String(raw.version)} is newer than this app understands`] }
  }

  const items = <T,>(key: string, value: unknown, schema: ZodType<T>): T[] => {
    if (!Array.isArray(value)) {
      problems.push(`${key} is not a list`)
      return []
    }
    return value.flatMap((item, i) => {
      const parsed = schema.safeParse(item)
      if (parsed.success) return [parsed.data]
      const issue = parsed.error.issues[0]
      problems.push(`${key}, number ${i + 1}: ${[issue.path.join('.'), issue.message].filter(Boolean).join(': ')}`)
      return []
    })
  }

  const { shape } = settingsSchema
  for (const key of ['baseCurrency', 'ratesSource', 'excluded', 'linkedOnce', 'income', 'due', 'dismissed', 'display', 'columns', 'hiddenTags'] as const) {
    if (raw[key] === undefined) continue
    // Switched off here, although the mounted file has it.
    if (raw[key] === null) {
      Object.assign(settings, { [key]: null })
      continue
    }
    const parsed = shape[key].safeParse(raw[key])
    if (parsed.success) Object.assign(settings, { [key]: parsed.data })
    else problems.push(`${key}: ${parsed.error.issues[0].message}`)
  }
  for (const key of ['rates', 'tagSets', 'requiredMetadata', 'recurring'] as const) {
    if (raw[key] === undefined) continue
    Object.assign(settings, { [key]: items(key, raw[key], shape[key].unwrap().element as ZodType<unknown>) })
  }
  if (raw.views !== undefined) settings.views = withIds(items('views', raw.views, viewSchema), (v) => v.name) as View[]
  if (raw.dashboards !== undefined) {
    const lists = Array.isArray(raw.dashboards)
      ? raw.dashboards.map((d) =>
          isObject(d) ? { ...d, cards: withIds(items(`cards of “${String(d.name)}”`, d.cards, cardSchema), (c) => c.title ?? c.kind) } : d,
        )
      : raw.dashboards
    settings.dashboards = withIds(items('dashboards', lists, dashboardSchema), (d) => d.name) as Dashboard[]
  }
  return { settings, problems }
}

/** Own changes win over the mounted file, setting by setting. */
export const mergeLayers = (file: Settings, own: Settings): Settings =>
  Object.fromEntries(Object.entries({ ...file, ...own }).filter(([, value]) => value != null)) as Settings

// ---- import ----------------------------------------------------------------

const LISTS = { views: 'view', dashboards: 'dashboard', tagSets: 'tag set', rates: 'exchange rate', requiredMetadata: 'metadata rule', recurring: 'decision on recurring payments' } as const
type ListKey = keyof typeof LISTS
const PLURALS: Partial<Record<ListKey, string>> = { recurring: 'decisions on recurring payments' }
const identity = (key: ListKey, item: unknown): string => {
  const o = item as { name?: string; currency?: string; period?: string; correspondent?: string; amount?: number }
  if (key === 'recurring') return `${o.correspondent} ${o.currency} ${o.amount}`
  return key === 'rates' ? `${o.currency} ${o.period ?? ''}` : (o.name ?? JSON.stringify(item))
}

/** Adds what is new and replaces what has the same name. */
export function mergeImport(current: Settings, incoming: Settings): Settings {
  // What replaces something of the same name takes over its ID, so that every
  // card pointing there still does; cards in the file follow to the new ID.
  const newId = new Map<string, string>()
  const adopt = <T extends { id: string; name: string }>(old: T[] | undefined, items: T[] | undefined, moved?: Map<string, string>) => {
    if (!items) return undefined
    const taken = new Set(old?.map((o) => o.id))
    const used = new Set<string>()
    return items.map((item) => {
      const same = old?.find((o) => o.name === item.name && !used.has(o.id))
      let id = same?.id ?? item.id
      for (let n = 2; !same && (taken.has(id) || used.has(id)); n++) id = `${item.id}-${n}`
      used.add(id)
      moved?.set(item.id, id)
      return { ...item, id }
    })
  }
  const views = adopt(current.views, incoming.views, newId)
  const dashboards = adopt(current.dashboards, incoming.dashboards)?.map((d) => ({
    ...d,
    cards: d.cards.map((c) => (c.view ? { ...c, view: newId.get(c.view) ?? current.views?.find((v) => v.name === c.view)?.id ?? c.view } : c)),
  }))
  incoming = { ...incoming, ...(views && { views }), ...(dashboards && { dashboards }) }
  const result: Settings = { ...current, ...incoming }
  if (current.dismissed && incoming.dismissed) result.dismissed = [...new Set([...current.dismissed, ...incoming.dismissed])]
  for (const key of Object.keys(LISTS) as ListKey[]) {
    if (!current[key] || !incoming[key]) continue
    const names = new Set(incoming[key].map((i) => identity(key, i)))
    const kept = (current[key] as unknown[]).filter((i) => !names.has(identity(key, i)))
    Object.assign(result, { [key]: [...kept, ...incoming[key]] })
  }
  if (result.views) result.views = withIds(result.views, (v) => v.name)
  if (result.dashboards) result.dashboards = withIds(result.dashboards, (d) => d.name)
  return result
}

/** By currency, because a table of monthly rates has hundreds of entries. */
function describeRates(identities: string[]): string {
  const periods = new Map<string, string[]>()
  for (const [currency, period] of identities.map((i) => i.split(' '))) periods.set(currency, [...(periods.get(currency) ?? []), period || 'any time'])
  return [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([currency, list]) => `${currency} (${list.length > 3 ? list.length : list.sort().join(', ')})`).join(', ')
}

/** What an import would do, in words. */
export function describeChanges(before: Settings, after: Settings): string[] {
  const lines: string[] = []
  for (const key of Object.keys(LISTS) as ListKey[]) {
    const old = new Map(((before[key] ?? []) as unknown[]).map((i) => [identity(key, i), JSON.stringify(i)]))
    const next = new Map(((after[key] ?? []) as unknown[]).map((i) => [identity(key, i), JSON.stringify(i)]))
    const added = [...next.keys()].filter((k) => !old.has(k))
    const removed = [...old.keys()].filter((k) => !next.has(k))
    const changed = [...next].filter(([k, v]) => old.has(k) && old.get(k) !== v).map(([k]) => k)
    for (const [verb, list] of [['Add', added], ['Replace', changed], ['Remove', removed]] as const) {
      if (!list.length) continue
      const what = list.length === 1 ? LISTS[key] : (PLURALS[key] ?? `${LISTS[key]}s`)
      lines.push(`${verb} ${list.length} ${what}${key === 'requiredMetadata' || key === 'recurring' ? '' : `: ${key === 'rates' ? describeRates(list) : list.join(', ')}`}`)
    }
  }
  const labels = { baseCurrency: 'base currency', ratesSource: 'source of the exchange rates', income: 'what counts as income', due: 'due dates', dismissed: 'hints marked as fine', excluded: 'documents left out of totals', linkedOnce: 'linked documents', hiddenTags: 'hidden tags', display: 'language and display', columns: 'table columns' }
  for (const [key, label] of Object.entries(labels) as [keyof typeof labels, string][]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) lines.push(`Change ${label}`)
  }
  return lines
}

// ---- settings of earlier versions ------------------------------------------

const LEGACY = {
  charts: 'paperless-insights:dashboard-charts:v2',
  views: 'paperless-insights:saved-views',
  columns: 'paperless-insights:columns',
  shelf: 'paperless-insights:shelf',
}

const LEGACY_COLUMNS: Record<string, string> = { createdDate: 'created', originalFileName: 'fileName' }
const legacyRef = (colId: string) => LEGACY_COLUMNS[colId] ?? colId.replace(/^customField:/, 'cf:')

type LegacyDimension = { kind?: string; key?: string; fieldId?: number }
function legacyDimension(d: LegacyDimension | undefined) {
  if (d?.kind === 'customField') return { field: `cf:${d.fieldId}` }
  if (d?.key === 'month' || d?.key === 'year') return { field: 'created', period: d.key }
  return { field: d?.key === 'tag' ? 'tags' : (d?.key ?? 'correspondent') }
}

function legacyCard(raw: unknown): unknown {
  if (!isObject(raw)) return raw
  const c = raw as Record<string, unknown> & { metric?: { kind?: string; fieldId?: number; currency?: string | null } }
  const base = { id: c.id, title: c.title }
  // null meant "add up every currency"; now it means "the most common one".
  const currency = (value: unknown) => (typeof value === 'string' ? { currency: value } : {})
  const measure =
    c.metric?.kind === 'sum' ? { agg: 'sum', field: `cf:${c.metric.fieldId}` } : { agg: 'count' }
  switch (c.kind) {
    case 'grouped':
      return {
        ...base, kind: 'chart', visual: c.visual, measure, ...currency(c.metric?.currency),
        groupBy: legacyDimension(c.dimension as LegacyDimension),
        ...(typeof c.limit === 'number' && { limit: c.limit }),
        ...(c.visual === 'line' && { width: 'full' }),
      }
    case 'stacked-bar':
      return {
        ...base, kind: 'chart', visual: 'bar', measure, ...currency(c.metric?.currency), width: 'full',
        groupBy: legacyDimension(c.primary as LegacyDimension), splitBy: legacyDimension(c.stack as LegacyDimension),
      }
    case 'largest-values':
      return { ...base, kind: 'largest', measure: { agg: 'sum', field: `cf:${c.fieldId}` }, ...currency(c.currency) }
    case 'currency-distribution':
      return { ...base, kind: 'chart', visual: 'pie', measure: { agg: 'count' }, groupBy: { field: `cf:${c.fieldId}` }, hideNone: true }
    case 'added-over-time':
      return { ...base, kind: 'chart', visual: 'bar', measure: { agg: 'count' }, groupBy: { field: 'added', period: 'month' }, width: 'full' }
    case 'missing-fields':
      return { ...base, kind: 'chart', visual: 'bar', measure: { agg: 'count' }, groupBy: { field: 'missing' }, hideNone: true }
    case 'activity-calendar':
      return { ...base, kind: 'calendar', dateField: c.field === 'created' ? 'created' : 'added', width: 'full' }
    default:
      return raw
  }
}

/** One AG Grid column filter as conditions of our own. */
function legacyConditions(colId: string, model: unknown, catalog: Catalog, problems: string[]): Clause[] {
  if (!isObject(model)) return []
  if (typeof model.operator === 'string') {
    const parts = (Array.isArray(model.conditions) ? model.conditions : [model.condition1, model.condition2]).flatMap(
      (m) => legacyConditions(colId, m, catalog, problems),
    )
    return model.operator === 'OR' ? [{ any: parts as Condition[] }] : parts
  }
  const ref = legacyRef(colId)
  const field = catalog.byRef.get(ref)
  const type = String(model.type)
  if (type === 'blank') return [{ field: ref, op: 'empty' }]
  if (type === 'notBlank') return [{ field: ref, op: 'set' }]
  const text = String(model.filter ?? '')
  const negative = type === 'notContains' || type === 'notEqual'
  switch (field?.type) {
    case 'tags':
    case 'choice': {
      const lower = text.toLowerCase()
      const values = field.options
        .filter(({ label }) => (/equal/i.test(type) ? label.toLowerCase() === lower : label.toLowerCase().includes(lower)))
        .map((o) => o.id)
      return [{ field: ref, op: negative ? 'noneOf' : 'anyOf', values }]
    }
    case 'date': {
      const from = String(model.dateFrom ?? '').slice(0, 10)
      const to = String(model.dateTo ?? '').slice(0, 10)
      if (type === 'equals') return [{ field: ref, op: 'between', from, to: from }]
      if (type === 'greaterThan') return [{ field: ref, op: 'between', from: shift(from, { days: 1 }) }]
      if (type === 'lessThan') return [{ field: ref, op: 'between', to: shift(from, { days: -1 }) }]
      if (type === 'inRange') return [{ field: ref, op: 'between', from, to }]
      break
    }
    case 'money':
    case 'number': {
      const value = Number(model.filter)
      if (type === 'equals') return [{ field: ref, op: 'equal', value }]
      if (type === 'greaterThan') return [{ field: ref, op: 'greater', value }]
      if (type === 'lessThan') return [{ field: ref, op: 'less', value }]
      if (type === 'greaterThanOrEqual') return [{ field: ref, op: 'between', min: value }]
      if (type === 'lessThanOrEqual') return [{ field: ref, op: 'between', max: value }]
      if (type === 'inRange') return [{ field: ref, op: 'between', min: value, max: Number(model.filterTo) }]
      break
    }
    case 'boolean':
      return [{ field: ref, op: text.toLowerCase().startsWith('n') ? 'no' : 'yes' }]
    case 'text':
    case 'link':
      return [{ field: ref, op: negative ? 'notContains' : 'contains', text }]
  }
  problems.push(`a filter on “${field?.label ?? colId}” in a saved view`)
  return []
}

function legacyView(raw: unknown, catalog: Catalog, problems: string[]): unknown {
  if (!isObject(raw)) return raw
  const filter: Filter = Object.entries(isObject(raw.filterModel) ? raw.filterModel : {}).flatMap(([colId, model]) =>
    legacyConditions(colId, model, catalog, problems),
  )
  const range = raw.range as { from?: string; to?: string } | null | undefined
  if (range?.from && range.to) {
    filter.push({ field: 'created', op: 'between', from: `${range.from}-01`, to: shift(shift(`${range.to}-01`, { months: 1 }), { days: -1 }) })
  }
  if (raw.builtInView && raw.builtInView !== 'all') filter.push(...builtInFilter(String(raw.builtInView), catalog))
  const sort = Array.isArray(raw.sortModel) ? raw.sortModel.map((s) => ({ ...s, colId: legacyRef(String(s?.colId)) })) : undefined
  return { id: raw.id, name: raw.name, filter, ...(raw.quickFilterText ? { search: raw.quickFilterText } : {}), ...(sort && { sort }) }
}

export function builtInFilter(id: string, catalog: Catalog): Filter {
  if (id === 'missing') return [{ field: 'missing', op: 'set' }]
  if (id === 'last30') return [{ field: 'added', op: 'relative', period: 'last30Days' }]
  if (id === 'inbox') {
    return [{ field: 'tags', op: 'anyOf', values: catalog.tags.filter((t) => t.isInbox).map((t) => String(t.id)) }]
  }
  return []
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function readJson(store: Store, key: string, problems: string[]): unknown {
  const text = store.getItem(key)
  if (text === null) return undefined
  try {
    return JSON.parse(text)
  } catch {
    problems.push('the stored text is damaged')
    return undefined
  }
}

/** Loads this browser's own settings, taking over those of earlier versions once. */
export function loadOwn(store: Store, catalog: Catalog): { settings: Settings; problems: string[] } {
  const problems: string[] = []
  const stored = readJson(store, STORAGE_KEY, problems)
  let result: { settings: Settings; problems: string[] }
  let original: unknown = store.getItem(STORAGE_KEY)

  if (stored !== undefined || problems.length) {
    result = stored === undefined ? { settings: { version: 1 }, problems: [] } : parseSettings(stored)
  } else {
    const legacyKeys = Object.values(LEGACY).filter((key) => store.getItem(key) !== null)
    if (legacyKeys.length === 0) return { settings: { version: 1 }, problems }
    original = Object.fromEntries(legacyKeys.map((key) => [key, store.getItem(key)]))
    const charts = readJson(store, LEGACY.charts, problems)
    const views = readJson(store, LEGACY.views, problems)
    const columns = readJson(store, LEGACY.columns, problems)
    const shelf = store.getItem(LEGACY.shelf)
    result = parseSettings({
      ...(charts !== undefined && charts !== null && {
        dashboards: [{ id: 'overview', name: 'Overview', cards: Array.isArray(charts) ? charts.map(legacyCard) : charts }],
      }),
      ...(views !== undefined && { views: Array.isArray(views) ? views.map((v) => legacyView(v, catalog, problems)) : views }),
      ...(isObject(columns) && { columns: { visible: Object.fromEntries(Object.entries(columns).map(([k, v]) => [legacyRef(k), v])) } }),
      ...(shelf === 'hidden' && { display: { recent: 'hidden' } }),
    })
    // A dashboard that lost all its charts to damage is better replaced by the defaults.
    if (result.settings.dashboards?.every((d) => d.cards.length === 0) && result.problems.length) delete result.settings.dashboards
    store.setItem(STORAGE_KEY, JSON.stringify(result.settings))
    for (const key of legacyKeys) store.removeItem(key)
  }

  problems.push(...result.problems)
  if (problems.length) {
    store.setItem(BACKUP_KEY, typeof original === 'string' ? original : JSON.stringify(original))
    store.setItem(STORAGE_KEY, JSON.stringify(result.settings))
  }
  return { settings: result.settings, problems }
}

/** The mounted file, with its names turned into this archive's IDs. */
export function loadFile(raw: unknown, catalog: Catalog): { settings: Settings; problems: string[] } {
  if (raw === undefined || raw === null) return { settings: { version: 1 }, problems: [] }
  const { settings, problems } = parseSettings(raw)
  const resolved = fromPortable(settings, catalog)
  return { settings: resolved.settings, problems: [...problems, ...resolved.notFound.map((n) => `${n} was not found in Paperless`)] }
}

export type { Card }
