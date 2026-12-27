import { lazy, Suspense, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { PROGRESS_KEY, useArchive } from '@/api/queries'
import { ArchiveEdge } from '@/components/ArchiveEdge'
import { ConnectionSetup } from '@/components/ConnectionSetup'
import { DocumentPanel } from '@/components/DocumentPanel'
import { DocumentsGrid } from '@/components/DocumentsGrid'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ArchiveProvider } from '@/context/ArchiveContext'
import { ConnectionError, disconnect, getConnection, hasServerToken } from '@/lib/connection'
import { formatCount } from '@/lib/format'
import { useIsDarkMode } from '@/lib/theme'
import { cn } from '@/lib/utils'

// ECharts is a large dependency — only load it when the Dashboard tab is actually opened.
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)

const queryClient = new QueryClient()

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
  const [tab, setTab] = useState('documents')
  const [dashboardVisited, setDashboardVisited] = useState(false)
  const connection = getConnection()
  const { data, error, isFetching, refetch } = useArchive({ enabled: connection !== null && !signedOut })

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
    <ArchiveProvider archive={data}>
      <Tabs
        value={tab}
        className="h-svh gap-0"
        onValueChange={(value) => {
          setTab(value)
          if (value === 'dashboard') setDashboardVisited(true)
        }}
      >
        <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-6">
          <h1 className="text-lg font-bold tracking-tight">Paperless Insights</h1>
          <TabsList variant="line" className="max-sm:order-last">
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
          </TabsList>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => refetch()} aria-label="Reload documents from Paperless" title="Reload documents from Paperless">
              <RefreshCw className={cn(isFetching && 'animate-spin')} />
            </Button>
            {!hasServerToken() && (
              <Button variant="ghost" onClick={signOut}>
                Sign out
              </Button>
            )}
          </div>
        </header>
        {error && (
          <p role="alert" className="border-b border-l-[3px] border-l-destructive bg-card px-4 py-2 text-sm">
            Showing the documents loaded earlier. {error.message}
          </p>
        )}
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            <ArchiveEdge />
            {/* forceMount + data-state styling, not conditional rendering — so
                switching tabs doesn't unmount DocumentsGrid, which holds the
                filter and sort state everything else reads. */}
            <TabsContent value="documents" forceMount className="min-h-96 data-[state=inactive]:hidden">
              <DocumentsGrid />
            </TabsContent>
            <TabsContent
              value="dashboard"
              forceMount={dashboardVisited ? true : undefined}
              className="data-[state=inactive]:hidden"
            >
              <Suspense fallback={<p className="p-6">Loading dashboard…</p>}>
                <DashboardPage />
              </Suspense>
            </TabsContent>
          </div>
          <DocumentPanel />
        </div>
      </Tabs>
    </ArchiveProvider>
  )
}

export default function App() {
  const isDark = useIsDarkMode()
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
  }, [isDark])
  return (
    <QueryClientProvider client={queryClient}>
      <Main />
    </QueryClientProvider>
  )
}
