import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { reloadDocument } from '@/api/queries'
import { DetailList, KeyFacts, OpenInPaperless, Preview, useStepKeys } from '@/components/DocumentPanel'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { inboxOf } from '@/core/attention'
import { findHints } from '@/core/quality'
import { formatCount } from '@/lib/format'

/** The inbox, one document at a time. Confirming it is done in Paperless. */
export function ReviewDialog() {
  const { all, url, selected: doc, select, sequence, close, catalog, settled, settings } = useApp()
  const client = useQueryClient()
  // Fixed when it opens, so that a document that leaves the inbox doesn't shift the count.
  const [ids] = useState(() => (sequence.length && sequence.includes(url.doc ?? 0) ? sequence : inboxOf(all).map((d) => d.id)))
  const at = ids.indexOf(url.doc ?? 0)
  const onKeyDown = useStepKeys()
  const [problem, setProblem] = useState('')

  // Back from Paperless, the document has probably changed.
  const current = useRef(url.doc)
  useEffect(() => {
    current.current = url.doc
  }, [url.doc])
  useEffect(() => {
    let running = false
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || current.current === undefined || running) return
      running = true
      try {
        await reloadDocument(client, current.current)
        setProblem('')
      } catch (cause) {
        console.error('Could not reload the document:', cause)
        setProblem('Changes made in Paperless could not be loaded. This may be out of date.')
      } finally {
        running = false
      }
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [client])

  const hints = doc
    ? findHints(all, catalog, settled).flatMap((h) => h.items.filter((i) => i.docs.includes(doc) && !settings.dismissed?.includes(i.key)).map((i) => ({ text: i.text ? `${h.text}: ${i.text}` : h.text, others: i.docs.filter((d) => d !== doc) })))
    : []
  const left = inboxOf(all).filter((d) => ids.includes(d.id)).length
  const inInbox = doc?.tags.some((t) => t.isInbox)
  const step = (by: number) => ids[at + by] !== undefined && select(ids[at + by], ids)
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex h-[95vh] flex-col gap-3 sm:max-w-[min(96vw,90rem)]" onKeyDown={onKeyDown}>
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <div className="min-w-0 flex-1 basis-64">
            <DialogTitle className="text-lg leading-tight">{doc?.title ?? 'This document is no longer in Paperless'}</DialogTitle>
            <DialogDescription>
              Inbox, {formatCount(at + 1)} of {formatCount(ids.length)}{left < ids.length ? `, ${formatCount(left)} left` : ''}
            </DialogDescription>
          </div>
          <Button variant="outline" disabled={at <= 0} onClick={() => step(-1)}><ChevronLeft /> Previous</Button>
          <Button variant="outline" disabled={at >= ids.length - 1} onClick={() => step(1)}>Next <ChevronRight /></Button>
          {doc && <OpenInPaperless doc={doc}>Open in Paperless to edit</OpenInPaperless>}
        </div>
        {doc && (
          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto md:grid-cols-[minmax(0,1fr)_22rem] md:overflow-hidden">
            <section aria-label="Pages" tabIndex={0} className="min-w-0 md:overflow-y-auto max-md:order-last"><Preview doc={doc} /></section>
            <div className="space-y-4 pr-1 md:overflow-y-auto">
              {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
              {!inInbox && <p role="status" className="rounded bg-accent px-3 py-2 text-sm font-semibold">Done: no longer in the inbox.</p>}
              <KeyFacts doc={doc} />
              {hints.map((h) => (
                <div key={h.text} className="border-l-[3px] border-flag py-0.5 pl-3 text-sm">
                  <p>{h.text}</p>
                  {h.others.slice(0, 3).map((d) => <p key={d.id} className="text-muted-foreground">{d.title}</p>)}
                </div>
              ))}
              <DetailList doc={doc} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
