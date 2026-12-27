import { drillSchema, type DrillState } from './drill'
import { filterSchema, type Filter } from './schema'

/** What a link or a reload brings back. Kept after the #, so it never reaches a server log. */
export interface UrlState {
  tab: 'documents' | 'dashboard'
  dashboard?: string
  filter: Filter
  search: string
  /** Search the text of the documents too. */
  inText?: boolean
  view?: string
  /** Count documents that are normally left out of totals. */
  includeExcluded: boolean
  /** What lies over the page: a correspondent, the list behind a number, the inbox review, a document. */
  sender?: string
  list?: DrillState
  review?: boolean
  doc?: number
}
export const NOTHING_OPEN = { sender: undefined, list: undefined, review: undefined, doc: undefined } as const

/** JSON that must fit a schema; a mangled link opens the page without it. */
function parsed<T>(text: string | null, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }): T | undefined {
  try {
    const result = schema.safeParse(JSON.parse(text ?? 'null'))
    return result.success ? result.data : undefined
  } catch {
    return undefined
  }
}

export function parseHash(hash: string): UrlState {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const [tab, dashboard] = path.split('/')
  const params = new URLSearchParams(query)
  const doc = Number(params.get('d'))
  return {
    tab: tab === 'dashboard' ? 'dashboard' : 'documents',
    dashboard: dashboard ? safeDecode(dashboard) : undefined,
    filter: parsed(params.get('f'), filterSchema) ?? [],
    search: params.get('q') ?? '',
    inText: params.get('t') === '1' || undefined,
    view: params.get('v') ?? undefined,
    includeExcluded: params.get('all') === '1',
    sender: params.get('s') ?? undefined,
    list: parsed(params.get('l'), drillSchema),
    review: params.get('r') === '1' || undefined,
    doc: Number.isInteger(doc) && doc > 0 ? doc : undefined,
  }
}

function safeDecode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return undefined
  }
}

export function toHash(state: UrlState): string {
  const params = new URLSearchParams()
  if (state.filter.length) params.set('f', JSON.stringify(state.filter))
  if (state.search) params.set('q', state.search)
  if (state.search && state.inText) params.set('t', '1')
  if (state.view) params.set('v', state.view)
  if (state.includeExcluded) params.set('all', '1')
  if (state.sender) params.set('s', state.sender)
  if (state.list) params.set('l', JSON.stringify(state.list))
  if (state.review) params.set('r', '1')
  if (state.doc) params.set('d', String(state.doc))
  const path = state.tab === 'dashboard' && state.dashboard ? `dashboard/${encodeURIComponent(state.dashboard)}` : state.tab
  return `#/${path}${params.size ? `?${params}` : ''}`
}
