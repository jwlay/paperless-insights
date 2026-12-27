import { requestJson, type Connection } from '@/lib/connection'
import type { PaginatedResponse } from './types'

/**
 * Counts pages itself instead of following Paperless's `next` links: behind a
 * reverse proxy those often come back as http:// or with an internal host name,
 * which the browser then blocks.
 */
export async function fetchAll<T>(
  connection: Connection,
  path: string,
  { query = '', signal, onProgress }: {
    query?: string
    signal?: AbortSignal
    onProgress?: (loaded: number, total: number) => void
  } = {},
): Promise<T[]> {
  const results: T[] = []
  for (let page = 1; ; page++) {
    const data = await requestJson<PaginatedResponse<T>>(
      connection,
      `/api/${path}/?page=${page}&page_size=250${query}`,
      { signal },
    )
    results.push(...data.results)
    onProgress?.(results.length, data.count)
    if (!data.next || data.results.length === 0) return results
  }
}
