import { inkOn } from '@/components/TagPill'
import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import {
  NONE, OTHER, cardDocuments, colorSlots, computeResult, comparedRanges, type Result,
} from './aggregate'
import { toCsv } from './csv'
import { fittingPeriod, periodStart, periodsBetween, shift } from './dates'
import { applyFilter, describeCondition, matchesCondition, searchDocuments, finishedClause } from './filter'
import { archive, catalog, context, doc } from './fixture'
import { fromPortable, toPortable } from './portable'
import { findHints, hintDocs, findRecurring } from './quality'
import { settingsSchema, type Card, type Condition, type Settings } from './schema'
import { BACKUP_KEY, STORAGE_KEY, describeChanges, loadFile, loadOwn, mergeImport, parseSettings } from './settings'
import { addUp, moneyTotals } from './totals'
import { parseHash, toHash } from './url'
import { setLocale } from '@/lib/format'

setLocale('en-US')

const card = (o: Partial<Card>): Card => ({ id: 'x', kind: 'chart', measure: { agg: 'sum', field: 'cf:1' }, ...o })
const run = (o: Partial<Card>, docs = archive, settings: Partial<Settings> = {}) => computeResult(docs, card(o), context(settings, docs), '2026-06-15')
const labels = (r: Result, i = 0) => r.panels[i].marks.map((m) => m.label)
const values = (r: Result, i = 0) => Object.fromEntries(r.panels[i].marks.map((m) => [m.label, m.value]))
const where = (c: Condition) => archive.filter((d) => matchesCondition(d, c, catalog, '2026-06-15'))

describe('accounting: every document is in a mark or in a note', () => {
  const dims = [
    { field: 'correspondent' }, { field: 'documentType' }, { field: 'cf:2' }, { field: 'cf:1', breaks: [0, 50, 200] },
    { field: 'created', period: 'month' as const }, { field: 'created', period: 'quarter' as const }, { field: 'cf:3', period: 'year' as const },
  ]
  const variants: Partial<Card>[] = [
    {}, { limit: 3 }, { limit: 3, hideOther: true }, { hideNone: true }, { currency: 'each' }, { currency: 'USD' },
    { currency: 'base' }, { kind: 'pivot', splitBy: { field: 'created', period: 'year' } }, { splitBy: { field: 'correspondent' } },
    { measure: { agg: 'count' } }, { measure: { agg: 'filled', field: 'cf:2' } },
  ]
  const settings: Partial<Settings> = {
    baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 0.9 }], excluded: [{ field: 'tags', op: 'anyOf', values: ['5'] }],
  }
  for (const groupBy of dims) {
    for (const variant of variants) {
      it(`${groupBy.field} ${groupBy.period ?? ''} ${JSON.stringify(variant)}`, () => {
        const result = run({ groupBy, ...variant }, archive, settings)
        const seen = new Set<number>()
        for (const panel of result.panels) {
          for (const mark of panel.marks) {
            mark.entries.forEach((e) => seen.add(e.doc.id))
            // Clicking a mark shows exactly its value.
            expect(addUp(mark.entries.map((e) => e.value))).toBe(mark.value)
            if (panel.segments.length) expect(addUp([...mark.parts.values()].map((p) => p.value!))).toBe(mark.value)
          }
          // Marks plus hidden groups are the total.
          const hidden = result.notes.filter((n) => /not shown$/.test(n.text)).flatMap((n) => n.entries ?? [])
          if (variant.currency !== 'each') {
            expect(addUp([...panel.marks.map((m) => m.value!), ...hidden.map((e) => e.value)])).toBe(panel.total.value)
          }
        }
        result.notes.forEach((n) => n.entries?.forEach((e) => seen.add(e.doc.id)))
        const unmeasured = variant.measure?.agg === 'filled' ? archive.filter((d) => !d.customFields[1].display) : []
        expect(seen.size + unmeasured.length).toBe(archive.length)
      })
    }
  }
})

describe('currencies', () => {
  it('uses the most common one by default and never mixes', () => {
    const r = run({ groupBy: { field: 'correspondent' } })
    expect(r.panels).toHaveLength(1)
    expect(r.panels[0].currency).toBe('EUR')
    expect(r.notes.find((n) => /other currencies/.test(n.text))?.entries).toHaveLength(4)
  })
  it('makes one panel per currency', () => {
    expect(run({ currency: 'each', groupBy: { field: 'correspondent' } }).panels.map((p) => p.currency)).toEqual(['EUR', 'CHF', 'GBP', 'IDR', 'USD'])
  })
  it('converts with the most specific rate and says what it could not', () => {
    const settings: Partial<Settings> = {
      baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 1 }, { currency: 'USD', period: '2024', rate: 0.8 }, { currency: 'USD', period: '2024-06', rate: 0.5 }],
    }
    const r = run({ currency: 'base', groupBy: { field: 'correspondent' } }, archive, settings)
    expect(values(r).Zeta).toBe(8.83)
    expect(r.converted?.rates).toEqual([{ currency: 'USD', period: '2024-06', rate: 0.5 }])
    expect(r.notes.some((n) => /3 documents without an exchange rate/.test(n.text))).toBe(true)
  })
})

