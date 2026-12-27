import type { DocumentTag, NormalizedDocument } from '@/models/document'
import type { CustomFieldDef, ParsedCustomFieldValue } from '@/parsing/customFields'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { dayOf } from './dates'

export type FieldType = 'tags' | 'choice' | 'money' | 'number' | 'date' | 'text' | 'boolean' | 'link' | 'gaps'

export interface Option {
  id: string
  label: string
}
export interface Field {
  ref: string
  label: string
  type: FieldType
  /** For tags, choices and gaps. */
  options: Option[]
}

/** What exists in this archive: every field that can be filtered, grouped or measured. */
export interface Catalog {
  fields: Field[]
  byRef: Map<string, Field>
  tags: DocumentTag[]
}

export interface Lookups {
  tags: DocumentTag[]
  correspondents: Option[]
  documentTypes: Option[]
  storagePaths: Option[]
}

const CUSTOM_TYPES: Record<string, FieldType> = {
  monetary: 'money',
  integer: 'number',
  float: 'number',
  date: 'date',
  boolean: 'boolean',
  select: 'choice',
  documentlink: 'link',
}

export function buildCatalog(lookups: Lookups, defs: CustomFieldDef[]): Catalog {
  const field = (ref: string, label: string, type: FieldType, options: Option[] = []): Field => ({
    ref, label, type, options,
  })
  const fields: Field[] = [
    field('tags', 'Tags', 'tags', lookups.tags.map((t) => ({ id: String(t.id), label: t.name }))),
    field('correspondent', 'Correspondent', 'choice', lookups.correspondents),
    field('documentType', 'Type', 'choice', lookups.documentTypes),
    field('created', 'Document date', 'date'),
    ...defs.map((def) => field(`cf:${def.id}`, def.name, CUSTOM_TYPES[def.dataType] ?? 'text', def.selectOptions)),
    field('storagePath', 'Storage path', 'choice', lookups.storagePaths),
    field('added', 'Date added', 'date'),
    field('modified', 'Date changed', 'date'),
    field('title', 'Title', 'text'),
    field('fileName', 'File name', 'text'),
    field('pageCount', 'Pages', 'number'),
    field('missing', 'Missing metadata', 'gaps', [
      { id: 'correspondent', label: 'Correspondent' },
      { id: 'documentType', label: 'Type' },
      ...defs.map((def) => ({ id: `cf:${def.id}`, label: def.name })),
      { id: 'storagePath', label: 'Storage path' },
      { id: 'tags', label: 'Tags' },
    ]),
  ]
  return { fields, byRef: new Map(fields.map((f) => [f.ref, f])), tags: lookups.tags }
}

export function customValue(doc: NormalizedDocument, ref: string): ParsedCustomFieldValue | undefined {
  return ref.startsWith('cf:') ? doc.customFields.find((c) => `cf:${c.fieldId}` === ref) : undefined
}

/** IDs a document has for tags, choices and gaps. */
export function idsOf(doc: NormalizedDocument, ref: string): string[] {
  switch (ref) {
    case 'tags':
      return doc.tags.map((t) => String(t.id))
    case 'correspondent':
    case 'documentType':
    case 'storagePath': {
      const id = doc[`${ref}Id`]
      return id == null ? [] : [String(id)]
    }
    case 'missing':
      return doc.gaps
    default: {
      const raw = customValue(doc, ref)?.raw
      return raw == null ? [] : [raw]
    }
  }
}

export function dateOf(doc: NormalizedDocument, ref: string): string | null {
  if (ref === 'created') return doc.createdDate
  if (ref === 'added') return dayOf(doc.addedDate)
  if (ref === 'modified') return dayOf(doc.modifiedDate)
  return dayOf(customValue(doc, ref)?.raw)
}

export function numberOf(doc: NormalizedDocument, ref: string): { value: number; currency: string | null } | null {
  if (ref === 'pageCount') return doc.pageCount == null ? null : { value: doc.pageCount, currency: null }
  const cf = customValue(doc, ref)
  return cf?.numericValue == null ? null : { value: cf.numericValue, currency: cf.currency }
}

export function textOf(doc: NormalizedDocument, ref: string): string | null {
  if (ref === 'title') return doc.title || null
  if (ref === 'fileName') return doc.originalFileName
  return customValue(doc, ref)?.display ?? null
}

export function isEmpty(doc: NormalizedDocument, field: Field): boolean {
  switch (field.type) {
    case 'tags':
    case 'choice':
    case 'gaps':
      return idsOf(doc, field.ref).length === 0
    case 'date':
      return dateOf(doc, field.ref) == null
    case 'money':
    case 'number':
      return numberOf(doc, field.ref) == null
    default:
      return textOf(doc, field.ref) == null
  }
}

/** A custom value as shown to people, in their locale. */
export function displayValue(cf: ParsedCustomFieldValue): string {
  if (cf.numericValue != null) {
    return cf.dataType === 'monetary' ? formatMoney(cf.numericValue, cf.currency) : formatNumber(cf.numericValue)
  }
  if (cf.dataType === 'date') return formatDate(cf.raw)
  return cf.display ?? ''
}

export function optionLabel(field: Field | undefined, id: string): string {
  return field?.options.find((o) => o.id === id)?.label ?? `${id} (not found)`
}
