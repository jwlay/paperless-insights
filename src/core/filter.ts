import type { NormalizedDocument } from '@/models/document'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import {
  dateOf, displayValue, idsOf, isEmpty, numberOf, optionLabel, textOf,
  type Catalog, type Field, type FieldType,
} from './catalog'
import { relativeRange, today } from './dates'
import type { Clause, Condition, Filter, RELATIVE_PERIODS } from './schema'

export type Op = Condition['op']

export const OPS: Record<FieldType, { op: Op; label: string }[]> = {
  tags: [
    { op: 'anyOf', label: 'has any of' },
    { op: 'allOf', label: 'has all of' },
    { op: 'noneOf', label: 'has none of' },
    { op: 'empty', label: 'has no tags' },
  ],
  choice: [
    { op: 'anyOf', label: 'is any of' },
    { op: 'noneOf', label: 'is none of' },
    { op: 'empty', label: 'is empty' },
    { op: 'set', label: 'is set' },
  ],
  gaps: [
    { op: 'set', label: 'is anything' },
    { op: 'anyOf', label: 'is any of' },
    { op: 'empty', label: 'is nothing' },
  ],
  money: [
    { op: 'between', label: 'is between' },
    { op: 'greater', label: 'is greater than' },
    { op: 'less', label: 'is less than' },
    { op: 'equal', label: 'is equal to' },
    { op: 'empty', label: 'is empty' },
    { op: 'set', label: 'is set' },
  ],
  number: [],
  date: [
    { op: 'relative', label: 'is in' },
    { op: 'between', label: 'is between' },
    { op: 'empty', label: 'is empty' },
    { op: 'set', label: 'is set' },
  ],
  text: [
    { op: 'contains', label: 'contains' },
    { op: 'notContains', label: 'does not contain' },
    { op: 'empty', label: 'is empty' },
    { op: 'set', label: 'is set' },
  ],
  boolean: [
    { op: 'yes', label: 'is yes' },
    { op: 'no', label: 'is no' },
    { op: 'empty', label: 'is empty' },
  ],
  link: [
    { op: 'set', label: 'has a link' },
    { op: 'empty', label: 'has no link' },
  ],
}
OPS.number = OPS.money

export const RELATIVE_LABELS: Record<(typeof RELATIVE_PERIODS)[number], string> = {
  thisMonth: 'this month',
  lastMonth: 'last month',
  thisYear: 'this year',
  lastYear: 'last year',
  last30Days: 'the last 30 days',
  last90Days: 'the last 90 days',
  next30Days: 'the next 30 days',
  overdue: 'the past (overdue)',
}

export function matchesCondition(doc: NormalizedDocument, c: Condition, catalog: Catalog, now = today()): boolean {
  const field = catalog.byRef.get(c.field)
  // A condition on something that no longer exists matches nothing; the filter
  // bar marks it, rather than quietly showing more documents than asked for.
  if (!field) return false
  if (c.op === 'empty') return isEmpty(doc, field)
  if (c.op === 'set') return !isEmpty(doc, field)

  switch (field.type) {
    case 'tags':
    case 'choice':
    case 'gaps': {
      const ids = idsOf(doc, field.ref)
      const values = c.values ?? []
      if (c.op === 'anyOf') return values.some((v) => ids.includes(v))
      if (c.op === 'allOf') return values.every((v) => ids.includes(v))
      if (c.op === 'noneOf') return !values.some((v) => ids.includes(v))
      return false
    }
    case 'money':
    case 'number': {
      const amount = numberOf(doc, field.ref)
      if (!amount || (c.currency && amount.currency !== c.currency)) return false
      if (c.op === 'greater') return amount.value > (c.value ?? -Infinity)
      if (c.op === 'less') return amount.value < (c.value ?? Infinity)
      if (c.op === 'equal') return amount.value === c.value
      return amount.value >= (c.min ?? -Infinity) && amount.value <= (c.max ?? Infinity)
    }
    case 'date': {
      const day = dateOf(doc, field.ref)
      if (!day) return false
      const { from, to } = c.op === 'relative' ? relativeRange(c.period ?? 'thisYear', now) : c
      return (!from || day >= from) && (!to || day <= to)
    }
    case 'boolean':
      return textOf(doc, field.ref) === (c.op === 'yes' ? 'Yes' : 'No')
    default: {
      const found = (textOf(doc, field.ref) ?? '').toLowerCase().includes((c.text ?? '').toLowerCase())
      return c.op === 'notContains' ? !found : found
    }
  }
}