describe('grouping', () => {
  it('keeps refunds and hides zero groups', () => {
    const v = values(run({ groupBy: { field: 'cf:2' } }))
    expect(v.Subscriptions).toBe(-50)
    expect(run({ groupBy: { field: 'correspondent' } }, [doc({ sender: 1, amount: 'EUR0' })]).panels[0].marks).toHaveLength(0)
  })
  it('keeps time in order, with empty periods and no cut', () => {
    const r = run({ groupBy: { field: 'created', period: 'month' }, limit: 2 }, [
      doc({ date: '2025-11-30', amount: 'EUR1' }), doc({ date: '2026-02-01', amount: 'EUR900' }), doc({ date: '2026-03-01', amount: 'EUR5' }),
    ])
    expect(r.panels[0].marks.map((m) => [m.key, m.value])).toEqual([
      ['2025-11-01', 1], ['2025-12-01', 0], ['2026-01-01', 0], ['2026-02-01', 900], ['2026-03-01', 5],
    ])
  })
  it('switches to a coarser period for long ranges, and says so', () => {
    const r = run({ groupBy: { field: 'created', period: 'day' } }, [doc({ date: '2016-01-01', amount: 'EUR1' }), doc({ date: '2026-01-01', amount: 'EUR1' })])
    expect(r.period).toBe('quarter')
    expect(r.notes.some((n) => /Shown by quarter/.test(n.text))).toBe(true)
  })
  it('folds small groups into Other', () => {
    const r = run({ groupBy: { field: 'correspondent' }, limit: 3 })
    expect(labels(r)).toHaveLength(4)
    expect(r.panels[0].marks[3].key).toBe(OTHER)
  })
  it('counts overlapping tags once each, and says so', () => {
    const r = run({ groupBy: { field: 'tags' }, measure: { agg: 'count' } })
    expect(values(r)).toMatchObject({ paid: 2, Y2026: 2, unpaid: 1 })
    expect(r.notes.some((n) => /several groups/.test(n.text))).toBe(true)
  })
  it('groups by a chosen set of tags', () => {
    const r = run({ groupBy: { field: 'set:Tax year' }, measure: { agg: 'count' }, hideNone: true }, archive, { tagSets: [{ name: 'Tax year', tags: ['3', '4'] }] })
    expect(labels(r).sort()).toEqual(['Y2025', 'Y2026'])
  })
  it('reports deleted fields instead of drawing them', () => {
    expect(run({ groupBy: { field: 'cf:99' } }).missing).toEqual(['cf:99'])
    expect(run({ groupBy: { field: 'correspondent' }, measure: { agg: 'sum', field: 'cf:98' } }).missing).toEqual(['cf:98'])
  })
  it('measures more than sums', () => {
    const docs = [1, 2, 6].map((n) => doc({ amount: `EUR${n}` }))
    const get = (agg: 'average' | 'median' | 'min' | 'max') => run({ groupBy: { field: 'correspondent' }, measure: { agg, field: 'cf:1' } }, docs).panels[0].marks[0].value
    expect([get('average'), get('median'), get('min'), get('max')]).toEqual([3, 2, 1, 6])
  })
  it('adds up over time', () => {
    const docs = [doc({ date: '2026-01-01', amount: 'EUR1' }), doc({ date: '2026-03-01', amount: 'EUR2' })]
    expect(run({ groupBy: { field: 'created', period: 'month' }, running: true }, docs).panels[0].marks.map((m) => m.value)).toEqual([1, 1, 3])
  })
  it('compares this year with last year', () => {
    const r = run({ kind: 'compare' })
    expect(r.panels[0].segments.map((s) => s.label)).toEqual(['2025', '2026'])
    expect(r.panels[0].marks).toHaveLength(12)
  })
  it('keeps the color of a category under any filter', () => {
    const ctx = context()
    const all = run({ groupBy: { field: 'correspondent' } }).panels[0].marks
    const some = all.filter((m) => m.label !== 'Beta')
    const a = colorSlots({ field: 'correspondent' }, all, ctx)
    const b = colorSlots({ field: 'correspondent' }, some, ctx)
    const owners = ['1', '2', '3', '4', '5', '6', '7'].filter((k) => some.some((m) => m.key === k))
    for (const key of owners) expect(b.get(key)).toBe(a.get(key))
  })
  it('adds money without drift', () => {
    expect(addUp([10.1, 20.2])).toBe(30.3)
    expect(addUp(Array(1000).fill(0.1))).toBe(100)
  })
})

