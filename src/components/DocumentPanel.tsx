import { lazy, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react'
import { TagPill } from '@/components/TagPill'
import { Thumbnail } from '@/components/Thumbnail'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context/AppContext'
import { customValue, displayValue } from '@/core/catalog'
import { today } from '@/core/dates'
import { matches } from '@/core/filter'
import { formatDate } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'
import type { ParsedCustomFieldValue } from '@/parsing/customFields'
import { cn } from '@/lib/utils'

const Pages = lazy(() => import('@/components/Pages').then((m) => ({ default: m.Pages })))

function Detail({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === '') return null
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5">
      <dt className="break-words text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

const LINK = 'min-h-6 text-left underline decoration-border underline-offset-2 hover:text-primary hover:decoration-primary'

/** A value that narrows the page to documents that share it. */
function FilterLink({ field, id, name, children }: { field: string; id: string | number | null; name: string; children?: ReactNode }) {
  const { addFilter } = useApp()
  return (
    <button type="button" title={`Show only documents with ${name}`} className={LINK} onClick={() => addFilter({ field, op: 'anyOf', values: [String(id)] })}>
      {children ?? name}
    </button>
  )
}

function FieldValue({ cf }: { cf: ParsedCustomFieldValue }) {
  const { all, select } = useApp()
  const linked = cf.links?.map((id) => ({ id, title: all.find((d) => d.id === id)?.title }))
  if (linked?.length) {
    return (
      <ul className="space-y-1">
        {linked.map(({ id, title }) => (
          <li key={id}>
            {title ? (
              <button type="button" className="min-h-6 text-left text-primary underline underline-offset-2" onClick={() => select(id, linked.filter((l) => l.title).map((l) => l.id))}>{title}</button>
            ) : (
              `Document ${id}, not available`
            )}
          </li>
        ))}
      </ul>
    )
  }
  if (cf.display == null) return null
  if (cf.dataType === 'url' && /^https?:\/\//i.test(cf.display)) {
    return <a href={cf.display} target="_blank" rel="noopener noreferrer" className="text-primary underline">{cf.display}</a>
  }
  if (cf.dataType === 'select' && cf.raw != null) return <FilterLink field={`cf:${cf.fieldId}`} id={cf.raw} name={cf.display} />
  return displayValue(cf)
}

/** Why a document is no part of any total, or null if it is. */
function useLeftOutReason(doc: NormalizedDocument): string | null {
  const { settled, settings, catalog } = useApp()
  return useMemo(() => {
    if (!settled.has(doc.id)) return null
    if (settings.excluded?.length && matches(doc, settings.excluded, catalog)) return 'it matches the rule for documents left out of totals'
    const field = catalog.byRef.get(settings.linkedOnce?.field ?? '')?.label
    return `it is linked by ${field ?? 'a document link'} to another document that is counted`
  }, [doc, settled, settings, catalog])
}

export function OpenInPaperless({ doc, children = 'Open in Paperless', className }: { doc: NormalizedDocument; children?: ReactNode; className?: string }) {
  return (
    <Button asChild className={className}>
      <a href={doc.paperlessUrl} target="_blank" rel="noopener noreferrer" data-open-paperless="">
        {children}
        <ExternalLink />
      </a>
    </Button>
  )
}

/** What one opens a document for: how much, what for, until when. Then what is wrong with it. */
export function KeyFacts({ doc }: { doc: NormalizedDocument }) {
  const { catalog, keyFields, settings } = useApp()
  const reason = useLeftOutReason(doc)
  const amount = keyFields.money && customValue(doc, keyFields.money)
  const category = keyFields.category && customValue(doc, keyFields.category)
  const due = keyFields.due && customValue(doc, keyFields.due)
  const paid = !!settings.due?.unless?.length && matches(doc, settings.due.unless, catalog)
  const overdue = due && due.raw && due.raw < today() && !paid && settings.due?.unless?.length
  return (
    <div className="space-y-2">
      {(amount && amount.display) || (category && category.display) || (due && due.raw) ? (
        <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {amount && amount.display && <span className="text-2xl font-semibold tabular-nums">{displayValue(amount)}</span>}
          {category && category.display && <FieldValue cf={category} />}
          {due && due.raw && <span className={cn(overdue && 'font-semibold text-destructive')}>{overdue ? 'Overdue since' : 'Due'} {formatDate(due.raw)}</span>}
        </p>
      ) : null}
      {reason && <p className="border-l-[3px] border-edge py-0.5 pl-3 text-sm">Not counted in totals, because {reason}.</p>}
      {doc.gaps.length > 0 && (
        <p className="border-l-[3px] border-flag py-0.5 pl-3 text-sm">Missing: {doc.gaps.map((ref) => catalog.byRef.get(ref)?.label ?? ref).join(', ')}</p>
      )}
    </div>
  )
}

export function DetailList({ doc }: { doc: NormalizedDocument }) {
  const { settings, keyFields, openSender } = useApp()
  const above = new Set<string | undefined>(Object.values(keyFields))
  const tags = doc.tags.filter((t) => !settings.hiddenTags?.includes(String(t.id)))
  return (
    <>
      <dl className="divide-y text-sm">
        <Detail label="Date">{formatDate(doc.createdDate)}</Detail>
        <Detail label="Correspondent">
          {doc.correspondent && <button type="button" title={`Everything from ${doc.correspondent}`} className={LINK} onClick={() => openSender(String(doc.correspondentId))}>{doc.correspondent}</button>}
        </Detail>
        <Detail label="Type">{doc.documentType && <FilterLink field="documentType" id={doc.documentTypeId} name={doc.documentType} />}</Detail>
        {tags.length > 0 && (
          <Detail label="Tags">
            <span className="flex flex-wrap gap-1">
              {tags.map((tag) => <FilterLink key={tag.id} field="tags" id={tag.id} name={tag.name}><TagPill tag={tag} /></FilterLink>)}
            </span>
          </Detail>
        )}
        {doc.customFields.filter((cf) => cf.display != null && !above.has(`cf:${cf.fieldId}`)).map((cf) => <Detail key={cf.fieldId} label={cf.fieldName}><FieldValue cf={cf} /></Detail>)}
      </dl>
      <details className="border-t text-sm">
        <summary className="cursor-pointer py-1.5 font-semibold text-primary">More</summary>
        <dl className="divide-y">
          <Detail label="Storage path">{doc.storagePath && <FilterLink field="storagePath" id={doc.storagePathId} name={doc.storagePath} />}</Detail>
          <Detail label="Pages">{doc.pageCount}</Detail>
          <Detail label="Added">{formatDate(doc.addedDate)}</Detail>
          <Detail label="Changed">{formatDate(doc.modifiedDate)}</Detail>
          <Detail label="File name">{doc.originalFileName}</Detail>
          <Detail label="Number">{doc.id}</Detail>
        </dl>
      </details>
    </>
  )
}

export function Preview({ doc }: { doc: NormalizedDocument }) {
  return (
    <Suspense fallback={<Thumbnail id={doc.id} />}>
      <Pages key={doc.id} id={doc.id} />
    </Suspense>
  )
}

/** The pages first, beside the details where there is room for both. */
export function DocumentDetails({ doc, wide = false }: { doc: NormalizedDocument; wide?: boolean }) {
  return (
    <div className={cn('grid gap-5', wide && '2xl:grid-cols-2')}>
      <div className="space-y-4">
        <KeyFacts doc={doc} />
        <section aria-label="Pages" tabIndex={0} className={cn('max-h-[55vh] overflow-y-auto', wide && '2xl:max-h-[calc(100vh-14rem)]')}><Preview doc={doc} /></section>
      </div>
      <div className="space-y-4">
        <OpenInPaperless doc={doc} className="w-full" />
        <DetailList doc={doc} />
      </div>
    </div>
  )
}

/** Moves through the list the document was opened from. */
export function StepButtons() {
  const { selected, sequence, select } = useApp()
  const at = selected ? sequence.indexOf(selected.id) : -1
  if (at < 0 || sequence.length < 2) return null
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Previous document" disabled={at === 0} onClick={() => select(sequence[at - 1])}><ChevronLeft /></Button>
      <Button variant="ghost" size="icon" aria-label="Next document" disabled={at === sequence.length - 1} onClick={() => select(sequence[at + 1])}><ChevronRight /></Button>
    </>
  )
}

export function useStepKeys() {
  const { selected, sequence, select } = useApp()
  return (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key]
    // The pages scroll with the same keys while they have the focus.
    if (!step || (e.target as HTMLElement).closest('[aria-label="Pages"], input, select, textarea')) return
    const at = selected ? sequence.indexOf(selected.id) : -1
    const next = at >= 0 ? sequence[at + step] : undefined
    if (next === undefined) return
    e.preventDefault()
    select(next)
  }
}

export function DocumentPanel() {
  const { selected: doc, url, closeDocument } = useApp()
  // Opened from something that lies over the page, it is shown there instead.
  const open = doc !== undefined && !url.list && !url.sender && !url.review
  const heading = useRef<HTMLHeadingElement>(null)
  const onKeyDown = useStepKeys()

  const close = useRef(closeDocument)
  useEffect(() => {
    close.current = closeDocument
  })
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    heading.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      // Escape that closes a menu or dialog is marked as handled by Radix.
      if (e.key === 'Escape' && !e.defaultPrevented) close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus()
    }
  }, [open])

  if (!open) return null
  return (
    <aside
      aria-label="Document details"
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-40 overflow-y-auto bg-card p-5 lg:static lg:z-auto lg:w-96 lg:shrink-0 lg:border-l 2xl:w-[48rem]"
    >
      <div className="mb-3 flex items-start gap-1">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 text-xl leading-tight font-semibold break-words outline-none">{doc.title}</h2>
        <StepButtons />
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={closeDocument}><X /></Button>
      </div>
      <DocumentDetails doc={doc} wide />
    </aside>
  )
}
