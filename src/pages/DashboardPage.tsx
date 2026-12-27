import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, X } from 'lucide-react'
import { Thumbnail } from '@/components/Thumbnail'
import { Button } from '@/components/ui/button'
import { useArchiveContext } from '@/context/ArchiveContext'
import { AddChartDialog } from '@/dashboard/AddChartDialog'
import { computeRecentDocuments } from '@/dashboard/aggregate'
import {
  getDefaultCharts,
  getSavedCharts,
  saveDashboardCharts,
  type ChartConfig,
} from '@/dashboard/chartConfig'
import { buildChartOption } from '@/dashboard/chartOptions'
import { getPalette } from '@/dashboard/colors'
import { EChart } from '@/dashboard/EChart'
import { formatDate } from '@/lib/format'
import { useIsDarkMode } from '@/lib/theme'
import { cn } from '@/lib/utils'

const SHELF_KEY = 'paperless-insights:shelf'
type Shelf = 'addedDate' | 'modifiedDate' | 'hidden'

const SHELF_OPTIONS: { id: Shelf; label: string }[] = [
  { id: 'addedDate', label: 'Recently added' },
  { id: 'modifiedDate', label: 'Recently changed' },
  { id: 'hidden', label: 'Hide' },
]

/** The newest documents, as the pages themselves. */
function RecentShelf() {
  const { filtered, select } = useArchiveContext()
  const [shelf, setShelf] = useState<Shelf>(() => {
    const saved = localStorage.getItem(SHELF_KEY)
    return SHELF_OPTIONS.find((o) => o.id === saved)?.id ?? 'addedDate'
  })
  const recent = useMemo(
    () => (shelf === 'hidden' ? [] : computeRecentDocuments(filtered, shelf, 8)),
    [filtered, shelf],
  )

  return (
    <section aria-label="Recent documents">
      <div className="mb-3 flex flex-wrap gap-4">
        {SHELF_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={shelf === option.id}
            onClick={() => {
              setShelf(option.id)
              localStorage.setItem(SHELF_KEY, option.id)
            }}
            className={cn(
              'text-base hover:text-foreground',
              shelf === option.id ? 'font-semibold' : 'text-muted-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {shelf !== 'hidden' && (
        <ul className="grid auto-cols-[8.5rem] grid-flow-col gap-4 overflow-x-auto pb-2">
          {recent.map((doc) => (
            <li key={doc.id}>
              <button type="button" onClick={() => select(doc.id)} className="group w-full text-left">
                <Thumbnail id={doc.id} className="mb-2 group-hover:border-primary" />
                <span className="line-clamp-2 leading-snug font-semibold group-hover:text-primary">
                  {doc.title}
                </span>
                <span className="block truncate text-muted-foreground">{doc.correspondent}</span>
                <span className="block text-muted-foreground">{formatDate(doc[shelf])}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function isWideChart(config: ChartConfig): boolean {
  return (
    config.kind === 'activity-calendar' ||
    config.kind === 'stacked-bar' ||
    (config.kind === 'grouped' && config.visual === 'line')
  )
}

function ChartCard({
  title,
  wide,
  onEdit,
  onMoveUp,
  onMoveDown,
  onRemove,
  children,
}: {
  title: string
  wide?: boolean
  onEdit: () => void
  onMoveUp?: () => void
  onMoveDown?: () => void
  onRemove: () => void
  children: React.ReactNode
}) {
  return (
    <div className={cn('group min-w-0 bg-card p-5', wide && 'xl:col-span-2')}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 className="text-lg leading-tight font-semibold">{title}</h2>
        <div className="flex items-center gap-0.5 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
          {onMoveUp && (
            <button
              type="button"
              aria-label={`Move ${title} chart up`}
              onClick={onMoveUp}
              className="rounded p-1.5 text-muted-foreground hover:text-foreground"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              aria-label={`Move ${title} chart down`}
              onClick={onMoveDown}
              className="rounded p-1.5 text-muted-foreground hover:text-foreground"
            >
              <ArrowDown className="size-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={`Edit ${title} chart`}
            onClick={onEdit}
            className="rounded p-1.5 text-muted-foreground hover:text-foreground"
          >
            <Pencil className="size-4" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${title} chart`}
            onClick={onRemove}
            className="rounded p-1.5 text-muted-foreground hover:text-destructive"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
      {children}
    </div>
  )
}

export function DashboardPage() {
  const { documents, filtered: docs, customFieldDefs } = useArchiveContext()
  const palette = getPalette(useIsDarkMode())
  const [customCharts, setCustomCharts] = useState<ChartConfig[] | null>(() => getSavedCharts())
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingChart, setEditingChart] = useState<ChartConfig | null>(null)
  // Chosen from the whole archive, so filtering changes the numbers and not
  // which charts are on the page.
  const defaultCharts = useMemo(
    () => getDefaultCharts(customFieldDefs, documents),
    [customFieldDefs, documents],
  )

  const charts = customCharts ?? defaultCharts

  function persistCharts(next: ChartConfig[]) {
    setCustomCharts(next)
    saveDashboardCharts(next)
  }

  function removeChart(id: string) {
    persistCharts(charts.filter((c) => c.id !== id))
  }

  function saveChart(config: ChartConfig) {
    const exists = charts.some((c) => c.id === config.id)
    persistCharts(exists ? charts.map((c) => (c.id === config.id ? config : c)) : [...charts, config])
  }

  function moveChart(id: string, direction: -1 | 1) {
    const index = charts.findIndex((c) => c.id === id)
    const swapIndex = index + direction
    if (index < 0 || swapIndex < 0 || swapIndex >= charts.length) return
    const next = [...charts]
    ;[next[index], next[swapIndex]] = [next[swapIndex], next[index]]
    persistCharts(next)
  }

  function resetCharts() {
    setCustomCharts(null)
    saveDashboardCharts(null)
  }

  function openAddDialog() {
    setEditingChart(null)
    setDialogOpen(true)
  }

  function openEditDialog(config: ChartConfig) {
    setEditingChart(config)
    setDialogOpen(true)
  }

  const rendered = useMemo(() => {
    let onLeft = true
    return charts.map((config, i) => {
      // A narrow chart with nothing to sit beside takes the whole row.
      const next = charts[i + 1]
      const alone = onLeft && (!next || isWideChart(next))
      const wide = isWideChart(config) || alone
      onLeft = wide || !onLeft
      return { config, wide, option: buildChartOption(config, docs, palette) }
    })
  }, [charts, docs, palette])

  return (
    <div className="space-y-6 px-4 pb-8 sm:px-6">
      <RecentShelf />

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-semibold">Charts</h2>
        {customCharts && (
          <Button variant="ghost" onClick={resetCharts}>
            Reset to defaults
          </Button>
        )}
        <Button onClick={openAddDialog}>Add chart</Button>
      </div>

      {charts.length === 0 && <p>No charts yet. Add one, or reset to the defaults.</p>}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {rendered.map(({ config, wide, option }, index) => (
          <ChartCard
            key={config.id}
            title={config.title}
            wide={wide}
            onEdit={() => openEditDialog(config)}
            onMoveUp={index > 0 ? () => moveChart(config.id, -1) : undefined}
            onMoveDown={index < charts.length - 1 ? () => moveChart(config.id, 1) : undefined}
            onRemove={() => removeChart(config.id)}
          >
            {option ? (
              <EChart option={option} label={config.title} height={isWideChart(config) ? 220 : 280} />
            ) : (
              <p className="text-muted-foreground">None of the documents shown have data for this chart.</p>
            )}
          </ChartCard>
        ))}
      </div>

      <AddChartDialog
        key={editingChart?.id ?? 'new'}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSave={saveChart}
        customFieldDefs={customFieldDefs}
        docs={docs}
        editingConfig={editingChart}
      />
    </div>
  )
}
