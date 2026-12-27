import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ConnectionError, connect, isProxied } from '@/lib/connection'

export function ConnectionSetup({ notice, onConnected }: { notice?: string; onConnected: () => void }) {
  const proxied = isProxied()
  const [method, setMethod] = useState<'password' | 'token'>('password')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needsCode, setNeedsCode] = useState(false)
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(notice ?? null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await connect(
        url,
        method === 'token'
          ? { kind: 'token', token }
          : { kind: 'password', username, password, code: code.trim() },
      )
      onConnected()
    } catch (cause) {
      if (cause instanceof ConnectionError && cause.problem === 'mfa') setNeedsCode(true)
      setError(
        cause instanceof ConnectionError
          ? cause.problem === 'auth' && method === 'token'
            ? 'Paperless did not accept that token.'
            : cause.message
          : cause instanceof TypeError && !proxied
            ? 'That is not a valid address. It should look like https://paperless.example.com'
            : 'Something went wrong while signing in. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col items-center px-4 py-[12vh]">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Paperless Insights</h1>
        <form onSubmit={handleSubmit} className="space-y-4 border bg-card p-6">
          <p>Sign in with your Paperless account. You stay signed in on this device.</p>
          {!proxied && (
            <div className="space-y-1.5">
              <Label htmlFor="url">Paperless address</Label>
              <Input
                id="url"
                required
                inputMode="url"
                autoComplete="url"
                placeholder="https://paperless.example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
          )}
          {method === 'password' ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  required
                  autoCapitalize="none"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {needsCode && (
                <div className="space-y-1.5">
                  <Label htmlFor="code">Authenticator code</Label>
                  <Input
                    id="code"
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="token">API token</Label>
              <Input
                id="token"
                type="password"
                required
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <p className="text-sm text-muted-foreground">
                In Paperless, open your profile from the user menu and copy the API auth token.
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="border-l-[3px] border-destructive py-0.5 pl-3 text-sm">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
          <button
            type="button"
            className="text-sm font-semibold text-primary hover:underline"
            onClick={() => {
              setMethod(method === 'token' ? 'password' : 'token')
              setError(null)
            }}
          >
            {method === 'token' ? 'Use username and password' : 'Use an API token'}
          </button>
        </form>
      </div>
    </main>
  )
}
