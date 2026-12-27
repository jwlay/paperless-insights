import type { ColDef, ICellRendererParams } from 'ag-grid-community'
import { ExternalLink } from 'lucide-react'
import { TagPill } from '@/components/TagPill'
import type { Sort } from '@/context/AppContext'
import { dateOf, displayValue, customValue, isEmpty, numberOf, textOf, type Catalog, type Field } from '@/core/catalog'
import type { Csv } from '@/core/csv'
import type { Columns } from '@/core/schema'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import type { NormalizedDocument } from '@/models/document'

const SHOWN = new Set(['created', 'title', 'correspondent', 'documentType', 'tags'])
/** All there is room for beside an open document. */
const NARROW = new Set(['created', 'title'])
const SIZES: Record<string, Partial<ColDef<NormalizedDocument>>> = {
  created: { width: 150 },
  title: { flex: 4, minWidth: 200 },
  correspondent: { flex: 1, minWidth: 140 },
  documentType: { width: 125 },
  tags: { flex: 1, minWidth: 170 },
  pageCount: { width: 90 },
}

/** Text a document has in a field, for the table, sorting and CSV. */
export function cellText(doc: NormalizedDocument, field: Field, hiddenTags: Set<string>): string {
  switch (field.ref) {
    case 'tags':
      return doc.tags.filter((t) => !hiddenTags.has(String(t.id))).map((t) => t.name).join(', ')
    case 'correspondent':
    case 'documentType':
    case 'storagePath':
      return doc[field.ref] ?? ''
    case 'missing':
      return doc.gaps.map((ref) => field.options.find((o) => o.id === ref)?.label ?? ref).join(', ')
  }
  const custom = customValue(doc, field.ref)
  return custom ? displayValue(custom) : (textOf(doc, field.ref) ?? '')
}

/** Every field in the order and visibility the settings ask for. */
export function arrangeColumns(catalog: Catalog, docs: NormalizedDocument[], columns: Columns, key: { money?: string; category?: string }): { field: Field; visible: boolean }[] {
  const filled = new Map(catalog.fields.map((f) => [f.ref, docs.reduce((n, d) => n + Number(!isEmpty(d, f)), 0)]))
  // What an archive is usually read by comes first, everything else after it, most used first.
  const main = [key.money, key.category].filter((ref) => ref !== undefined)
  const custom = catalog.fields
    .filter((f) => f.ref.startsWith('cf:') && !main.includes(f.ref))
    .sort((a, b) => filled.get(b.ref)! - filled.get(a.ref)!)
    .map((f) => f.ref)
  const standard = ['created', 'title', 'correspondent', ...main, 'documentType', 'tags', ...custom, 'storagePath', 'pageCount', 'fileName', 'added', 'modified', 'missing']
  const wanted = columns.order?.filter((ref) => catalog.byRef.has(ref)) ?? []
  const order = [...wanted, ...standard.filter((ref) => !wanted.includes(ref))]
  return order.map((ref) => ({
    field: catalog.byRef.get(ref)!,
    visible:
      columns.visible?.[ref] ?? (filled.get(ref)! > 0 && (SHOWN.has(ref) || main.includes(ref))),
  }))
}

function TagsCell({ data, column, context }: ICellRendererParams<NormalizedDocument>) {
  if (!data) return null
  const { hiddenTags } = context as { hiddenTags: Set<string> }
  const tags = data.tags.filter((t) => !hiddenTags.has(String(t.id)))
  // ponytail: text width is estimated; measure it if labels get cut in practice.
  const room = (column?.getActualWidth() ?? 180) - 60
  const upTo = (end: number) => tags.slice(0, end).reduce((n, t) => n + t.name.length * 6.5 + 20, 0)
  const shown = tags.filter((_, i) => i === 0 || upTo(i + 1) < room)
  const rest = tags.slice(shown.length)
  return (
    <div className="flex h-full items-center gap-1 overflow-hidden" title={tags.map((t) => t.name).join(', ')}>
      {shown.map((tag) => <TagPill key={tag.id} tag={tag} />)}
      {rest.length > 0 && (
        <span className="text-xs font-semibold">
          <span aria-hidden="true">+{rest.length}</span>
          <span className="sr-only">{rest.map((t) => t.name).join(', ')}</span>
        </span>
      )}
    </div>
  )
}

function SenderCell({ data, context }: ICellRendererParams<NormalizedDocument>) {
  if (!data?.correspondent) return null
  return (
    <button type="button" tabIndex={-1} title={`Everything from ${data.correspondent}`} className="block max-w-full truncate hover:text-primary hover:underline" onClick={() => context.openSender(String(data.correspondentId))}>
      {data.correspondent}
    </button>
  )
}

