import type { PaperlessDocument } from '@/api/types'
import {
  parseCustomFieldValue,
  type CustomFieldDef,
  type ParsedCustomFieldValue,
} from '@/parsing/customFields'

export interface DocumentTag {
  id: number
  name: string
  color: string
  textColor: string
  isInbox?: boolean
}

export interface NormalizedDocument {
  id: number
  title: string
  /** YYYY-MM-DD, as printed on the document. */
  createdDate: string | null
  addedDate: string | null
  modifiedDate: string | null
  correspondent: string | null
  correspondentId: number | null
  documentType: string | null
  documentTypeId: number | null
  storagePath: string | null
  storagePathId: number | null
  tags: DocumentTag[]
  pageCount: number | null
  originalFileName: string | null
  paperlessUrl: string
  /** Fields it should have but doesn't, as field refs. */
  gaps: string[]
  /** One entry per field defined in Paperless, whether or not this document has it. */
  customFields: ParsedCustomFieldValue[]
}

export interface DocumentLookups {
  correspondents: Map<number, string>
  documentTypes: Map<number, string>
  storagePaths: Map<number, string>
  tags: Map<number, DocumentTag>
}

export function toNormalizedDocument(
  doc: PaperlessDocument,
  lookups: DocumentLookups,
  customFieldDefs: CustomFieldDef[],
  expected: { correspondent: boolean; documentType: boolean },
  baseUrl: string,
): NormalizedDocument {
  const rawByField = new Map(doc.custom_fields.map((cf) => [cf.field, cf.value]))
  const customFields = customFieldDefs.map((def) => ({
    ...parseCustomFieldValue(def, rawByField.get(def.id)),
    assigned: rawByField.has(def.id),
  }))

  const gaps: string[] = []
  if (expected.correspondent && doc.correspondent == null) gaps.push('correspondent')
  if (expected.documentType && doc.document_type == null) gaps.push('documentType')
  // Paperless attaches custom fields per document, so only a field that was
  // attached and left empty is a gap.
  for (const cf of customFields) {
    if (cf.assigned && cf.display == null) gaps.push(`cf:${cf.fieldId}`)
  }

  const name = (id: number | null, names: Map<number, string>) =>
    id == null ? null : (names.get(id) ?? null)

  return {
    id: doc.id,
    title: doc.title,
    createdDate: (doc.created_date ?? doc.created)?.slice(0, 10) ?? null,
    addedDate: doc.added,
    modifiedDate: doc.modified,
    correspondentId: doc.correspondent,
    documentTypeId: doc.document_type,
    storagePathId: doc.storage_path,
    correspondent: name(doc.correspondent, lookups.correspondents),
    documentType: name(doc.document_type, lookups.documentTypes),
    storagePath: name(doc.storage_path, lookups.storagePaths),
    tags: doc.tags
      .map((id) => lookups.tags.get(id))
      .filter((tag): tag is DocumentTag => Boolean(tag)),
    pageCount: doc.page_count ?? null,
    originalFileName: doc.original_file_name,
    paperlessUrl: `${baseUrl}/documents/${doc.id}/details`,
    gaps,
    customFields,
  }
}
