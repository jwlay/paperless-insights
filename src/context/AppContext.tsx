import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTextSearch, type Archive } from '@/api/queries'
import { viewDocuments, type Context } from '@/core/aggregate'
import { findAttention, type Attention } from '@/core/attention'
import { defaultDashboards, mostUsed } from '@/core/defaults'
import { drillEntries, encodeIds, type DrillState, type Unit } from '@/core/drill'
import { applyFilter, clearSearchCache, corrections } from '@/core/filter'
import { rebase } from '@/core/merge'
import type { Clause, Columns, Dashboard, Filter, Settings, View } from '@/core/schema'
import { STORAGE_KEY, loadFile, loadOwn, mergeLayers, parseSettings } from '@/core/settings'
import { excludedFromTotals, ruleGaps, type Entry } from '@/core/totals'
import { NOTHING_OPEN, parseHash, toHash, type UrlState } from '@/core/url'
import { setCurrencySigns, setLocale } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'

export interface Drill {
  title: string
  entries: Entry[]
  /** How to read their amounts; without it documents are only counted. */
  unit?: Unit
  /** For averages and the like, where the total is not the sum. */
  total?: number | null
}

export type Sort = NonNullable<View['sort']>

interface Toast {
  text: string
  undo?: () => void
}

interface AppContextValue extends Context {
  /** Settings of this browser only, without the mounted file and defaults. */
  own: Settings
  hasFile: boolean
  fileSettings: Settings
  /** The mounted file as it was when this browser last agreed with it, if it changed since. */
  sharedBefore: Settings | null
  acceptShared: () => void
  updateSettings: (patch: Partial<Settings>, undoText?: string) => void
  replaceSettings: (next: Settings, undoText?: string) => void
  problems: string[]
  dismissProblems: () => void

  url: UrlState
  setUrl: (patch: Partial<UrlState>, replace?: boolean) => void
  setFilter: (filter: Filter) => void
  /** Narrows the page by one more condition, unless it already does. */
  addFilter: (clause: Clause) => void
  clearFilters: () => void
  view: View | undefined
  applyView: (view: View) => void
  /** Sorting of the table; undefined means as the view or the default has it. */
  sort: Sort | undefined
  setSort: (sort: Sort | undefined) => void
  /** Of the active view if it keeps its own, else the general ones. */
  columns: Columns
  setColumns: (columns: Columns | undefined) => void

  /** What the page filter and search leave over. */
  filtered: NormalizedDocument[]
  /** The same, limited by the dashboard that is open. */
  onPage: NormalizedDocument[]
  /** How the search went beyond titles and metadata. */
  textSearch: { more: number; pending: boolean; failed: boolean; meant: Map<string, string[]> }
  /** Those of `onPage` that totals normally leave out. */
  leftOut: NormalizedDocument[]
  /** All that totals normally leave out, whether or not they are counted right now. */
  settled: Set<number>
  /** The fields this archive is mostly read by. */
  keyFields: { money?: string; category?: string; due?: string }
  attention: Attention[]
  dismiss: (key: string) => void
  /** Whether a search inside documents that a view needs is still running or failed. */
  viewState: (view: View) => 'ready' | 'pending' | 'failed'
  dashboards: Dashboard[]
  dashboard: Dashboard | undefined
  saveDashboard: (dashboard: Dashboard, undoText?: string) => void

  selected: NormalizedDocument | undefined
  /** `sequence` is what previous and next move through. */
  select: (id: number, sequence?: number[]) => void
  sequence: number[]
  drill: Drill | null
  setDrill: (drill: Drill) => void
  openSender: (id: string) => void
  openReview: (id: number) => void
  /** Closes the document, or the list or page that lies over everything. */
  close: () => void
  closeDocument: () => void
  toast: Toast | null
  setToast: (toast: Toast | null) => void
  dark: boolean
}

/** The last page and dashboard, to start there next time. */
const LAST_KEY = 'paperless-insights:last'
/** The mounted file as this browser last agreed with it. */
const SHARED_KEY = 'paperless-insights:shared-seen'
const TEXT_SEARCH_FROM = 3

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch (cause) {
    console.error(`Could not save ${key}:`, cause)
  }
}

const NO_COLUMNS: Columns = {}

const AppContext = createContext<AppContextValue | null>(null)

const subscribeHash = (listener: () => void) => {
  window.addEventListener('popstate', listener)
  window.addEventListener('hashchange', listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener('hashchange', listener)
  }
}
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
const subscribeDark = (listener: () => void) => {
  darkQuery.addEventListener('change', listener)
  return () => darkQuery.removeEventListener('change', listener)
}

