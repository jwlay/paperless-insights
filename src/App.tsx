import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Inbox, LogOut, RefreshCw, Settings as SettingsIcon, X } from 'lucide-react'
import { PROGRESS_KEY, useArchive } from '@/api/queries'
import { ArchiveEdge } from '@/components/ArchiveEdge'
import { ConnectionSetup } from '@/components/ConnectionSetup'
import { DocumentPanel } from '@/components/DocumentPanel'
import { DrillDialog } from '@/components/DrillDialog'
import { FilterBar } from '@/components/FilterBar'
import { SharedChange } from '@/components/SharedChange'
import { Shortcuts } from '@/components/Shortcuts'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AppProvider, useApp } from '@/context/AppContext'
import { inboxOf } from '@/core/attention'
import { download } from '@/core/csv'
import { BACKUP_KEY } from '@/core/settings'
import { ConnectionError, disconnect, getConnection, hasServerToken } from '@/lib/connection'
import { formatCount, formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'

// The table and the charts are large, so each is only loaded once it is needed.
const DocumentsGrid = lazy(() => import('@/components/DocumentsGrid').then((m) => ({ default: m.DocumentsGrid })))
const ReportDialog = lazy(() => import('@/components/ReportDialog').then((m) => ({ default: m.ReportDialog })))
const ReviewDialog = lazy(() => import('@/components/ReviewDialog').then((m) => ({ default: m.ReviewDialog })))
const SettingsDialog = lazy(() => import('@/components/SettingsDialog').then((m) => ({ default: m.SettingsDialog })))
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)

const queryClient = new QueryClient()

// Until the settings are loaded, sign-in and loading follow the system.
document.documentElement.classList.toggle('dark', window.matchMedia('(prefers-color-scheme: dark)').matches)

function Loading() {
  const { data } = useQuery<{ loaded: number; total: number } | null>({
    queryKey: PROGRESS_KEY,
    queryFn: () => null,
    enabled: false,
  })
  return (
    <main className="flex h-svh items-center justify-center p-6" aria-live="polite">
      <div className="w-64">
        <p className="mb-3">
          {data
            ? `Reading ${formatCount(data.loaded)} of ${formatCount(data.total)} documents`
            : 'Connecting to Paperless…'}
        </p>
        <progress className="h-1.5 w-full accent-primary" value={data?.loaded} max={data?.total || 1} />
      </div>
    </main>
  )
}

function Main() {
  const client = useQueryClient()
  // Bumped after signing in or out, since the connection lives outside React.
  const [, setSession] = useState(0)
  const [signedOut, setSignedOut] = useState(false)
  const connection = getConnection()
  const { data, error, isFetching, refetch, dataUpdatedAt } = useArchive({ enabled: connection !== null && !signedOut })

  const rejected = error instanceof ConnectionError && error.problem === 'auth'
  if (!connection || signedOut || (rejected && !hasServerToken())) {
    return (
      <ConnectionSetup
        // Never having signed in is not an error, only a sign-in that stopped working.
        notice={rejected && data ? error.message : undefined}
        onConnected={() => {
          client.clear()
          setSignedOut(false)
          setSession((n) => n + 1)
        }}
      />
    )
  }
  if (!data || rejected) {
    if (!error || isFetching) return <Loading />
    return (
      <main className="mx-auto flex h-svh max-w-lg flex-col items-start justify-center gap-4 p-6">
        <h1 className="text-2xl font-semibold">Your documents could not be loaded</h1>
        <p>
          {rejected
            ? 'Paperless did not accept the PAPERLESS_API_TOKEN set on the Paperless Insights container. Copy the current token from your Paperless profile, then restart the container.'
            : error.message}
        </p>
        <div className="flex gap-2">
          <Button onClick={() => refetch()}>Try again</Button>
          {!hasServerToken() && (
            <Button variant="outline" onClick={signOut}>
              Sign in again
            </Button>
          )}
        </div>
      </main>
    )
  }

  async function signOut() {
    try {
      await disconnect()
    } catch (cause) {
      console.error('Could not end the session on the server:', cause)
      window.alert('You are still signed in, because the server did not answer. Try again.')
      return
    }
    client.clear()
    setSignedOut(true)
  }

  return (
    <AppProvider archive={data}>
      <Shell
        error={error?.message}
        actions={
          <>
            <Button variant="ghost" onClick={() => refetch()} aria-label={`Reload documents from Paperless, loaded at ${formatTime(dataUpdatedAt)}`} title="Reload documents from Paperless">
              <RefreshCw className={cn(isFetching && 'animate-spin')} />
              <span className="tabular-nums max-lg:hidden">Loaded at {formatTime(dataUpdatedAt)}</span>
            </Button>
            {!hasServerToken() && (
              <Button variant="ghost" onClick={signOut} aria-label="Sign out" title="Sign out">
                <LogOut />
                <span className="max-xl:hidden">Sign out</span>
              </Button>
            )}
          </>
        }
      />
    </AppProvider>
  )
}

