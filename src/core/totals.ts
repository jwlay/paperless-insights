import type { NormalizedDocument } from '@/models/document'
import { isEmpty, numberOf, type Catalog } from './catalog'
import { matches } from './filter'
import type { Settings } from './schema'

/** One document's contribution to a number. */
export interface Entry {
  doc: NormalizedDocument
  value: number
}

// Whole ten-thousandths, so that adding many amounts never drifts and three
// decimal currencies still fit.
const UNITS = 10_000
export function addUp(values: Iterable<number>): number {
  let units = 0
  for (const value of values) units += Math.round(value * UNITS)
  return units / UNITS
}

export const entryTotal = (entries: Entry[]) => addUp(entries.map((e) => e.value))

/**
 * Documents left out of every total: those the settings exclude, and all but
 * one of each group connected by the chosen document link field.
 */
export function excludedFromTotals(docs: NormalizedDocument[], settings: Settings, catalog: Catalog): Set<number> {
  const excluded = new Set<number>()
  if (settings.excluded?.length) {
    for (const doc of docs) if (matches(doc, settings.excluded, catalog)) excluded.add(doc.id)
  }
  const once = settings.linkedOnce
  if (once && catalog.byRef.get(once.field)?.type === 'link') {
    const parent = new Map(docs.map((d) => [d.id, d.id]))
    const find = (id: number): number => {
      let root = id
      while (parent.get(root) !== root) root = parent.get(root)!
      parent.set(id, root)
      return root
    }
    for (const doc of docs) {
      for (const target of doc.customFields.find((c) => `cf:${c.fieldId}` === once.field)?.links ?? []) {
        if (parent.has(target)) parent.set(find(doc.id), find(target))
      }
    }
    const groups = new Map<number, NormalizedDocument[]>()
    for (const doc of docs) {
      if (excluded.has(doc.id)) continue
      const root = find(doc.id)
      groups.set(root, [...(groups.get(root) ?? []), doc])
    }
    const moneyRefs = catalog.fields.filter((f) => f.type === 'money').map((f) => f.ref)
    const amount = (doc: NormalizedDocument) =>
      Math.max(-Infinity, ...moneyRefs.map((ref) => numberOf(doc, ref)?.value ?? -Infinity))
    for (const group of groups.values()) {
      if (group.length < 2) continue
      // One without an amount can't stand in for the others.
      const withAmount = group.filter((d) => amount(d) > -Infinity)
      const kept = (withAmount.length ? withAmount : group).reduce((best, doc) => {
        if (once.keep === 'largest') return amount(doc) > amount(best) ? doc : best
        const older = (doc.createdDate ?? '9999') < (best.createdDate ?? '9999')
        return older === (once.keep === 'oldest') ? doc : best
      })
      for (const doc of group) if (doc !== kept) excluded.add(doc.id)
    }
  }
  return excluded
}

export interface Rate {
  currency: string
  period?: string
  rate: number
}

/** The most specific rate for a day: its month, then its year, then the general one. */
export function rateFor(settings: Settings, currency: string, day: string | null): Rate | null {
  if (currency === settings.baseCurrency) return { currency, rate: 1 }
  const candidates = (settings.rates ?? []).filter(
    (r) => r.currency === currency && (!r.period || day?.startsWith(r.period)),
  )
  return candidates.sort((a, b) => (b.period?.length ?? 0) - (a.period?.length ?? 0))[0] ?? null
}

export interface MoneyTotal {
  field: string
  label: string
  currency: string | null
  entries: Entry[]
  total: number
}

/** Totals per money field and currency, most used first. */
export function moneyTotals(docs: NormalizedDocument[], catalog: Catalog, excluded: Set<number>): MoneyTotal[] {
  const totals = new Map<string, MoneyTotal>()
  for (const field of catalog.fields) {
    if (field.type !== 'money') continue
    for (const doc of docs) {
      const amount = excluded.has(doc.id) ? null : numberOf(doc, field.ref)
      if (!amount) continue
      const key = `${field.ref} ${amount.currency}`
      let total = totals.get(key)
      if (!total) {
        total = { field: field.ref, label: field.label, currency: amount.currency, entries: [], total: 0 }
        totals.set(key, total)
      }
      total.entries.push({ doc, value: amount.value })
    }
  }
  return [...totals.values()]
    .map((t) => ({ ...t, total: entryTotal(t.entries) }))
    .sort((a, b) => b.entries.length - a.entries.length)
}

/** Fields a document should have but doesn't, from the rules in the settings. */
export function ruleGaps(doc: NormalizedDocument, settings: Settings, catalog: Catalog): string[] {
  const gaps = new Set<string>()
  for (const rule of settings.requiredMetadata ?? []) {
    if (!matches(doc, rule.when, catalog)) continue
    for (const ref of rule.fields) {
      const field = catalog.byRef.get(ref)
      if (!field) continue
      if (isEmpty(doc, field)) gaps.add(ref)
    }
  }
  return [...gaps]
}
