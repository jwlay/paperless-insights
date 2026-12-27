import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react'
import { TagPill } from '@/components/TagPill'
import { Thumbnail } from '@/components/Thumbnail'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { displayValue } from '@/core/catalog'
import { formatDate } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'

function Detail({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === '') return null
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5">
      <dt className="break-words text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

/** A value that narrows the page to documents that share it. */
function FilterLink({ field, id, name, onUse, children }: { field: string; id: string | number | null; name: string; onUse: () => void; children?: ReactNode }) {
  const { addFilter } = useApp()
  return (
    <button
      type="button"
      title={`Show only documents with ${name}`}
      className="text-left underline decoration-border underline-offset-2 hover:text-primary hover:decoration-primary"
      onClick={() => {
        addFilter({ field, op: 'anyOf', values: [String(id)] })
        onUse()
      }}
    >
      {children ?? name}
    </button>
  )
}

export function DocumentDetails({ doc, onFilter = () => {} }: { doc: NormalizedDocument; onFilter?: () => void }) {
  const { all, catalog, select } = useApp()
  const [large, setLarge] = useState(false)
  const choice = (field: 'correspondent' | 'documentType' | 'storagePath') =>
    doc[field] && <FilterLink field={field} id={doc[`${field}Id`]} name={doc[field]} onUse={onFilter} />
  return (
    <>
      <Button asChild className="mb-5 w-full">
        <a href={doc.paperlessUrl} target="_blank" rel="noopener noreferrer">
          Open in Paperless
          <ExternalLink />
        </a>
      </Button>
      {doc.gaps.length > 0 && (
        <p className="mb-4 border-l-[3px] border-flag py-0.5 pl-3 text-sm">
          Missing: {doc.gaps.map((ref) => catalog.byRef.get(ref)?.label ?? ref).join(', ')}
        </p>
      )}
      <dl className="mb-5 divide-y text-sm">
        <Detail label="Date">{formatDate(doc.createdDate)}</Detail>
        <Detail label="Correspondent">{choice('correspondent')}</Detail>
        <Detail label="Type">{choice('documentType')}</Detail>
        {doc.tags.length > 0 && (
          <Detail label="Tags">
            <span className="flex flex-wrap gap-1">
              {doc.tags.map((tag) => (
                <FilterLink key={tag.id} field="tags" id={tag.id} name={tag.name} onUse={onFilter}><TagPill tag={tag} /></FilterLink>
              ))}
            </span>
          </Detail>
        )}
        {doc.customFields.map((cf) => {
          const linked = cf.links?.map((id) => ({ id, title: all.find((d) => d.id === id)?.title }))
          return (
            <Detail key={cf.fieldId} label={cf.fieldName}>
              {linked?.length ? (
                <ul className="space-y-1">
                  {linked.map(({ id, title }) => (
                    <li key={id}>
                      {title ? (
                        <button type="button" className="text-left text-primary underline underline-offset-2" onClick={() => select(id, linked.filter((l) => l.title).map((l) => l.id))}>{title}</button>
                      ) : (
                        `Document ${id}, not available`
                      )}
                    </li>
                  ))}
                </ul>
              ) : cf.display == null ? null : cf.dataType === 'url' && /^https?:\/\//i.test(cf.display) ? (
                <a href={cf.display} target="_blank" rel="noopener noreferrer" className="text-primary underline">{cf.display}</a>
              ) : cf.dataType === 'select' && cf.raw != null ? (
                <FilterLink field={`cf:${cf.fieldId}`} id={cf.raw} name={cf.display} onUse={onFilter} />
              ) : (
                displayValue(cf)
              )}
            </Detail>
          )
        })}
        <Detail label="Storage path">{choice('storagePath')}</Detail>
        <Detail label="Pages">{doc.pageCount}</Detail>
        <Detail label="Added">{formatDate(doc.addedDate)}</Detail>
        <Detail label="File name">{doc.originalFileName}</Detail>
      </dl>
      <button type="button" aria-label="Enlarge the first page" className="block w-full cursor-zoom-in" onClick={() => setLarge(true)}>
        <Thumbnail key={doc.id} id={doc.id} />
      </button>
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle className="pr-8">{doc.title}</DialogTitle>
          <DialogDescription>First page. The whole document is in Paperless.</DialogDescription>
          <Thumbnail id={doc.id} />
        </DialogContent>
      </Dialog>
    </>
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
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const at = selected ? sequence.indexOf(selected.id) : -1
    const next = step && at >= 0 ? sequence[at + step] : undefined
    if (next !== undefined) select(next)
  }
}

export function DocumentPanel() {
  const { selected: doc, drill, select } = useApp()
  // Opened from the list behind a number, it is shown there instead.
  const open = doc !== undefined && drill === null
  const heading = useRef<HTMLHeadingElement>(null)
  const onKeyDown = useStepKeys()

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    heading.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      // Escape that closes a menu or dialog is marked as handled by Radix.
      if (e.key === 'Escape' && !e.defaultPrevented) select(null)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus()
    }
  }, [open, select])

  if (!open) return null
  return (
    <aside
      aria-label="Document details"
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-40 overflow-y-auto bg-card p-5 lg:static lg:z-auto lg:w-96 lg:shrink-0 lg:border-l"
    >
      <div className="mb-4 flex items-start gap-1">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 text-xl leading-tight font-semibold break-words outline-none">{doc.title}</h2>
        <StepButtons />
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={() => select(null)}><X /></Button>
      </div>
      <DocumentDetails doc={doc} />
    </aside>
  )
}
