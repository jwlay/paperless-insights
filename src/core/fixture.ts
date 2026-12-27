// A small made-up archive with every awkward case in it. Tests only.
import type { NormalizedDocument } from '@/models/document'
import { parseCustomFieldValue, type CustomFieldDef } from '@/parsing/customFields'
import type { Context } from './aggregate'
import { buildCatalog } from './catalog'
import type { Settings } from './schema'
import { excludedFromTotals } from './totals'

export const defs: CustomFieldDef[] = [
  { id: 1, name: 'Amount', dataType: 'monetary', selectOptions: [] },
  { id: 2, name: 'Category', dataType: 'select', selectOptions: [{ id: 'tr', label: 'Travel' }, { id: 'su', label: 'Subscriptions' }, { id: 'ho', label: 'Home' }] },
  { id: 3, name: 'Due', dataType: 'date', selectOptions: [] },
  { id: 4, name: 'Related', dataType: 'documentlink', selectOptions: [] },
]
const tags = ['paid', 'unpaid', 'Y2025', 'Y2026', 'duplicate', 'inbox'].map((name, i) => ({
  id: i + 1, name, color: '#336699', textColor: '#ffffff', isInbox: name === 'inbox',
}))
export const senders = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu']
export const catalog = buildCatalog(
  {
    tags,
    correspondents: senders.map((label, i) => ({ id: String(i + 1), label })),
    documentTypes: [{ id: '1', label: 'Invoice' }, { id: '2', label: 'Letter' }],
    storagePaths: [],
  },
  defs,
)

let nextId = 1
export function doc(
  o: { date?: string | null; sender?: number | null; type?: number | null; tags?: number[]; amount?: string | null; category?: string; due?: string; related?: number[]; id?: number; title?: string } = {},
): NormalizedDocument {
  const id = o.id ?? nextId++
  const raw: Record<number, unknown> = { 1: o.amount, 2: o.category, 3: o.due, 4: o.related }
  const sender = o.sender === undefined ? 1 : o.sender
  const type = o.type === undefined ? 1 : o.type
  return {
    id,
    title: o.title ?? `Document ${id}`,
    createdDate: o.date === undefined ? '2026-03-10' : o.date,
    addedDate: '2026-04-01T10:00:00Z',
    modifiedDate: '2026-04-01T10:00:00Z',
    correspondent: sender ? senders[sender - 1] : null,
    correspondentId: sender,
    documentType: type ? ['Invoice', 'Letter'][type - 1] : null,
    documentTypeId: type,
    storagePath: null,
    storagePathId: null,
    tags: tags.filter((t) => o.tags?.includes(t.id)),
    pageCount: 1,
    originalFileName: null,
    paperlessUrl: '',
    gaps: [],
    customFields: defs.map((def) => parseCustomFieldValue(def, raw[def.id])),
  }
}

export const archive: NormalizedDocument[] = [
  doc({ sender: 1, amount: 'EUR10.10', category: 'tr', tags: [1, 4], date: '2026-01-05' }),
  doc({ sender: 1, amount: 'EUR20.20', category: 'tr', tags: [1, 3, 4], date: '2026-04-05' }),
  doc({ sender: 2, amount: 'EUR1234.00', category: 'ho', tags: [2], date: '2025-12-24' }),
  doc({ sender: 3, amount: 'EUR-50.00', category: 'su', date: '2026-02-01' }),
  doc({ sender: 4, amount: 'EUR0.00', category: 'su', date: '2026-02-01' }),
  doc({ sender: 5, amount: 'CHF99.95', category: 'su', date: '2025-06-01' }),
  doc({ sender: 6, amount: 'USD5.00', date: '2024-06-01' }),
  doc({ sender: 6, amount: 'IDR549000', category: 'tr', date: '2026-06-01' }),
  doc({ sender: 7, amount: 'GBP7.00', date: null }),
  doc({ sender: null, type: null, amount: null, tags: [6] }),
  doc({ sender: 1, amount: 'EUR10.10', category: 'tr', tags: [5], date: '2026-01-06' }),
  ...senders.map((_, i) => doc({ sender: i + 1, amount: `EUR${i + 1}.33`, category: 'ho', date: '2025-03-03' })),
]

export function context(settings: Partial<Settings> = {}, docs = archive): Context {
  const full: Settings = { version: 1, ...settings }
  return { catalog, settings: full, all: docs, excluded: excludedFromTotals(docs, full, catalog) }
}