describe('totals', () => {
  it('leaves out excluded documents', () => {
    const ctx = context({ excluded: [{ field: 'tags', op: 'anyOf', values: ['5'] }] })
    expect(ctx.excluded.size).toBe(1)
    const eur = (excluded: Set<number>) => moneyTotals(archive, catalog, excluded).find((t) => t.currency === 'EUR')!.total
    expect(addUp([eur(new Set()), -eur(ctx.excluded)])).toBe(10.1)
  })
  it('counts linked documents once', () => {
    const docs = [doc({ id: 501, amount: 'EUR5', date: '2026-01-01', related: [502] }), doc({ id: 502, amount: 'EUR9', date: '2026-02-01', related: [503] }), doc({ id: 503, date: '2025-01-01' })]
    const kept = (keep: 'oldest' | 'newest' | 'largest') => docs.filter((d) => !context({ linkedOnce: { field: 'cf:4', keep } }, docs).excluded.has(d.id)).map((d) => d.id)
    // 503 has no amount, so it can't stand in for the others.
    expect([kept('oldest'), kept('newest'), kept('largest')]).toEqual([[501], [502], [502]])
  })
})

describe('filters', () => {
  it('match tags exactly', () => {
    expect(where({ field: 'tags', op: 'anyOf', values: ['1'] })).toHaveLength(2)
    expect(where({ field: 'tags', op: 'allOf', values: ['1', '3'] })).toHaveLength(1)
    expect(where({ field: 'tags', op: 'noneOf', values: ['1'] })).toHaveLength(archive.length - 2)
  })
  it('cover amounts, dates, emptiness and relative periods', () => {
    expect(where({ field: 'cf:1', op: 'greater', value: 90, currency: 'EUR' })).toHaveLength(1)
    expect(where({ field: 'cf:1', op: 'between', min: -100, max: 0 })).toHaveLength(2)
    expect(where({ field: 'cf:1', op: 'empty' })).toHaveLength(1)
    expect(where({ field: 'created', op: 'empty' })).toHaveLength(1)
    expect(where({ field: 'created', op: 'relative', period: 'lastYear' })).toHaveLength(14)
    expect(where({ field: 'created', op: 'between', from: '2026-06-01' })).toHaveLength(1)
  })
  it('match nothing on a deleted field', () => {
    expect(where({ field: 'cf:99', op: 'set' })).toHaveLength(0)
    expect(describeCondition({ field: 'cf:99', op: 'set' }, catalog)).toMatch(/no longer exists/)
  })
  it('combine with and, and with or inside a group', () => {
    const f = applyFilter(archive, [{ any: [{ field: 'correspondent', op: 'anyOf', values: ['1'] }, { field: 'correspondent', op: 'anyOf', values: ['2'] }] }, { field: 'cf:2', op: 'anyOf', values: ['ho'] }], catalog)
    expect(f).toHaveLength(3)
  })
  it('search finds stored and displayed forms', () => {
    const n = (q: string) => searchDocuments(archive, q).length
    expect([n('1234'), n('1,234.00'), n('2025-12'), n('Dec 2025'), n('chf'), n('unpaid'), n('nothing')]).toEqual([1, 1, 1, 1, 1, 1, 0])
  })
  it('cards combine with the page, or ignore it', () => {
    const ctx = context({ views: [{ id: 'v', name: 'V', filter: [{ field: 'cf:2', op: 'anyOf', values: ['tr'] }] }] })
    const page = archive.slice(0, 2)
    expect(cardDocuments(card({}), page, [], ctx)).toHaveLength(2)
    expect(cardDocuments(card({ ignorePage: true }), page, [], ctx)).toHaveLength(archive.length)
    expect(cardDocuments(card({ ignorePage: true, view: 'v' }), page, [], ctx)).toHaveLength(4)
  })
})