function Problems() {
  const { problems, dismissProblems } = useApp()
  if (problems.length === 0) return null
  const original = localStorage.getItem(BACKUP_KEY)
  return (
    <div role="alert" className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-l-[3px] border-l-flag bg-card px-4 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Some of your setup could not be used. Everything else was kept.</p>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {original && <Button variant="outline" onClick={() => download('insights-backup.json', original, 'application/json')}>Export the original</Button>}
      <Button variant="outline" onClick={dismissProblems}>Dismiss</Button>
    </div>
  )
}

function Toast() {
  const { toast, setToast } = useApp()
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 12_000)
    return () => clearTimeout(timer)
  }, [toast, setToast])
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-60 flex justify-center px-4">
      {toast && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-foreground py-1.5 pr-1.5 pl-4 text-sm text-background shadow-lg">
          {toast.text}
          {toast.undo && (
            <button
              type="button"
              className="rounded px-2 py-1 font-semibold underline underline-offset-2"
              onClick={() => {
                toast.undo!()
                setToast(null)
              }}
            >
              Undo
            </button>
          )}
          <button type="button" aria-label="Close message" className="rounded p-1.5" onClick={() => setToast(null)}>
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}

function Shell({ actions, error }: { actions: ReactNode; error?: string }) {
  const { url, setUrl, all, attention, dashboards, openReview } = useApp()
  const inbox = useMemo(() => inboxOf(all), [all])
  // Only where something on a dashboard explains the number.
  const watched = dashboards.some((d) => d.cards.some((c) => c.kind === 'attention'))
  const count = watched ? attention.reduce((n, g) => n + g.items.length, 0) : 0
  const [dialog, setDialog] = useState<'settings' | 'report' | null>(null)
  // Kept once opened, so its charts needn't be drawn again.
  const [visited, setVisited] = useState({ documents: false, dashboard: false })
  if (!visited[url.tab]) setVisited({ ...visited, [url.tab]: true })
  return (
    <>
      <Tabs value={url.tab} className="h-svh gap-0" onValueChange={(tab) => setUrl({ tab: tab as typeof url.tab })}>
        <header className="flex items-center gap-x-6 border-b bg-card px-4 py-2 max-sm:gap-x-2 max-sm:px-2 sm:px-6">
          <h1 className="text-lg font-bold tracking-tight whitespace-nowrap max-sm:sr-only">Paperless Insights</h1>
          <TabsList variant="line">
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="dashboard">
              Dashboard
              {count > 0 && <span className="rounded-full bg-accent px-1.5 text-xs tabular-nums"><span className="sr-only">, needs attention: </span>{formatCount(count)}</span>}
            </TabsTrigger>
          </TabsList>
          <div className="ml-auto flex items-center gap-1 max-sm:gap-0">
            {inbox.length > 0 && (
              <Button variant="ghost" onClick={() => openReview(inbox[0].id)} aria-label={`Review inbox, ${formatCount(inbox.length)}`} title="Go through the inbox one by one">
                <Inbox />
                <span className="max-md:hidden">Inbox {formatCount(inbox.length)}</span>
              </Button>
            )}
            <Button variant="ghost" onClick={() => setDialog('report')} aria-label="Report">
              <FileText />
              <span className="max-md:hidden">Report</span>
            </Button>
            <Button variant="ghost" onClick={() => setDialog('settings')} aria-label="Settings">
              <SettingsIcon />
              <span className="max-md:hidden">Settings</span>
            </Button>
            {actions}
          </div>
        </header>
        {error && (
          <p role="alert" className="border-b border-l-[3px] border-l-destructive bg-card px-4 py-2 text-sm">
            Showing the documents loaded earlier. {error}
          </p>
        )}
        <Problems />
        <SharedChange />
        <div className="flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            <FilterBar />
            <ArchiveEdge />
            {/* Both stay mounted, so switching tabs keeps scroll and selection. */}
            <TabsContent value="documents" forceMount={visited.documents ? true : undefined} className="min-h-96 data-[state=inactive]:hidden">
              <Suspense fallback={<p className="p-6">Loading documents…</p>}>
                <DocumentsGrid />
              </Suspense>
            </TabsContent>
            <TabsContent value="dashboard" forceMount={visited.dashboard ? true : undefined} className="data-[state=inactive]:hidden">
              <Suspense fallback={<p className="p-6">Loading dashboard…</p>}>
                <DashboardPage />
              </Suspense>
            </TabsContent>
          </main>
          <DocumentPanel />
        </div>
      </Tabs>
      <DrillDialog />
      <Suspense>
        {url.review && <ReviewDialog />}
        {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
        {dialog === 'report' && <ReportDialog onClose={() => setDialog(null)} />}
      </Suspense>
      <Shortcuts />
      <Toast />
    </>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Main />
    </QueryClientProvider>
  )
}
