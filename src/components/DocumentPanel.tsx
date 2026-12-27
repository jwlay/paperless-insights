import { useEffect, type ReactNode } from 'react'
import { ExternalLink, X } from 'lucide-react'
import { TagPill } from '@/components/TagPill'
import { Thumbnail } from '@/components/Thumbnail'
import { Button } from '@/components/ui/button'
import { useArchiveContext } from '@/context/ArchiveContext'
import { formatDate } from '@/lib/format'

function Detail({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === '') return null
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

export function DocumentPanel() {
  const { documents, selectedId, select } = useArchiveContext()
  const doc = selectedId == null ? undefined : documents.find((d) => d.id === selectedId)
  const open = doc !== undefined

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // Escape that closes a menu or dialog is marked as handled by Radix.
      if (e.key === 'Escape' && !e.defaultPrevented) select(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, select])

  if (!doc) return null
  return (
    <aside
      aria-label="Document details"
      className="fixed inset-0 z-40 overflow-y-auto bg-card p-5 lg:static lg:z-auto lg:w-96 lg:shrink-0 lg:border-l"
    >
      <div className="mb-4 flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-xl leading-tight font-semibold break-words">{doc.title}</h2>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={() => select(null)}>
          <X />
        </Button>
      </div>
      <Button asChild className="mb-5 w-full">
        <a href={doc.paperlessUrl} target="_blank" rel="noopener noreferrer">
          Open in Paperless
          <ExternalLink />
        </a>
      </Button>
      {doc.missingFields.length > 0 && (
        <p className="mb-4 border-l-[3px] border-flag py-0.5 pl-3 text-sm">
          Missing: {doc.missingFields.join(', ')}
        </p>
      )}
      <dl className="mb-5 divide-y text-sm">
        <Detail label="Date">{formatDate(doc.createdDate)}</Detail>
        <Detail label="Correspondent">{doc.correspondent}</Detail>
        <Detail label="Type">{doc.documentType}</Detail>
        {doc.tags.length > 0 && (
          <Detail label="Tags">
            <span className="flex flex-wrap gap-1">
              {doc.tags.map((tag) => (
                <TagPill key={tag.id} tag={tag} />
              ))}
            </span>
          </Detail>
        )}
        {doc.customFields.map((cf) => (
          <Detail key={cf.fieldId} label={cf.fieldName}>
            {cf.dataType === 'url' && /^https?:\/\//i.test(cf.display ?? '') ? (
              <a href={cf.display!} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                {cf.display}
              </a>
            ) : (
              cf.display
            )}
          </Detail>
        ))}
        <Detail label="Storage path">{doc.storagePath}</Detail>
        <Detail label="Pages">{doc.pageCount}</Detail>
        <Detail label="Added">{formatDate(doc.addedDate)}</Detail>
        <Detail label="File name">{doc.originalFileName}</Detail>
      </dl>
      <Thumbnail key={doc.id} id={doc.id} />
    </aside>
  )
}