function OpenLinkCell({ data }: ICellRendererParams<NormalizedDocument>) {
  if (!data) return null
  return (
    <a
      href={data.paperlessUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${data.title} in Paperless`}
      title="Open in Paperless"
      className="flex h-full items-center justify-center text-primary"
    >
      <ExternalLink className="size-4" />
    </a>
  )
}

const DEFAULT_SORT: Sort = [{ colId: 'created', sort: 'desc' }]

export function buildColumnDefs(arranged: { field: Field; visible: boolean }[], columns: Columns, sort: Sort = DEFAULT_SORT, beside?: { money?: string }): ColDef<NormalizedDocument>[] {
  const defs = arranged.map(({ field, visible }): ColDef<NormalizedDocument> => {
    const { ref, type } = field
    const sorted = sort.findIndex((s) => s.colId === ref)
    const width = columns.widths?.[ref]
    const numeric = type === 'money' || type === 'number'
    return {
      colId: ref,
      headerName: field.label,
      hide: beside ? !(NARROW.has(ref) || ref === beside.money) : !visible,
      ...(width && !beside ? { width } : (SIZES[ref] ?? { width: 140 })),
      sort: sorted < 0 ? null : sort[sorted].sort,
      sortIndex: sorted < 0 ? null : sorted,
      // Fixed, because a mostly empty column gives AG Grid nothing to infer from.
      cellDataType: false,
      ...(numeric && { type: 'rightAligned' }),
      ...(ref === 'tags' && { cellRenderer: TagsCell }),
      ...(ref === 'correspondent' && { cellRenderer: SenderCell }),
      valueGetter: ({ data, context }) => {
        if (!data) return null
        if (numeric) return numberOf(data, ref)?.value ?? null
        if (type === 'date') return dateOf(data, ref)
        return cellText(data, field, context.hiddenTags) || null
      },
      valueFormatter: ({ data, value }) => {
        if (value == null || !data) return ''
        if (type === 'date') return formatDate(value)
        if (type === 'money') return formatMoney(value, numberOf(data, ref)?.currency ?? null)
        return type === 'number' ? formatNumber(value) : String(value)
      },
      ...(!numeric && type !== 'date' && { comparator: (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', undefined, { numeric: true }) }),
    }
  })
  return [
    ...defs,
    { colId: 'open', headerName: '', headerComponentParams: {}, cellRenderer: OpenLinkCell, sortable: false, resizable: false, suppressMovable: true, width: 48, pinned: 'right', lockPinned: true },
  ]
}

/** The same order the table has, for the phone's list. */
export function sortDocuments(docs: NormalizedDocument[], catalog: Catalog, sort: Sort = DEFAULT_SORT): NormalizedDocument[] {
  const { colId, sort: direction } = sort[0] ?? DEFAULT_SORT[0]
  const field = catalog.byRef.get(colId)
  if (!field) return docs
  const none = new Set<string>()
  const key = (d: NormalizedDocument) =>
    field.type === 'date' ? (dateOf(d, colId) ?? '') : field.type === 'money' || field.type === 'number' ? (numberOf(d, colId)?.value ?? -Infinity) : cellText(d, field, none)
  const keyed = docs.map((doc) => ({ doc, k: key(doc) }))
  keyed.sort((a, b) => (typeof a.k === 'string' && typeof b.k === 'string' ? a.k.localeCompare(b.k) : a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
  if (direction === 'desc') keyed.reverse()
  return keyed.map((x) => x.doc)
}

/** Plain numbers with the currency beside them, ISO dates, and the way back to Paperless. */
export function documentRows(docs: NormalizedDocument[], fields: Field[], hiddenTags: Set<string>): Csv {
  return [
    ['Document ID', ...fields.flatMap((f) => (f.type === 'money' ? [f.label, `${f.label} currency`] : [f.label])), 'Link'],
    ...docs.map((doc) => [
      doc.id,
      ...fields.flatMap((f) => {
        const amount = f.type === 'money' || f.type === 'number' ? numberOf(doc, f.ref) : null
        if (f.type === 'money') return [amount?.value, amount?.currency]
        if (f.type === 'number') return [amount?.value]
        return [f.type === 'date' ? dateOf(doc, f.ref) : cellText(doc, f, hiddenTags)]
      }),
      doc.paperlessUrl,
    ]),
  ]
}