describe('dates', () => {
  it('finds periods and shifts months safely', () => {
    expect(periodStart('2026-05-17', 'quarter')).toBe('2026-04-01')
    expect(periodStart('2026-05-17', 'week')).toBe('2026-05-11')
    expect(periodStart('2026-05-17', 'week', 0)).toBe('2026-05-17')
    expect(shift('2026-03-31', { months: -1 })).toBe('2026-02-28')
    expect(periodsBetween('2025-11-01', '2026-02-01', 'month')).toHaveLength(4)
    expect(fittingPeriod(['2025-01-01', '2025-12-31'], 'month', 60)).toBe('month')
    expect(comparedRanges('month', '2026-03-31').previous).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('settings', () => {
  const store = (data: Record<string, string>) => ({
    getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k], data,
  })
  const full: Settings = {
    version: 1,
    excluded: [{ field: 'tags', op: 'anyOf', values: ['5'] }],
    linkedOnce: { field: 'cf:4', keep: 'oldest' },
    tagSets: [{ name: 'Tax year', tags: ['3', '4'] }],
    requiredMetadata: [{ when: [{ field: 'documentType', op: 'anyOf', values: ['1'] }], fields: ['cf:1', 'correspondent'] }],
    columns: { visible: { 'cf:1': true }, order: ['cf:1', 'title'], widths: { title: 300 } },
    views: [{ id: 'v', name: 'Travel', filter: [{ any: [{ field: 'cf:2', op: 'anyOf', values: ['tr'] }] }], sort: [{ colId: 'cf:1', sort: 'asc' }] }],
    dashboards: [{ id: 'd', name: 'Taxes', filter: [{ field: 'tags', op: 'anyOf', values: ['4'] }], cards: [
      { id: 'c', kind: 'pivot', title: 'P', groupBy: { field: 'cf:2' }, splitBy: { field: 'set:Tax year' }, measure: { agg: 'sum', field: 'cf:1' }, currency: 'each' },
    ] }],
  }
  it('go to names and back without loss', () => {
    const portable = toPortable(full, catalog)
    const text = JSON.stringify(portable)
    expect(text).toContain('"Category"')
    expect(text).toContain('"duplicate"')
    expect(text).not.toContain('cf:')
    const { settings, problems } = parseSettings(JSON.parse(text))
    expect(problems).toEqual([])
    expect(fromPortable(settings, catalog)).toEqual({ settings: full, notFound: [] })
  })
  it('list names that do not exist here', () => {
    const { problems } = loadFile({ version: 1, excluded: [{ field: 'tags', op: 'anyOf', values: ['nope'] }], hiddenTags: ['PAID'] }, catalog)
    expect(problems).toEqual(['Tags “nope” was not found in Paperless'])
  })
  it('drop only what is broken, and keep a backup', () => {
    const s = store({ [STORAGE_KEY]: JSON.stringify({ version: 1, views: { not: 'a list' }, dashboards: [{ name: 'A', cards: [{ kind: 'text', title: 'ok' }, { kind: 'nonsense' }] }] }) })
    const { settings, problems } = loadOwn(s, catalog)
    expect(problems).toHaveLength(2)
    expect(settings.dashboards![0].cards).toHaveLength(1)
    expect(s.data[BACKUP_KEY]).toContain('nonsense')
    expect(loadOwn(s, catalog).problems).toEqual([])
  })
  it('take over the settings of the previous version', () => {
    const s = store({
      'paperless-insights:dashboard-charts:v2': JSON.stringify([
        { id: 'a', title: 'A', kind: 'grouped', dimension: { kind: 'builtin', key: 'month' }, metric: { kind: 'sum', fieldId: 1, currency: null }, visual: 'bar', limit: 12 },
        { id: 'b', title: 'B', kind: 'added-over-time' },
        { id: 'c', title: 'C', kind: 'stacked-bar', primary: { kind: 'customField', fieldId: 2 }, stack: { kind: 'builtin', key: 'tag' }, metric: { kind: 'count' } },
      ]),
      'paperless-insights:saved-views': JSON.stringify([
        { id: 'v', name: 'V', quickFilterText: 'x', sortModel: [{ colId: 'createdDate', sort: 'desc' }], range: { from: '2026-01', to: '2026-02' },
          filterModel: { tags: { filterType: 'text', type: 'contains', filter: 'paid' }, 'customField:1': { filterType: 'number', type: 'greaterThan', filter: 5 } } },
      ]),
      'paperless-insights:columns': '{"customField:1":false}',
    })
    const { settings, problems } = loadOwn(s, catalog)
    expect(problems).toEqual([])
    expect(settings.dashboards![0].cards.map((c) => [c.kind, c.groupBy, c.limit])).toEqual([
      ['chart', { field: 'created', period: 'month' }, 12], ['chart', { field: 'added', period: 'month' }, undefined], ['chart', { field: 'cf:2' }, undefined],
    ])
    expect(settings.dashboards![0].cards[0].currency).toBeUndefined()
    expect(settings.views![0].filter).toEqual([
      { field: 'tags', op: 'anyOf', values: ['1', '2'] }, { field: 'cf:1', op: 'greater', value: 5 }, { field: 'created', op: 'between', from: '2026-01-01', to: '2026-02-28' },
    ])
    expect(settings.columns).toEqual({ visible: { 'cf:1': false } })
    expect(Object.keys(s.data)).toEqual([STORAGE_KEY])
  })
  it('survive a legacy chart list that is not a list', () => {
    const { settings, problems } = loadOwn(store({ 'paperless-insights:dashboard-charts:v2': '{"a":1}' }), catalog)
    expect(problems.length).toBeGreaterThan(0)
    expect(settings.dashboards).toBeUndefined()
  })
  it('merge imports by name and describe the result', () => {
    const merged = mergeImport(full, { version: 1, views: [{ id: 'v', name: 'Other', filter: [] }], baseCurrency: 'EUR' })
    expect(merged.views!.map((v) => v.id)).toEqual(['v', 'v-2'])
    expect(describeChanges(full, merged)).toEqual(['Add 1 view: Other', 'Change base currency'])
  })
  it('match the published schema', async () => {
    await expect(JSON.stringify(z.toJSONSchema(settingsSchema, { io: 'input' }), null, 2) + '\n').toMatchFileSnapshot('../../docs/insights.schema.json')
  })
})

describe('everything else', () => {
  it('keeps the page state in the address', () => {
    const state = { tab: 'dashboard', dashboard: 'a/b ü', filter: [{ field: 'tags', op: 'anyOf', values: ['1'] }], search: 'a&b #1', view: 'v', includeExcluded: true } as const
    expect(parseHash(toHash({ ...state, filter: [{ field: 'tags', op: 'anyOf', values: ['1'] }] }))).toEqual(state)
    expect(parseHash('#/x?f=%7Bbroken').filter).toEqual([])
    expect(parseHash('')).toMatchObject({ tab: 'documents', filter: [], search: '' })
  })
  it('writes CSV that spreadsheets read as numbers', () => {
    expect(toCsv([['a;b', 1234.5, '=1+1', null]], ';')).toBe('\ufeff"a;b";1234,5;\'=1+1;')
    expect(toCsv([['a"b', 1234.5]])).toBe('\ufeff"a""b",1234.5')
  })
  it('finds duplicates, odd amounts and recurring costs', () => {
    const monthly = [1, 2, 3, 4, 5].map((m) => doc({ sender: 9, amount: m === 5 ? 'EUR12' : 'EUR10', date: `2026-0${m}-10` }))
    const docs = [...monthly, doc({ sender: 8, amount: 'EUR3', date: '2026-01-01' }), doc({ sender: 8, amount: 'EUR3', date: '2026-01-04' }), doc({ sender: 9, amount: 'EUR500', date: '2027-01-01' })]
    expect(findHints(docs, catalog, new Set(), '2026-06-01').map((h) => hintDocs(h.items).length)).toEqual([2, 1, 1])
    const [r] = findRecurring(monthly, 'cf:1', new Set(), '2026-06-01')
    expect(r).toMatchObject({ interval: 'monthly', amount: 12, yearly: 144, next: '2026-06-10', change: 2, stopped: false })
    expect(findRecurring(monthly, 'cf:1', new Set(), '2026-12-01')[0].stopped).toBe(true)
  })
  it('uses NONE for documents without a value', () => {
    expect(run({ groupBy: { field: 'cf:2' }, measure: { agg: 'count' } }).panels[0].marks.at(-1)?.key).toBe(NONE)
  })
})

describe('unfinished conditions', () => {
  it('are left out until they say something', () => {
    expect(finishedClause({ field: 'tags', op: 'anyOf', values: [] })).toBeNull()
    expect(finishedClause({ field: 'title', op: 'contains', text: ' ' })).toBeNull()
    expect(finishedClause({ field: 'cf:1', op: 'greater', value: 0 })).not.toBeNull()
    const tag = { field: 'tags', op: 'anyOf' as const, values: ['1'] }
    expect(finishedClause({ any: [tag, { field: 'created', op: 'between' }] })).toEqual(tag)
  })
})

describe('ink on tag colours', () => {
  it('always reaches a contrast of 4.5', () => {
    expect(inkOn('#ffff99')).toBe('#000000')
    expect(inkOn('#6a3d9a')).toBe('#ffffff')
    expect(inkOn('not a colour')).toBe('#000000')
  })
})