function isComplete(c: Condition): boolean {
  switch (c.op) {
    case 'anyOf':
    case 'allOf':
    case 'noneOf':
      return !!c.values?.length
    case 'contains':
    case 'notContains':
      return !!c.text?.trim()
    case 'greater':
    case 'less':
    case 'equal':
      return c.value !== undefined
    case 'between':
      return [c.min, c.max, c.from, c.to].some((v) => v !== undefined)
    default:
      return true
  }
}

/** The part of a clause that says something, or null while it is still being filled in. */
export function finishedClause(clause: Clause): Clause | null {
  const done = ('any' in clause ? clause.any : [clause]).filter(isComplete)
  return done.length > 1 ? { any: done } : (done[0] ?? null)
}

export function matches(doc: NormalizedDocument, filter: Filter, catalog: Catalog, now = today()): boolean {
  return filter.every((clause) =>
    'any' in clause
      ? clause.any.some((c) => matchesCondition(doc, c, catalog, now))
      : matchesCondition(doc, clause, catalog, now),
  )
}

export function applyFilter(docs: NormalizedDocument[], filter: Filter, catalog: Catalog): NormalizedDocument[] {
  if (filter.length === 0) return docs
  const now = today()
  return docs.filter((doc) => matches(doc, filter, catalog, now))
}

// ---- search ----------------------------------------------------------------

let haystacks = new WeakMap<NormalizedDocument, string>()
/** Call after the locale changed, since displayed values are part of the text. */
export const clearSearchCache = () => {
  haystacks = new WeakMap()
}

/** Everything about a document as text, both as stored and as displayed. */
function haystack(doc: NormalizedDocument): string {
  let text = haystacks.get(doc)
  if (text === undefined) {
    text = [
      doc.title, doc.correspondent, doc.documentType, doc.storagePath, doc.originalFileName, `#${doc.id}`,
      doc.createdDate, formatDate(doc.createdDate),
      ...doc.tags.map((t) => t.name),
      ...doc.customFields.flatMap((cf) =>
        cf.display == null ? [] : [cf.raw, cf.numericValue, displayValue(cf), cf.display],
      ),
    ]
      .filter((part) => part != null)
      .join('\n')
      .toLowerCase()
    haystacks.set(doc, text)
  }
  return text
}

/** Every word must occur somewhere, in any order. */
export function searchDocuments(docs: NormalizedDocument[], search: string): NormalizedDocument[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return words.length === 0 ? docs : docs.filter((doc) => words.every((w) => haystack(doc).includes(w)))
}

// ---- description -----------------------------------------------------------

function list(values: string[], word: string): string {
  if (values.length > 3) return `${values.slice(0, 2).join(', ')} ${word} ${values.length - 2} more`
  return values.length < 2 ? (values[0] ?? 'nothing chosen') : `${values.slice(0, -1).join(', ')} ${word} ${values.at(-1)}`
}

export function describeCondition(c: Condition, catalog: Catalog): string {
  const field: Field | undefined = catalog.byRef.get(c.field)
  if (!field) return `${c.field}: field no longer exists`
  const names = () => (c.values ?? []).map((v) => optionLabel(field, v))
  const amount = (n: number | undefined) =>
    n == null ? '…' : field.type === 'money' ? formatMoney(n, c.currency ?? null) : formatNumber(n)
  switch (c.op) {
    case 'anyOf':
      return `${field.label}: ${list(names(), 'or')}`
    case 'allOf':
      return `${field.label}: ${list(names(), 'and')}`
    case 'noneOf':
      return `${field.label}: not ${list(names(), 'or')}`
    case 'greater':
      return `${field.label} over ${amount(c.value)}`
    case 'less':
      return `${field.label} under ${amount(c.value)}`
    case 'equal':
      return `${field.label} is ${amount(c.value)}`
    case 'relative':
      return `${field.label}: ${RELATIVE_LABELS[c.period ?? 'thisYear']}`
    case 'contains':
      return `${field.label} contains “${c.text ?? ''}”`
    case 'notContains':
      return `${field.label} without “${c.text ?? ''}”`
    case 'between':
      if (field.type === 'date') {
        if (c.from && c.to) return `${field.label}: ${formatDate(c.from)} to ${formatDate(c.to)}`
        return c.from ? `${field.label} from ${formatDate(c.from)}` : `${field.label} until ${formatDate(c.to)}`
      }
      return `${field.label}: ${amount(c.min)} to ${amount(c.max)}`
    case 'set':
      return field.type === 'gaps' ? 'Has missing metadata' : `${field.label} is set`
    case 'empty':
      return field.type === 'gaps' ? 'Has no missing metadata' : `${field.label} is empty`
    default:
      return `${field.label}: ${c.op}`
  }
}

export function describeClause(clause: Clause, catalog: Catalog): string {
  return 'any' in clause
    ? clause.any.map((c) => describeCondition(c, catalog)).join(' or ')
    : describeCondition(clause, catalog)
}
