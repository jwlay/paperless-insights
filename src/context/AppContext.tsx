import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Archive } from '@/api/queries'
import type { Context } from '@/core/aggregate'
import { defaultDashboards } from '@/core/defaults'
import { applyFilter, clearSearchCache, searchDocuments } from '@/core/filter'
import type { Clause, Columns, Dashboard, Filter, Settings, View } from '@/core/schema'
import { STORAGE_KEY, loadFile, loadOwn, mergeLayers } from '@/core/settings'
import { excludedFromTotals, ruleGaps, type Entry } from '@/core/totals'
import { parseHash, toHash, type UrlState } from '@/core/url'
import { setLocale } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'

export interface Drill {
  title: string
  entries: Entry[]
  /** How to write the total; without it only documents are counted. */
  format?: (total: number) => string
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
  /** Those of them that totals normally leave out. */
  leftOut: NormalizedDocument[]
  dashboards: Dashboard[]
  dashboard: Dashboard | undefined
  saveDashboard: (dashboard: Dashboard, undoText?: string) => void

  selected: NormalizedDocument | undefined
  /** `sequence` is what previous and next move through. */
  select: (id: number | null, sequence?: number[]) => void
  sequence: number[]
  drill: Drill | null
  setDrill: (drill: Drill | null) => void
  toast: Toast | null
  setToast: (toast: Toast | null) => void
  dark: boolean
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

export function AppProvider({ archive, children }: { archive: Archive; children: ReactNode }) {
  const { catalog } = archive
  const file = useMemo(() => loadFile(archive.file, catalog), [archive.file, catalog])
  const [{ settings: own, problems: ownProblems }, setOwn] = useState(() => loadOwn(localStorage, catalog))
  const [dismissed, setDismissed] = useState(false)
  const settings = useMemo(() => mergeLayers(file.settings, own), [file, own])
  const [toast, setToast] = useState<Toast | null>(null)

  const store = useCallback((next: Settings) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch (cause) {
      console.error('Could not save settings:', cause)
      setToast({ text: 'This change could not be saved in the browser. Its storage may be full or blocked.' })
    }
    setOwn((prev) => ({ ...prev, settings: next }))
  }, [])
  const replaceSettings = useCallback(
    (next: Settings, undoText?: string) => {
      store(next)
      if (undoText) setToast({ text: undoText, undo: () => store(own) })
    },
    [own, store],
  )
  const updateSettings = useCallback(
    (patch: Partial<Settings>, undoText?: string) => replaceSettings({ ...own, ...patch }, undoText),
    [own, replaceSettings],
  )

  // Set while rendering, because everything below formats with it.
  const locale = settings.display?.locale
  const [applied, setApplied] = useState<string | undefined | null>(null)
  if (applied !== locale) {
    setLocale(locale)
    clearSearchCache()
    setApplied(locale)
  }
  const systemDark = useSyncExternalStore(subscribeDark, () => darkQuery.matches)
  const dark = settings.display?.theme ? settings.display.theme === 'dark' : systemDark
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.lang = 'en'
  }, [dark])

  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash)
  const url = useMemo(() => parseHash(hash), [hash])
  const lastFiltered = useRef(0)
  const setUrl = useCallback((patch: Partial<UrlState>, replace = false) => {
    const next = toHash({ ...parseHash(window.location.hash), ...patch })
    if (next === window.location.hash) return
    // Typing into a filter is one step back, not one per letter.
    if (Object.keys(patch).join() === 'filter') {
      replace ||= Date.now() - lastFiltered.current < 1000
      lastFiltered.current = Date.now()
    }
    window.history[replace ? 'replaceState' : 'pushState'](null, '', next)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [])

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
  const normallyExcluded = useMemo(() => excludedFromTotals(all, settings, catalog), [all, settings, catalog])
  const none = useMemo(() => new Set<number>(), [])
  const excluded = url.includeExcluded ? none : normallyExcluded

  const filtered = useMemo(
    () => searchDocuments(applyFilter(all, url.filter, catalog), url.search),
    // `applied` stands for the locale, which decides what displayed text is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, url.filter, url.search, catalog, applied],
  )

  const leftOut = useMemo(() => filtered.filter((d) => normallyExcluded.has(d.id)), [filtered, normallyExcluded])
  const view = settings.views?.find((v) => v.id === url.view)
  const [sort, setSort] = useState<Sort>()

  const dashboards = useMemo(
    () => (settings.dashboards?.length ? settings.dashboards : defaultDashboards(catalog, archive.documents)),
    [settings.dashboards, catalog, archive.documents],
  )
  const dashboard = dashboards.find((d) => d.id === url.dashboard) ?? dashboards[0]

  const [selection, setSelection] = useState<{ id: number | null; sequence: number[] }>({ id: null, sequence: [] })
  const select = useCallback(
    (id: number | null, sequence?: number[]) =>
      setSelection((prev) => ({ id, sequence: sequence ?? prev.sequence })),
    [],
  )
  const [drill, setDrill] = useState<Drill | null>(null)

  const value: AppContextValue = {
    catalog,
    settings,
    all,
    excluded,
    own,
    hasFile: archive.file != null,
    fileSettings: file.settings,
    updateSettings,
    replaceSettings,
    problems: dismissed ? [] : [...file.problems.map((p) => `Mounted file: ${p}`), ...ownProblems],
    dismissProblems: () => setDismissed(true),
    url,
    setUrl,
    setFilter: (filter) => setUrl({ filter }),
    addFilter: (clause) => {
      if (!url.filter.some((c) => JSON.stringify(c) === JSON.stringify(clause))) setUrl({ filter: [...url.filter, clause] })
    },
    clearFilters: () => {
      setSort(undefined)
      setUrl({ filter: [], search: '', view: undefined })
    },
    view,
    applyView: (next) => {
      setSort(undefined)
      setUrl({ filter: next.filter, search: next.search ?? '', view: next.id })
    },
    sort: sort ?? view?.sort,
    setSort,
    columns: view?.columns ?? settings.columns ?? NO_COLUMNS,
    setColumns: (columns) =>
      view?.columns
        ? updateSettings({ views: settings.views!.map((v) => (v.id === view.id ? { ...v, columns: columns ?? {} } : v)) })
        : updateSettings({ columns: columns ?? {} }),
    filtered,
    leftOut,
    dashboards,
    dashboard,
    saveDashboard: (next, undoText) =>
      updateSettings({ dashboards: dashboards.map((d) => (d.id === next.id ? next : d)) }, undoText),
    selected: selection.id === null ? undefined : all.find((d) => d.id === selection.id),
    select,
    sequence: selection.sequence,
    drill,
    setDrill: (next) => {
      if (next) select(null)
      setDrill(next)
    },
    toast,
    setToast,
    dark,
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

/** For cards being edited: shows them, but nothing opens over the dialog. */
export function PreviewProvider({ children }: { children: ReactNode }) {
  const app = useApp()
  return <AppContext.Provider value={{ ...app, select: () => {}, setDrill: () => {} }}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
