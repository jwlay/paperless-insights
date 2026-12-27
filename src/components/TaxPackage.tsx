import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context/AppContext'
import { viewDocuments } from '@/core/aggregate'
import { download, toCsv } from '@/core/csv'
import { today } from '@/core/dates'
import { plain } from '@/core/quality'
import { folderOf, missingSenders, openItems, reportCsv, type Report, type ReportOptions } from '@/core/report'
import type { Filter } from '@/core/schema'
import { safeName, uniqueNames, zip, type ZipFile } from '@/core/zip'
import { getConnection, request } from '@/lib/connection'
import { formatCount, formatSize } from '@/lib/format'
import { linesToPdf, type PdfLine } from '@/lib/pdf'

const EXTENSIONS: Record<string, string> = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/tiff': '.tif', 'image/webp': '.webp', 'text/plain': '.txt', 'message/rfc822': '.eml' }
const path = (id: number) => `/api/documents/${id}/download/?original=true`

/** Runs a few at a time, so that Paperless stays usable. */
async function inTurns<T>(items: T[], work: (item: T, index: number) => Promise<void>) {
  let next = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < items.length) {
      const i = next++
      await work(items[i], i)
    }
  }))
}

/** The report, its table and the files themselves in one ZIP file, put together in the browser. */
export function TaxPackage({ report, options, filter, toLines }: { report: Report; options: ReportOptions; filter: Filter; toLines: (open: string[]) => PdfLine[] }) {
  const { catalog, settings, all, excluded, textHits, url, setDrill } = useApp()
  const ctx = useMemo(() => ({ catalog, settings, all, excluded, textHits }), [catalog, settings, all, excluded, textHits])
  const docs = useMemo(() => report.rows.map((r) => r.doc), [report])
  const open = useMemo(() => openItems(docs, options, ctx), [docs, options, ctx])
  const absent = useMemo(
    () => missingSenders(docs, filter, (from, f) => viewDocuments(from, { filter: f, search: url.search, inText: url.inText }, ctx), ctx),
    [docs, filter, url.search, url.inText, ctx],
  )
  const [size, setSize] = useState<{ bytes: number; unknown: number } | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const running = useRef<AbortController>(undefined)
  useEffect(() => () => running.current?.abort(), [])

  useEffect(() => {
    const connection = getConnection()
    if (!connection) return
    const controller = new AbortController()
    let bytes = 0
    let unknown = 0
    void inTurns(docs, async (doc) => {
      if (controller.signal.aborted) return
      try {
        const length = Number((await request(connection, path(doc.id), { method: 'HEAD', signal: controller.signal, headers: { Accept: '*/*' } })).headers.get('content-length'))
        if (length) bytes += length
        else unknown++
      } catch {
        unknown++
      }
    }).then(() => !controller.signal.aborted && setSize({ bytes, unknown }))
    return () => controller.abort()
  }, [docs])

  const openTexts = [
    ...open.map((i) => `${i.text}: ${formatCount(i.docs.length)} ${i.docs.length === 1 ? 'document' : 'documents'}`),
    ...(absent?.senders.length ? [`Sent something in ${absent.year}, but nothing here: ${absent.senders.join(', ')}`] : []),
  ]

  async function create() {
    const connection = getConnection()
    if (!connection) return
    const controller = new AbortController()
    running.current = controller
    setDone(0)
    setMessage('')
    const failed: string[] = []
    const files: (ZipFile | null)[] = docs.map(() => null)
    try {
      await inTurns(docs, async (doc, i) => {
        if (controller.signal.aborted) return
        try {
          const response = await request(connection, path(doc.id), { signal: controller.signal, headers: { Accept: '*/*' } })
          const type = response.headers.get('content-type')?.split(';')[0] ?? ''
          const extension = /\.[A-Za-z0-9]{1,8}$/.exec(doc.originalFileName ?? '')?.[0].toLowerCase() ?? EXTENSIONS[type] ?? ''
          const name = safeName([doc.createdDate, doc.correspondent, doc.title].filter(Boolean).join(' '))
          files[i] = { name: `${safeName(folderOf(doc, options.group, ctx))}/${name}${extension}`, data: new Uint8Array(await response.arrayBuffer()) }
        } catch (cause) {
          if (controller.signal.aborted) return
          console.error(`Could not download document ${doc.id}:`, cause)
          failed.push(doc.title)
        }
        setDone((n) => (n ?? 0) + 1)
      })
      if (controller.signal.aborted) return
      const found = files.filter((f) => f !== null)
      const names = uniqueNames(found.map((f) => f.name))
      const missing = failed.map((title) => `File missing, because it could not be downloaded: ${title}`)
      const pdf = await linesToPdf(toLines([...openTexts, ...missing]))
      const csv = toCsv(reportCsv(report, options, ctx), settings.display?.csvSeparator)
      const blob = zip([
        { name: 'Report.pdf', data: new Uint8Array(await pdf.arrayBuffer()) },
        { name: 'Documents.csv', data: new TextEncoder().encode(csv) },
        ...found.map((f, i) => ({ ...f, name: names[i] })),
      ])
      if (controller.signal.aborted) return
      download(`Documents ${today()}.zip`, blob, 'application/zip')
      setMessage(
        failed.length
          ? `The file was created, but ${formatCount(failed.length)} of ${formatCount(docs.length)} documents could not be downloaded: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ' and more' : ''}. They are listed in the report.`
          : `The file with all ${formatCount(docs.length)} documents was created.`,
      )
    } catch (cause) {
      console.error('Could not create the package:', cause)
      setMessage('The file could not be created. It may be too large for this browser. Try fewer documents, such as one year.')
    } finally {
      setDone(null)
    }
  }

  return (
    <section aria-label="Report with all files" className="space-y-3 rounded-lg border p-3">
      <p>
        One ZIP file with this report as PDF, the table as CSV and the original files, in one folder per group.{' '}
        {size === null
          ? 'Adding up the size…'
          : size.unknown === docs.length && docs.length > 0
            ? `${formatCount(docs.length)} files. Paperless doesn’t tell their size.`
            : `${formatCount(docs.length)} files, ${formatSize(size.bytes)}${size.unknown ? `, and ${formatCount(size.unknown)} of unknown size` : ''}.`}
      </p>
      {openTexts.length > 0 && (
        <div className="border-l-[3px] border-flag pl-3">
          <p className="font-semibold">Still open</p>
          <ul>
            {open.map((i, n) => (
              <li key={i.text}><button type="button" className="min-h-6 text-left underline underline-offset-2 hover:text-primary" onClick={() => setDrill({ title: i.text, entries: plain(i.docs) })}>{openTexts[n]}</button></li>
            ))}
            {absent && absent.senders.length > 0 && <li>{openTexts.at(-1)}</li>}
          </ul>
        </div>
      )}
      {done === null ? (
        <Button disabled={!docs.length} onClick={() => void create()}>Create ZIP file</Button>
      ) : (
        <div className="flex items-center gap-3">
          <progress aria-label="Downloading files" className="h-1.5 flex-1 accent-primary" value={done} max={docs.length} />
          <span className="tabular-nums">{formatCount(done)} of {formatCount(docs.length)}</span>
          <Button variant="outline" onClick={() => { running.current?.abort(); setDone(null) }}>Cancel</Button>
        </div>
      )}
      <p role="status">{message}</p>
    </section>
  )
}
