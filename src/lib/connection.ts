// Two ways to reach Paperless:
//  - proxied: the container passes /api/ on to Paperless and keeps the token in
//    an HttpOnly cookie (or its own environment). Set by docker/entrypoint.sh.
//  - direct: the browser calls Paperless itself, with a token in localStorage.
//    Used by `npm run dev` and any deployment without PAPERLESS_URL.

declare global {
  interface Window {
    __PAPERLESS_INSIGHTS_CONFIG__?: {
      proxied?: boolean
      serverToken?: boolean
      publicUrl?: string
    }
  }
}

export interface Connection {
  /** Prefix for API requests. Empty when proxied: same origin. */
  apiBase: string
  /** Where "Open in Paperless" links point. */
  publicUrl: string
  /** Null when the server adds it. */
  token: string | null
}

export type Credentials =
  | { kind: 'token'; token: string }
  | { kind: 'password'; username: string; password: string; code?: string }

export type ConnectionProblem = 'auth' | 'mfa' | 'network' | 'server'

export class ConnectionError extends Error {
  problem: ConnectionProblem
  constructor(problem: ConnectionProblem, message: string) {
    super(message)
    this.problem = problem
  }
}

const STORAGE_KEY = 'paperless-insights:config'
const runtime = () => (typeof window === 'undefined' ? undefined : window.__PAPERLESS_INSIGHTS_CONFIG__)

export const isProxied = () => runtime()?.proxied === true
/** The container signs in by itself, so there is nothing to sign in to or out of. */
export const hasServerToken = () => runtime()?.serverToken === true

/**
 * Accepts what people actually paste: no scheme, a trailing slash, or the
 * address of whichever Paperless page was open. Keeps a sub-path if Paperless
 * is served from one.
 */
export function normalizePaperlessUrl(input: string): string {
  const trimmed = input.trim()
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  const path = url.pathname
    .replace(/\/(api|dashboard|documents|view|accounts|settings|admin)(\/.*)?$/, '')
    .replace(/\/+$/, '')
  return url.origin + path
}

function readStored(): { baseUrl: string; token: string } | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return stored?.baseUrl && stored?.token ? stored : null
  } catch {
    return null
  }
}

export function getConnection(): Connection | null {
  if (isProxied()) return { apiBase: '', publicUrl: runtime()?.publicUrl ?? '', token: null }
  const stored = readStored()
  return stored && { apiBase: stored.baseUrl, publicUrl: stored.baseUrl, token: stored.token }
}

export async function request(connection: Connection, path: string, init?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(connection.apiBase + path, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(connection.token && { Authorization: `Token ${connection.token}` }),
        ...init?.headers,
      },
    })
  } catch (cause) {
    if (init?.signal?.aborted) throw cause
    console.error(`Request to ${path} failed before a response arrived:`, cause)
    throw new ConnectionError(
      'network',
      isProxied()
        ? 'Paperless Insights did not answer. If you use a sign-in page in front of it, that sign-in may have expired. Reload the page to renew it.'
        : `The browser could not reach ${connection.apiBase}. Either the address is wrong, or Paperless does not allow requests from ${window.location.origin}. Add that address to PAPERLESS_CORS_ALLOWED_HOSTS, or set PAPERLESS_URL on the Paperless Insights container so no CORS setup is needed.`,
    )
  }
  if (res.ok) return res

  const body = await res.text()
  if (body.includes('"problem":"unreachable"')) {
    throw new ConnectionError(
      'network',
      'The Paperless Insights container could not reach Paperless. Check that PAPERLESS_URL is an address the container can open, and that its certificate is valid.',
    )
  }
  if (body.includes('"problem":"redirected"')) {
    throw new ConnectionError(
      'network',
      'Paperless redirected the request, usually to a sign-in page or from http to https. Point PAPERLESS_URL directly at the Paperless container, for example http://paperless:8000.',
    )
  }
  if (res.status === 401 || res.status === 403) {
    throw new ConnectionError('auth', 'Paperless did not accept the sign-in. It may have been revoked.')
  }
  if (/mfa/i.test(body)) {
    throw new ConnectionError('mfa', 'Enter the current code from your authenticator app.')
  }
  if (res.status === 400 && path === '/api/token/') {
    throw new ConnectionError('auth', 'That username and password did not match.')
  }
  if (res.status === 429) {
    throw new ConnectionError('server', 'Too many sign-in attempts. Wait a minute, then try again.')
  }
  if (res.status === 400) {
    throw new ConnectionError(
      'server',
      'Paperless rejected the request (HTTP 400). Its PAPERLESS_ALLOWED_HOSTS may not include this address. Set PAPERLESS_PUBLIC_URL to the address you open Paperless with.',
    )
  }
  throw new ConnectionError('server', `Paperless answered with an error (HTTP ${res.status}).`)
}

export async function requestJson<T>(connection: Connection, path: string, init?: RequestInit): Promise<T> {
  const res = await request(connection, path, init)
  try {
    return (await res.json()) as T
  } catch (cause) {
    if (init?.signal?.aborted) throw cause
    throw new ConnectionError(
      'server',
      `${connection.apiBase || 'The server'} answered, but not as Paperless. Check that the address opens Paperless itself, not a sign-in page in front of it.`,
    )
  }
}

async function startProxiedSession(token: string) {
  const res = await fetch('/session/start', {
    method: 'POST',
    headers: { 'X-Paperless-Token': token },
  })
  if (!res.ok) throw new ConnectionError('auth', 'That does not look like a Paperless API token.')
}

/** Signs in and remembers it. Throws ConnectionError without storing anything if it fails. */
export async function connect(url: string, credentials: Credentials): Promise<void> {
  const apiBase = isProxied() ? '' : normalizePaperlessUrl(url)
  const anonymous: Connection = { apiBase, publicUrl: apiBase, token: null }

  let token: string
  if (credentials.kind === 'token') {
    token = credentials.token.trim().replace(/^Token\s+/i, '')
  } else {
    const { username, password, code } = credentials
    const result = await requestJson<{ token: string }>(anonymous, '/api/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, ...(code && { code }) }),
    })
    token = result.token
  }

  if (isProxied()) {
    await startProxiedSession(token)
    try {
      await requestJson(anonymous, '/api/tags/?page_size=1')
    } catch (error) {
      await disconnect()
      throw error
    }
  } else {
    await requestJson({ ...anonymous, token }, '/api/tags/?page_size=1')
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ baseUrl: apiBase, token }))
  }
}

export async function disconnect(): Promise<void> {
  localStorage.removeItem(STORAGE_KEY)
  if (isProxied()) {
    await fetch('/session/end', { method: 'POST', headers: { 'X-Requested-With': 'fetch' } })
  }
}

/** Moves a token saved by an older version into the cookie, so upgrading doesn't ask for it again. */
export async function adoptStoredToken(): Promise<void> {
  const stored = readStored()
  if (!isProxied() || !stored) return
  try {
    if (!hasServerToken()) await startProxiedSession(stored.token)
    localStorage.removeItem(STORAGE_KEY)
  } catch (error) {
    console.error('Could not move the saved token:', error)
  }
}
