import type { ColDef, ICellRendererParams } from 'ag-grid-community'
import type { DocumentTag, NormalizedDocument } from '@/models/document'
import { ExternalLink } from 'lucide-react'
import { TagPill } from '@/components/TagPill'
import { formatAmount, formatDate } from '@/lib/format'
import { isNumericDataType, type CustomFieldDef } from '@/parsing/customFields'

export function getColId(col: ColDef<NormalizedDocument>): string | undefined {
  return col.colId ?? (typeof col.field === 'string' ? col.field : undefined)
}

// AG Grid calls this from valueFormatter, getQuickFilterText, and
// filterValueGetter, and doesn't consistently pass the raw array in every
// case — sometimes it's already-formatted text from a prior pass. Handle
// both rather than relying on which one it happens to be.
export function tagsAsText(tags: DocumentTag[] | string | null | undefined): string {
  if (typeof tags === 'string') return tags
  return tags?.map((tag) => tag.name).join(', ') ?? ''
}

function TagsCellRenderer(params: ICellRendererParams<NormalizedDocument, DocumentTag[]>) {
  const tags = params.value ?? []
  if (tags.length === 0) return null
  return (
    <div className="flex h-full items-center gap-1 overflow-hidden">
      {tags.map((tag) => (
        <TagPill key={tag.id} tag={tag} />
      ))}
    </div>
  )
}

function OpenLinkCellRenderer(params: ICellRendererParams<NormalizedDocument, string>) {
  if (!params.value) return null
  return (
    <a
      href={params.value}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${params.data?.title ?? 'document'} in Paperless`}
      title="Open in Paperless"
      className="flex h-full items-center justify-center text-primary"
    >
      <ExternalLink className="size-4" />
    </a>
  )
}

// One column per custom field actually defined in Paperless — sorting/filtering
// operate on a type-appropriate raw value (number for monetary/integer/float,
// display text otherwise), while the cell always shows the parsed display text
// (e.g. "USD 25.11", "Yes"/"No", a resolved select option).
function customFieldColumn(def: CustomFieldDef): ColDef<NormalizedDocument> {
  const numeric = isNumericDataType(def.dataType)
  const find = (doc?: NormalizedDocument) => doc?.customFields.find((c) => c.fieldId === def.id)
  return {
    colId: `customField:${def.id}`,
    headerName: def.name,
    // Fixed, because a mostly empty column gives AG Grid nothing to infer from.
    cellDataType: numeric ? 'number' : def.dataType === 'date' ? 'dateString' : 'text',
    valueGetter: (params) => {
      const cf = find(params.data)
      if (numeric) return cf?.numericValue ?? null
      return (def.dataType === 'date' ? cf?.raw : cf?.display) ?? null
    },
    valueFormatter: (params) => {
      const cf = find(params.data)
      if (def.dataType === 'monetary' && cf?.numericValue != null) {
        return [cf.currency, formatAmount(cf.numericValue)].filter(Boolean).join(' ')
      }
      return cf?.display ?? ''
    },
    filter: numeric ? 'agNumberColumnFilter' : def.dataType === 'date' ? 'agDateColumnFilter' : 'agTextColumnFilter',
    type: numeric ? 'rightAligned' : undefined,
    minWidth: 130,
  }
}

const MAX_CUSTOM_COLUMNS = 4

/**
 * Which columns to leave out until asked for: those this archive never fills,
 * and all but its most used custom fields.
 */
export function defaultHiddenColumns(docs: NormalizedDocument[], defs: CustomFieldDef[]): Set<string> {
  const hidden = new Set(['originalFileName'])
  for (const key of ['correspondent', 'documentType', 'storagePath', 'pageCount'] as const) {
    if (!docs.some((doc) => doc[key] != null)) hidden.add(key)
  }
  if (!docs.some((doc) => doc.tags.length > 0)) hidden.add('tags')

  const uses = new Map<number, number>()
  for (const doc of docs) {
    for (const cf of doc.customFields) {
      if (cf.display != null) uses.set(cf.fieldId, (uses.get(cf.fieldId) ?? 0) + 1)
    }
  }
  const shown = new Set(
    [...uses].sort((a, b) => b[1] - a[1]).slice(0, MAX_CUSTOM_COLUMNS).map(([id]) => id),
  )
  for (const def of defs) if (!shown.has(def.id)) hidden.add(`customField:${def.id}`)
  return hidden
}

export function buildDocumentColumnDefs(customFieldDefs: CustomFieldDef[]): ColDef<NormalizedDocument>[] {
  return [
    { field: 'createdDate', headerName: 'Date', sort: 'desc', filter: 'agDateColumnFilter', cellDataType: 'dateString', valueFormatter: (params) => formatDate(params.value), width: 130 },
    { field: 'title', headerName: 'Title', flex: 3, minWidth: 300 },
    { field: 'correspondent', headerName: 'Correspondent', flex: 1, minWidth: 160 },
    {
      field: 'tags',
      headerName: 'Tags',
      cellRenderer: TagsCellRenderer,
      // Explicit, rather than leaving AG Grid to infer one for CSV export /
      // quick filter — an inferred formatter for an array-of-objects column
      // was crashing (AG Grid warning #48) as soon as the quick filter ran.
      valueFormatter: (params) => tagsAsText(params.value),
      getQuickFilterText: (params) => tagsAsText(params.value),
      filter: 'agTextColumnFilter',
      filterValueGetter: (params) => tagsAsText(params.data?.tags),
      flex: 1,
      minWidth: 180,
    },
    { field: 'documentType', headerName: 'Type', flex: 1, minWidth: 150 },
    { field: 'storagePath', headerName: 'Storage path', flex: 1, minWidth: 130 },
    { field: 'pageCount', headerName: 'Pages', width: 90 },
    { field: 'originalFileName', headerName: 'File name', flex: 1, minWidth: 200 },
    // Custom fields vary per Paperless instance, so they go after the
    // metadata every user has, not sandwiched in the middle pushing
    // universal columns further right the more custom fields someone has.
    ...customFieldDefs.map(customFieldColumn),
    {
      field: 'paperlessUrl',
      headerName: '',
      cellRenderer: OpenLinkCellRenderer,
      sortable: false,
      filter: false,
      resizable: false,
      width: 56,
    },
  ]
}
