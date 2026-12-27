import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { GridApi } from 'ag-grid-community'
import type { Archive } from '@/api/queries'
import type { NormalizedDocument } from '@/models/document'

export type BuiltInViewId = 'all' | 'last30' | 'missing' | 'inbox'

/** Inclusive months, YYYY-MM. */
export interface MonthRange {
  from: string
  to: string
}

interface ArchiveContextValue extends Archive {
  /** What every filter combined leaves over. Published by the grid, used everywhere. */
  filtered: NormalizedDocument[]
  setFiltered: (docs: NormalizedDocument[]) => void
  range: MonthRange | null
  setRange: (range: MonthRange | null) => void
  view: BuiltInViewId
  setView: (view: BuiltInViewId) => void
  search: string
  setSearch: (text: string) => void
  clearFilters: () => void
  gridApiRef: RefObject<GridApi<NormalizedDocument> | null>
  selectedId: number | null
  select: (id: number | null) => void
}

const ArchiveContext = createContext<ArchiveContextValue | null>(null)

export function ArchiveProvider({ archive, children }: { archive: Archive; children: ReactNode }) {
  const [filtered, setFiltered] = useState<NormalizedDocument[]>(archive.documents)
  const [range, setRange] = useState<MonthRange | null>(null)
  const [view, setView] = useState<BuiltInViewId>('all')
  const [search, setSearch] = useState('')
  const [selectedId, select] = useState<number | null>(null)
  const gridApiRef = useRef<GridApi<NormalizedDocument> | null>(null)

  const clearFilters = useCallback(() => {
    setRange(null)
    setView('all')
    setSearch('')
    gridApiRef.current?.setFilterModel(null)
  }, [])

  const value = useMemo(
    () => ({
      ...archive,
      filtered,
      setFiltered,
      range,
      setRange,
      view,
      setView,
      search,
      setSearch,
      clearFilters,
      gridApiRef,
      selectedId,
      select,
    }),
    [archive, filtered, range, view, search, clearFilters, selectedId],
  )
  return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>
}

export function useArchiveContext() {
  const ctx = useContext(ArchiveContext)
  if (!ctx) throw new Error('useArchiveContext must be used within ArchiveProvider')
  return ctx
}
