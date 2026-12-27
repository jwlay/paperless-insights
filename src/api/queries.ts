import { useMemo } from 'react'
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query'
import { ConnectionError, adoptStoredToken, getConnection } from '@/lib/connection'
import { toCustomFieldDefs, type CustomFieldDef } from '@/parsing/customFields'
import { toNormalizedDocument, type NormalizedDocument } from '@/models/document'
import { buildCatalog, type Catalog } from '@/core/catalog'
import { fetchAll } from './client'
import {
  DOCUMENT_FIELDS,
  type CustomField,
  type NamedObject,
  type PaperlessDocument,
  type Tag,
} from './types'

export interface Archive {
  documents: NormalizedDocument[]
  customFieldDefs: CustomFieldDef[]
  catalog: Catalog
  /** What /config/insights.json holds, if one is mounted; text when it isn't valid JSON. */
  file: unknown
  /** Turns one more document from Paperless into the app's own form. */
  normalize: (docs: PaperlessDocument[]) => NormalizedDocument[]
}

export const PROGRESS_KEY = ['progress']

const toNameMap = (items: NamedObject[]) => new Map(items.map((item) => [item.id, item.name]))

async function fetchSharedSetup(signal: AbortSignal): Promise<unknown> {
  try {
    const res = await fetch('/insights.json', { signal, cache: 'no-store' })
    // Servers without the file may answer with the app's own page instead.
    if (!res.ok || res.headers.get('content-type')?.includes('html')) return undefined
    const text = await res.text()
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  } catch (cause) {
    console.error('Could not read the shared setup:', cause)
    return undefined
  }
}

export function useArchive({ enabled }: { enabled: boolean }) {
  return useQuery({
    enabled,
    queryKey: ['archive'],
    staleTime: 5 * 60 * 1000,
    // A rejected sign-in won't fix itself; a restarting server might.
    retry: (count, error) =>
      count < 2 && !(error instanceof ConnectionError && error.problem === 'auth'),
    queryFn: async ({ signal, client }): Promise<Archive> => {
      await adoptStoredToken()
      const connection = getConnection()
      if (!connection) throw new ConnectionError('auth', '')

      // Small request first: if the sign-in is bad, fail once instead of six times.
      const tags = await fetchAll<Tag>(connection, 'tags', { signal })
      const [documents, correspondents, documentTypes, storagePaths, customFields, file] =
        await Promise.all([
          fetchAll<PaperlessDocument>(connection, 'documents', {
            signal,
            query: `&ordering=id&fields=${DOCUMENT_FIELDS.join(',')}`,
            onProgress: (loaded, total) => client.setQueryData(PROGRESS_KEY, { loaded, total }),
          }),
          fetchAll<NamedObject>(connection, 'correspondents', { signal }),
          fetchAll<NamedObject>(connection, 'document_types', { signal }),
          fetchAll<NamedObject>(connection, 'storage_paths', { signal }),
          fetchAll<CustomField>(connection, 'custom_fields', { signal }),
          fetchSharedSetup(signal),
        ])

      const customFieldDefs = toCustomFieldDefs(customFields)
      const lookups = {
        correspondents: toNameMap(correspondents),
        documentTypes: toNameMap(documentTypes),
        storagePaths: toNameMap(storagePaths),
        tags: new Map(
          tags.map((tag) => [
            tag.id,
            {
              id: tag.id,
              name: tag.name,
              color: tag.color,
              textColor: tag.text_color,
              isInbox: tag.is_inbox_tag,
            },
          ]),
        ),
      }
      // Something nobody files by isn't "missing" from every document.
      const expected = {
        correspondent: documents.some((d) => d.correspondent != null),
        documentType: documents.some((d) => d.document_type != null),
      }

      const titles = new Map(documents.map((doc) => [doc.id, doc.title]))
      const normalize = (docs: PaperlessDocument[]) => {
        const normalized = docs.map((doc) => toNormalizedDocument(doc, lookups, customFieldDefs, expected, connection.publicUrl))
        // Links arrive as IDs; people know documents by title.
        for (const doc of normalized) {
          for (const cf of doc.customFields) {
            if (cf.links) cf.display = cf.links.map((id) => titles.get(id) ?? `#${id}`).join(', ')
          }
        }
        return normalized
      }

      const options = (items: NamedObject[]) =>
        items.map((item) => ({ id: String(item.id), label: item.name }))
      return {
        documents: normalize(documents),
        normalize,
        file,
        customFieldDefs,
        catalog: buildCatalog(
          {
            tags: [...lookups.tags.values()],
            correspondents: options(correspondents),
            documentTypes: options(documentTypes),
            storagePaths: options(storagePaths),
          },
          customFieldDefs,
        ),
      }
    },
  })
}

/** Reads one document again, for when it was just changed in Paperless. False if it is gone. */
export async function reloadDocument(client: QueryClient, id: number): Promise<boolean> {
  const connection = getConnection()
  if (!connection) return true
  const [raw] = await fetchAll<PaperlessDocument>(connection, 'documents', { query: `&id__in=${id}&fields=${DOCUMENT_FIELDS.join(',')}` })
  client.setQueryData<Archive>(['archive'], (archive) => {
    if (!archive) return archive
    if (raw && raw.id !== id) return archive
    const documents = raw
      ? archive.documents.map((d) => (d.id === id ? archive.normalize([raw])[0] : d))
      : archive.documents.filter((d) => d.id !== id)
    return { ...archive, documents }
  })
  return raw !== undefined
}

export interface TextSearch {
  hits: Map<string, Set<number>>
  pending: Set<string>
  failed: Set<string>
}

/** Asks Paperless which documents contain these words in their text. */
export function useTextSearch(searches: string[]): TextSearch {
  const results = useQueries({
    queries: searches.map((search) => ({
      queryKey: ['text', search],
      staleTime: 5 * 60 * 1000,
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const connection = getConnection()
        if (!connection) return []
        const found = await fetchAll<{ id: number }>(connection, 'documents', { signal, query: `&query=${encodeURIComponent(search)}&fields=id` })
        return found.map((d) => d.id)
      },
    })),
  })
  const asked = searches.join('\n')
  const state = results.map((r) => `${r.status}${r.dataUpdatedAt}`).join()
  return useMemo(() => {
    const at = (test: (r: (typeof results)[number]) => boolean) => new Set(searches.filter((_, i) => test(results[i])))
    return {
      hits: new Map(searches.flatMap((s, i) => (results[i].data ? [[s, new Set(results[i].data)] as const] : []))),
      pending: at((r) => r.isPending),
      failed: at((r) => r.isError),
    }
    // The results are a new list every time; their state says whether anything changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, state])
}