/** Opens where the setup says, or where this browser left off. Links win over both. */
function goToStart(settings: Settings) {
  if (window.location.hash.length > 2) return
  const start = settings.display?.start
  const named = settings.dashboards?.find((d) => d.name === start || d.id === start)
  const last = start && start !== 'last' ? (named ? toHash({ ...parseHash(''), tab: 'dashboard', dashboard: named.id }) : '') : readStorage(LAST_KEY)
  if (last?.startsWith('#/')) window.history.replaceState(null, '', last)
}

const over = () => Number((window.history.state as { over?: number } | null)?.over ?? 0)

export function AppProvider({ archive, children }: { archive: Archive; children: ReactNode }) {
  const { catalog } = archive
  const file = useMemo(() => loadFile(archive.file, catalog), [archive.file, catalog])
  const [{ settings: own, problems: ownProblems }, setOwn] = useState(() => loadOwn(localStorage, catalog))
  const [dismissed, setDismissed] = useState(false)
  const settings = useMemo(() => mergeLayers(file.settings, own), [file, own])
  const [toast, setToast] = useState<Toast | null>(null)
  useState(() => goToStart(settings))

  // ---- settings
  // What this tab last knew, ahead of rendering, so that two changes in a row add up.
  const known = useRef(own)
  const adopt = useCallback((next: Settings) => {
    known.current = next
    setOwn((prev) => ({ ...prev, settings: next }))
  }, [])
  /** Writes the step from `base` to `next` over whatever is stored by now. */
  const store = useCallback(
    (base: Settings, next: Settings) => {
      let current = known.current
      try {
        const text = localStorage.getItem(STORAGE_KEY)
        if (text) current = parseSettings(JSON.parse(text)).settings
      } catch {
        // Unreadable: this tab's own copy is the better one.
      }
      const merged = rebase(base, current, next)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
      } catch (cause) {
        console.error('Could not save settings:', cause)
        setToast({ text: 'This change could not be saved in the browser. Its storage may be full or blocked.' })
      }
      adopt(merged)
    },
    [adopt],
  )
  // Other tabs write to the same place.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return
      try {
        adopt(e.newValue ? parseSettings(JSON.parse(e.newValue)).settings : { version: 1 })
      } catch (cause) {
        console.error('Could not read the change from another tab:', cause)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [adopt])

  const replaceSettings = useCallback(
    (next: Settings, undoText?: string) => {
      const before = known.current
      store(before, next)
      // Undoes this step only, not what happened since.
      if (undoText) setToast({ text: undoText, undo: () => store(next, before) })
    },
    [store],
  )
  const updateSettings = useCallback(
    (patch: Partial<Settings>, undoText?: string) => {
      const next = { ...known.current, ...patch } as Record<string, unknown>
      for (const key of Object.keys(patch) as (keyof Settings)[]) {
        if (patch[key] !== undefined) continue
        // Null switches off what the mounted file has; otherwise there is nothing to say.
        if (file.settings[key] === undefined) delete next[key]
        else next[key] = null
      }
      replaceSettings(next as Settings, undoText)
    },
    [file, replaceSettings],
  )

  const sharedNow = useMemo(() => JSON.stringify(file.settings), [file])
  const [sharedSeen, setSharedSeen] = useState(() => readStorage(SHARED_KEY))
  const sharedBefore = useMemo((): Settings | null => {
    if (archive.file == null || !sharedSeen || sharedSeen === sharedNow) return null
    const before = JSON.parse(sharedSeen) as Settings
    // Whatever has no own version here follows the file by itself.
    const hidden = (Object.keys(own) as (keyof Settings)[]).filter((k) => k !== 'version' && JSON.stringify(before[k]) !== JSON.stringify(file.settings[k]))
    return hidden.length ? before : null
  }, [archive.file, sharedSeen, sharedNow, own, file])
  const acceptShared = useCallback(() => setSharedSeen(sharedNow), [sharedNow])
  // Nothing of its own stands in the way, so the new file simply applies.
  if (archive.file != null && !sharedBefore && sharedSeen !== sharedNow) setSharedSeen(sharedNow)
  useEffect(() => {
    if (archive.file != null && sharedSeen) writeStorage(SHARED_KEY, sharedSeen)
  }, [archive.file, sharedSeen])

  // Set while rendering, because everything below formats with it.
  const format = `${settings.display?.locale ?? ''} ${settings.display?.currencySigns ?? false}`
  const [applied, setApplied] = useState<string | null>(null)
  if (applied !== format) {
    setLocale(settings.display?.locale)
    setCurrencySigns(settings.display?.currencySigns ?? false)
    clearSearchCache()
    setApplied(format)
  }
  const systemDark = useSyncExternalStore(subscribeDark, () => darkQuery.matches)
  const dark = settings.display?.theme ? settings.display.theme === 'dark' : systemDark
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.lang = 'en'
  }, [dark])

  // ---- address
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash)
  const url = useMemo(() => parseHash(hash), [hash])
  const lastFiltered = useRef(0)
  const go = useCallback((patch: Partial<UrlState>, how: 'push' | 'replace' | 'open') => {
    const next = toHash({ ...parseHash(window.location.hash), ...patch })
    if (next === window.location.hash) return
    if (how === 'replace') window.history.replaceState(window.history.state, '', next)
    // Counts what lies over the page, so that closing can go back instead of adding a step.
    else window.history.pushState(how === 'open' ? { over: over() + 1 } : null, '', next)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [])
  const setUrl = useCallback(
    (patch: Partial<UrlState>, replace = false) => {
      // Typing into a filter is one step back, not one per letter.
      if (Object.keys(patch).join() === 'filter') {
        replace ||= Date.now() - lastFiltered.current < 1000
        lastFiltered.current = Date.now()
      }
      go(patch, replace ? 'replace' : 'push')
    },
    [go],
  )
  const goBack = useCallback(
    (steps: number, otherwise: Partial<UrlState>) => {
      if (over() >= steps) window.history.go(-steps)
      else go(otherwise, 'replace')
    },
    [go],
  )
  useEffect(() => {
    writeStorage(LAST_KEY, toHash({ ...parseHash(''), tab: url.tab, dashboard: url.dashboard }))
  }, [url.tab, url.dashboard])

  // ---- documents
  const all = useMemo(
    () =>
      settings.requiredMetadata?.length
        ? archive.documents.map((doc) => ({
            ...doc,
            gaps: [...new Set([...doc.gaps, ...ruleGaps(doc, settings, catalog)])],
          }))
        : archive.documents,
    [archive.documents, settings, catalog],
  )
  const settled = useMemo(() => excludedFromTotals(all, settings, catalog), [all, settings, catalog])
  const none = useMemo(() => new Set<number>(), [])
  const excluded = url.includeExcluded ? none : settled

  // Paperless is asked once typing pauses, and for every view that needs it.
  const typed = url.search.trim()
  const [asked, setAsked] = useState(typed)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed), 350)
    return () => clearTimeout(timer)
  }, [typed])
  const inViews = settings.views?.filter((v) => v.inText && v.search?.trim()).map((v) => v.search!.trim()) ?? []
  const { hits: textHits, pending, failed } = useTextSearch([
    ...new Set([...(asked === typed && (typed.length >= TEXT_SEARCH_FROM || (url.inText && typed)) ? [typed] : []), ...inViews]),
  ])
  const ctx = useMemo((): Context => ({ catalog, settings, all, excluded, textHits }), [catalog, settings, all, excluded, textHits])

  const filtered = useMemo(
    () => viewDocuments(all, { filter: url.filter, search: url.search, inText: url.inText }, ctx),
    // `applied` stands for the locale, which decides what displayed text is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx, url.filter, url.search, url.inText, applied],
  )
  const more = useMemo(
    () => (typed && !url.inText && textHits.has(typed) ? viewDocuments(all, { filter: url.filter, search: url.search, inText: true }, ctx).length - filtered.length : 0),
    [typed, url.inText, url.filter, url.search, textHits, all, ctx, filtered],
  )
  const meant = useMemo(() => corrections(all, url.search), [all, url.search])
  const view = settings.views?.find((v) => v.id === url.view)
  const [sort, setSort] = useState<Sort>()

  const dashboards = useMemo(
    () => (settings.dashboards?.length ? settings.dashboards : defaultDashboards(catalog, archive.documents)),
    [settings.dashboards, catalog, archive.documents],
  )
  const dashboard = dashboards.find((d) => d.id === url.dashboard) ?? dashboards[0]
  const onPage = useMemo(
    () => (url.tab === 'dashboard' && dashboard?.filter ? applyFilter(filtered, dashboard.filter, catalog) : filtered),
    [url.tab, dashboard, filtered, catalog],
  )
  const leftOut = useMemo(() => onPage.filter((d) => settled.has(d.id)), [onPage, settled])
  const due = settings.due?.field
  const keyFields = useMemo(
    () => ({ money: mostUsed(catalog, archive.documents, ['money'])?.ref, category: mostUsed(catalog, archive.documents, ['choice'])?.ref, due }),
    [catalog, archive.documents, due],
  )
  const attention = useMemo(() => findAttention(all, settings, catalog, settled), [all, settings, catalog, settled])

  // ---- what lies over the page
  const [stored, setStored] = useState<number[]>([])
  const drill = useMemo(
    (): Drill | null => (url.list ? { title: url.list.title, unit: url.list.unit, total: url.list.total, entries: drillEntries(url.list, all, settings, catalog) } : null),
    [url.list, all, settings, catalog],
  )
  const select = useCallback(
    (id: number, sequence?: number[]) => {
      if (sequence) setStored(sequence)
      go({ doc: id }, parseHash(window.location.hash).doc ? 'replace' : 'open')
    },
    [go],
  )
  const selected = url.doc === undefined ? undefined : all.find((d) => d.id === url.doc)
  // After a reload only the document itself is known.
  const sequence = useMemo(
    () => (url.doc === undefined || stored.includes(url.doc) ? stored : drill ? drill.entries.map((e) => e.doc.id) : []),
    [url.doc, stored, drill],
  )

  const value: AppContextValue = {
    ...ctx,
    own,
    hasFile: archive.file != null,
    fileSettings: file.settings,
    sharedBefore,
    acceptShared,
    updateSettings,
    replaceSettings,
    problems: dismissed ? [] : [...file.problems.map((p) => `Mounted file: ${p}`), ...ownProblems],
    dismissProblems: () => setDismissed(true),
    url,
    setUrl,
    setFilter: (filter) => setUrl({ filter }),
    addFilter: (clause) => {
      const isNew = !url.filter.some((c) => JSON.stringify(c) === JSON.stringify(clause))
      setUrl({ ...(isNew && { filter: [...url.filter, clause] }), ...(url.list || url.sender ? NOTHING_OPEN : {}) })
    },
    clearFilters: () => {
      setSort(undefined)
      setUrl({ filter: [], search: '', inText: undefined, view: undefined })
    },
    view,
    applyView: (next) => {
      setSort(undefined)
      setUrl({ filter: next.filter, search: next.search ?? '', inText: next.inText, view: next.id })
    },
    sort: sort ?? view?.sort,
    setSort,
    columns: view?.columns ?? settings.columns ?? NO_COLUMNS,
    setColumns: (columns) =>
      view?.columns
        ? updateSettings({ views: settings.views!.map((v) => (v.id === view.id ? { ...v, columns: columns ?? {} } : v)) })
        : updateSettings({ columns: columns ?? {} }),
    filtered,
    onPage,
    textSearch: { more, pending: typed.length >= TEXT_SEARCH_FROM && (asked !== typed || pending.has(typed)), failed: failed.has(typed), meant },
    leftOut,
    settled,
    keyFields,
    attention,
    dismiss: (key) => updateSettings({ dismissed: [...(settings.dismissed ?? []), key] }, 'Marked as fine'),
    viewState: (v) => (!v.inText || !v.search?.trim() || textHits.has(v.search.trim()) ? 'ready' : failed.has(v.search.trim()) ? 'failed' : 'pending'),
    dashboards,
    dashboard,
    saveDashboard: (next, undoText = 'The dashboard was changed') =>
      updateSettings({ dashboards: dashboards.map((d) => (d.id === next.id ? next : d)) }, undoText),
    selected,
    select,
    sequence,
    drill,
    setDrill: ({ title, entries, unit, total }) => {
      const list: DrillState = { title, ids: encodeIds(entries.map((e) => e.doc.id)), ...(unit && { unit }), ...(total != null && { total }) }
      go({ ...NOTHING_OPEN, list }, 'open')
    },
    openSender: (id) => go({ ...NOTHING_OPEN, sender: id }, 'open'),
    openReview: (id) => go({ ...NOTHING_OPEN, review: true, doc: id }, 'open'),
    close: () => goBack((url.list || url.sender) && url.doc ? 2 : 1, NOTHING_OPEN),
    closeDocument: () => goBack(1, { doc: undefined }),
    toast,
    setToast,
    dark,
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

/** For cards being edited: shows them, but nothing opens over the dialog. */
export function PreviewProvider({ children }: { children: ReactNode }) {
  const app = useApp()
  return <AppContext.Provider value={{ ...app, select: () => {}, setDrill: () => {}, openSender: () => {}, openReview: () => {} }}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
