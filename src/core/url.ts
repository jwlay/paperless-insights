import { filterSchema, type Filter } from './schema'

/** What a link or a reload brings back. Kept after the #, so it never reaches a server log. */
export interface UrlState {
  tab: 'documents' | 'dashboard'
  dashboard?: string
  filter: Filter
  search: string
  view?: string
  /** Count documents that are normally left out of totals. */
  includeExcluded: boolean
}

export function parseHash(hash: string): UrlState {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const [tab, dashboard] = path.split('/')
  const params = new URLSearchParams(query)
  let filter: Filter = []
  try {
    const parsed = filterSchema.safeParse(JSON.parse(params.get('f') ?? '[]'))
    if (parsed.success) filter = parsed.data
  } catch {
    // A mangled link opens the page without its filter.
  }
  return {
    tab: tab === 'dashboard' ? 'dashboard' : 'documents',
    dashboard: dashboard ? safeDecode(dashboard) : undefined,
    filter,
    search: params.get('q') ?? '',
    view: params.get('v') ?? undefined,
    includeExcluded: params.get('all') === '1',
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
  if (state.view) params.set('v', state.view)
  if (state.includeExcluded) params.set('all', '1')
  const path = state.tab === 'dashboard' && state.dashboard ? `dashboard/${encodeURIComponent(state.dashboard)}` : state.tab
  return `#/${path}${params.size ? `?${params}` : ''}`
}
