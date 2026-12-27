import { describe, expect, it } from 'vitest'
import { layoutCards } from '@/dashboard/layout'
import { setLocale, formatChange } from '@/lib/format'
import { wrapPages } from '@/lib/pdf'
import { axisCap, cardDocuments, computeResult, viewDocuments } from './aggregate'
import { findAttention, findDeadlines, toCalendar } from './attention'
import { computeBudget } from './budget'
import { decodeIds, drillEntries, encodeIds } from './drill'
import { computeStretches } from './edge'
import { searchDocuments } from './filter'
import { archive, catalog, context, doc } from './fixture'
import { rebase } from './merge'
import { findRecurring, missingPeriods, missingText } from './quality'
import { ecbUrl, fromEcb, mergeRates, monthsWithoutRate, parseRates } from './rates'
import { buildReport, folderOf, missingSenders, openItems, reportCsv } from './report'
import type { Card, Settings, View } from './schema'
import { mergeImport } from './settings'
import { parseHash, toHash } from './url'
import { crc32, safeName, uniqueNames, zip } from './zip'

setLocale('en-US')
const NOW = '2026-06-15'
const NONE = new Set<number>()

describe('a view shows the same documents on the page and in a card', () => {
  const views: View[] = [
    { id: 'search', name: 'Only a search', filter: [], search: 'beta' },
    { id: 'both', name: 'Filter and search', filter: [{ field: 'cf:2', op: 'anyOf', values: ['ho'] }], search: 'alpha' },
    { id: 'text', name: 'In the text', filter: [], search: 'chimney', inText: true },
  ]
  const ctx = { ...context({ views }), textHits: new Map([['chimney', new Set([archive[3].id])]]) }
  for (const view of views) {
    it(view.name, () => {
      const page = viewDocuments(archive, view, ctx)
      expect(page.length).toBeGreaterThan(0)
      expect(page.length).toBeLessThan(archive.length)
      for (const ref of [view.id, view.name]) expect(cardDocuments({ id: 'c', kind: 'list', view: ref }, archive, [], ctx)).toEqual(page)
    })
  }
})

describe('search', () => {
  const docs = [doc({ sender: 1, amount: 'EUR1234.00', title: 'Roof' }), doc({ sender: 5, title: 'Letter' })]
  const titles = (search: string) => searchDocuments(docs, search).map((d) => d.title)
  it('finds amounts as people write them', () => {
    for (const text of ['1234', '1.234,00', '1,234.00', '1234,00', '1 234.00'.replace(' ', '')]) expect(titles(text), text).toEqual(['Roof'])
  })
  it('forgives a typo in a correspondent, but not where something matches exactly', () => {
    expect(titles('epsilom')).toEqual(['Letter'])
    expect(titles('zzzzzz')).toEqual([])
  })
})

describe('changes in two tabs', () => {
  const card = (id: string, title = id) => ({ id, kind: 'text' as const, title })
  const base = { version: 1, dashboards: [{ id: 'd', name: 'D', cards: [card('a'), card('b')] }] }
  const cards = (s: typeof base) => s.dashboards[0].cards.map((c) => c.title)
  const withCards = (list: ReturnType<typeof card>[]) => ({ ...base, dashboards: [{ ...base.dashboards[0], cards: list }] })
  it('both survive', () => {
    const other = withCards([card('a'), card('b'), card('c')])
    expect(cards(rebase(base, other, withCards([card('a', 'changed'), card('b')])))).toEqual(['changed', 'b', 'c'])
    expect(cards(rebase(base, other, withCards([card('b')])))).toEqual(['b', 'c'])
    expect(cards(rebase(base, other, withCards([card('b'), card('a')])))).toEqual(['b', 'a', 'c'])
  })
  it('undo takes back one step only', () => {
    const step = withCards([card('b')])
    const since = withCards([card('b'), card('c')])
    expect(cards(rebase(step, since, base)).sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('importing', () => {
  it('keeps the ID of a view that is replaced, so cards still find it', () => {
    const current: Settings = { version: 1, views: [{ id: 'old', name: 'Home', filter: [] }], dashboards: [{ id: 'd', name: 'D', cards: [{ id: 'c', kind: 'list', view: 'old' }] }] }
    const incoming: Settings = { version: 1, views: [{ id: 'new', name: 'Home', filter: [], search: 'x' }], dashboards: [{ id: 'e', name: 'E', cards: [{ id: 'f', kind: 'list', view: 'new' }] }] }
    const merged = mergeImport(current, incoming)
    expect(merged.views).toEqual([{ id: 'old', name: 'Home', filter: [], search: 'x' }])
    expect(merged.dashboards!.map((d) => d.cards[0].view)).toEqual(['old', 'old'])
  })
})

describe('recurring payments', () => {
  const paid = (dates: string[], amount = 'EUR10', sender = 9) => dates.map((date) => doc({ sender, amount, date }))
  const find = (docs: ReturnType<typeof doc>[], decisions?: Settings['recurring'], now = NOW) => findRecurring(docs, 'cf:1', NONE, now, decisions)
  it('names the months without a receipt', () => {
    const [r] = find(paid(['2025-08-10', '2025-09-10', '2025-10-10', '2025-12-10', '2026-01-10', '2026-02-10', '2026-04-10', '2026-05-10']))
    expect([missingText(r), missingPeriods(r)]).toEqual(['2 months without a receipt', 'Nov 2025, Mar 2026'])
  })
  it('says after two yearly payments that it is less certain', () => {
    expect(find(paid(['2024-09-01', '2025-09-03']))).toMatchObject([{ interval: 'yearly', uncertain: true, missing: [] }])
  })
  it('tells two subscriptions of one sender apart by amount', () => {
    const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']
    const docs = [...paid(months.map((m) => `${m}-03`), 'EUR10'), ...paid(months.map((m) => `${m}-20`), 'EUR45')]
    expect(find(docs).map((r) => [r.amount, r.interval])).toEqual([[45, 'monthly'], [10, 'monthly']])
  })
  it('does what a person decided', () => {
    const docs = paid(['2025-10-10', '2025-11-10', '2025-12-10'])
    expect(find(docs)[0].stopped).toBe(true)
    const said = (status: 'confirmed' | 'ignored' | 'ended') => find(docs, [{ correspondent: '9', currency: 'EUR', amount: 10, status }])
    expect(said('confirmed')[0]).toMatchObject({ stopped: false })
    expect(missingText(said('confirmed')[0])).toBe('5 months without a receipt')
    expect(said('ignored')).toEqual([])
    expect(said('ended')[0].stopped).toBe(true)
  })
})

describe('what needs attention', () => {
  const docs = [
    doc({ id: 901, amount: 'EUR5', due: '2026-06-01', sender: 1 }), doc({ id: 902, amount: 'EUR6', due: '2026-06-20', sender: 2 }),
    doc({ id: 903, amount: 'EUR7', due: '2026-06-01', tags: [1], sender: 3 }), doc({ id: 904, due: '2026-12-01', tags: [6], sender: 4 }),
  ]
  const settings: Settings = { version: 1, due: { field: 'cf:3', unless: [{ field: 'tags', op: 'anyOf', values: ['1'] }] } }
  const found = (more: Partial<Settings> = {}) => findAttention(docs, { ...settings, ...more }, catalog, NONE, NOW).map((g) => [g.kind, g.items.map((i) => i.docs[0].id)])
  it('puts the most urgent first and leaves out what is settled', () => {
    expect(found()).toEqual([['overdue', [901]], ['soon', [902]], ['inbox', [904]]])
  })
  it('forgets what was marked as fine', () => {
    const key = findAttention(docs, settings, catalog, NONE, NOW)[0].items[0].key
    expect(found({ dismissed: [key] })[0]).toEqual(['soon', [902]])
  })
  it('does not call settled copies possible duplicates', () => {
    const twins = [doc({ sender: 1, amount: 'EUR77', date: '2026-01-01' }), doc({ sender: 1, amount: 'EUR77', date: '2026-01-02' })]
    expect(findAttention(twins, { version: 1 }, catalog, NONE, NOW).map((g) => g.kind)).toContain('twins')
    expect(findAttention(twins, { version: 1 }, catalog, new Set([twins[1].id]), NOW)).toEqual([])
  })
})

describe('deadlines', () => {
  it('count back the notice period and leave out what is over', () => {
    const contracts = [doc({ due: '2026-09-30', amount: 'EUR3', title: 'Soon' }), doc({ due: '2026-08-01', amount: 'EUR3', title: 'Missed' }), doc({ due: '2026-01-01', title: 'Over' }), doc({ due: '2027-01-31', title: 'Later' })]
    const list = findDeadlines(contracts, { dateField: 'cf:3', noticeField: 'cf:1', noticeUnit: 'months' }, NOW)
    expect(list.map((d) => [d.doc.title, d.day, d.state])).toEqual([['Missed', '2026-05-01', 'past'], ['Soon', '2026-06-30', 'soon'], ['Later', '2027-01-31', 'later']])
  })
  it('make a calendar file', () => {
    const ics = toCalendar([{ id: '1', day: '2026-12-31', title: 'Müller, Söhne; Ende — ' + 'ä'.repeat(60) }], new Date('2026-06-15T10:00:00Z'))
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n')
    expect(ics).toContain('SUMMARY:Müller\\, Söhne\\; Ende')
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
  })
})

describe('budgets', () => {
  it('compare the running year with the time that has passed', () => {
    const card: Card = { id: 'b', kind: 'budget', measure: { agg: 'sum', field: 'cf:1' }, groupBy: { field: 'cf:2' }, compare: 'year', budgets: [{ value: 'tr', amount: 100 }, { value: 'su', amount: 50 }] }
    const { lines, passed, currency } = computeBudget(archive, card, context(), '2026-07-02')
    expect(lines.map((l) => [l.label, l.spent, l.limit])).toEqual([['Travel', 40.4, 100], ['Subscriptions', -50, 50]])
    expect(currency).toBe('EUR')
    expect(passed).toBeCloseTo(183 / 365)
  })
})

describe('income and expenses', () => {
  const settings: Partial<Settings> = { income: [{ field: 'documentType', op: 'anyOf', values: ['2'] }] }
  const docs = [doc({ type: 2, amount: 'EUR100' }), doc({ type: 1, amount: 'EUR30' })]
  const total = (flow: Card['flow'], s = settings) => {
    const card: Card = { id: 'n', kind: 'number', measure: { agg: 'sum', field: 'cf:1' }, flow }
    const ctx = context(s, docs)
    return computeResult(cardDocuments(card, docs, [], ctx), card, ctx, NOW)
  }
  it('are told apart by the rule', () => {
    expect((['income', 'expenses', 'net'] as const).map((f) => total(f).panels[0].total.value)).toEqual([100, 30, 70])
  })
  it('say so when there is no rule', () => expect(total('net', {}).missing).toEqual(['flow']))
})

describe('what a number leaves out', () => {
  const excluded: Settings['excluded'] = [{ field: 'tags', op: 'anyOf', values: ['5'] }]
  const count = (more: Partial<Card>) => computeResult(archive, { id: 'n', kind: 'number', measure: { agg: 'count' }, ...more }, context({ excluded }), NOW)
  it('is said when counting, or left out on request', () => {
    expect(count({}).panels[0].total.value).toBe(archive.length)
    expect(count({}).notes.map((n) => n.kind)).toEqual(['counted'])
    expect(count({ skipExcluded: true }).panels[0].total.value).toBe(archive.length - 1)
  })
  it('names months that use a general rate', () => {
    const rates = [{ currency: 'USD', rate: 0.9 }, { currency: 'USD', period: '2024-05', rate: 0.8 }]
    const r = computeResult(archive, { id: 'n', kind: 'number', measure: { agg: 'sum', field: 'cf:1' }, currency: 'base' }, context({ baseCurrency: 'EUR', rates }), NOW)
    expect(r.converted!.fallback).toEqual([{ currency: 'USD', months: ['2024-06'] }])
  })
  it('missing metadata counts the affected documents', () => {
    const docs = [{ ...doc(), gaps: ['tags', 'correspondent'] }, { ...doc(), gaps: ['tags'] }, doc()]
    const r = computeResult(docs, { id: 'n', kind: 'chart', groupBy: { field: 'missing' }, hideNone: true }, context({}, docs), NOW)
    expect(r.panels[0].total.value).toBe(2)
    expect(r.notes.find((n) => n.kind === 'complete')?.text).toBe('1 is complete')
  })
})

it('a tag set keeps its order unless told otherwise', () => {
  const settings = { tagSets: [{ name: 'S', tags: ['4', '2', '1'] }] }
  const names = (sort?: Card['sort']) => computeResult(archive, { id: 's', kind: 'chart', groupBy: { field: 'set:S' }, measure: { agg: 'sum', field: 'cf:1' }, hideNone: true, sort }, context(settings), NOW).panels[0].marks.map((m) => m.label)
  expect(names()).toEqual(['Y2026', 'unpaid', 'paid'])
  expect(names('value')[0]).toBe('unpaid')
})

describe('exchange rates', () => {
  it('are read from lists and tables', () => {
    expect(parseRates('currency;month;rate\nUSD;2025-01;0,96\nchf;03/2025;1.05\nnonsense')).toEqual({ rates: [{ currency: 'USD', period: '2025-01', rate: 0.96 }, { currency: 'CHF', period: '2025-03', rate: 1.05 }], skipped: ['nonsense'] })
    expect(parseRates('Month\tUSD\tCHF\n2025-01\t0.96\t1.05').rates).toHaveLength(2)
  })
  it('come from the bank for any base', () => {
    const csv = 'KEY,CURRENCY,TIME_PERIOD,OBS_VALUE\na,USD,2025-01,1.25\nb,CHF,2025-01,0.95'
    expect(fromEcb(csv, 'EUR')).toContainEqual({ currency: 'USD', period: '2025-01', rate: 0.8 })
    expect(fromEcb(csv, 'USD')).toContainEqual({ currency: 'EUR', period: '2025-01', rate: 1.25 })
    expect(() => fromEcb('<html>', 'EUR')).toThrow()
    expect(ecbUrl('EUR', ['USD', 'EUR'], '2025-01')).toContain('/M.USD.EUR.SP00.A?')
    expect(ecbUrl('EUR', ['EUR'], '2025-01')).toBeNull()
  })
  it('never replace what is there unasked', () => {
    const now = [{ currency: 'USD', rate: 1 }]
    expect(mergeRates(now, [{ currency: 'USD', rate: 2 }], false)).toEqual(now)
    expect(mergeRates(now, [{ currency: 'USD', rate: 2 }], true)[0].rate).toBe(2)
    expect([...monthsWithoutRate({ version: 1, baseCurrency: 'EUR' }, [{ currency: 'USD', month: '2025-01' }, { currency: 'USD', month: '2026-06' }], NOW)]).toEqual([['USD', ['2025-01']]])
  })
})

describe('the address', () => {
  it('holds the open list and document', () => {
    // As a set with repetitions; the list sorts itself.
    const ids = [3, 3, 5, 1200]
    expect(decodeIds(encodeIds([5, 3, 1200, 3]))).toEqual(ids)
    const state = { ...parseHash(''), doc: 7, inText: true as const, search: 'x', list: { title: 'A & B', ids: encodeIds(ids), unit: { field: 'cf:1', currency: 'EUR' } } }
    expect(parseHash(toHash(state))).toEqual(state)
    expect(parseHash('#/dashboard?l=%7Bbroken').list).toBeUndefined()
  })
  it('gives back the same amounts', () => {
    const { settings } = context()
    const entries = drillEntries({ title: 't', ids: encodeIds([archive[0].id, archive[2].id]), unit: { field: 'cf:1', currency: 'EUR' } }, archive, settings, catalog)
    expect(entries.map((e) => e.value)).toEqual([10.1, 1234])
  })
})

describe('the report', () => {
  const settings: Partial<Settings> = { baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 0.9 }], excluded: [{ field: 'tags', op: 'anyOf', values: ['5'] }] }
  const ctx = context(settings)
  const options = { money: 'cf:1', group: { field: 'cf:2' }, second: { field: 'correspondent' }, convert: true, onlyWithAmount: true }
  it('shows original, rate and converted amount, and adds up', () => {
    const { rows, result, skipped } = buildReport(archive, options, ctx)
    expect(skipped).toBe(1)
    expect(rows.find((r) => r.currency === 'USD')).toMatchObject({ amount: 5, rate: 0.9, converted: 4.5, counted: true })
    expect(rows.find((r) => r.currency === 'CHF')).toMatchObject({ rate: null, converted: null, counted: false })
    const sum = rows.filter((r) => r.counted).reduce((n, r) => n + r.converted!, 0)
    expect(result.panels[0].total.value).toBeCloseTo(sum, 2)
    const csv = reportCsv({ rows, result, skipped }, options, ctx)
    expect(csv[0]).toHaveLength(csv[1].length)
    expect(csv).toHaveLength(rows.length + 1)
  })
  it('lists what is open, who is missing and where each file goes', () => {
    expect(openItems(archive, options, ctx).map((i) => [i.text, i.docs.length])).toEqual([['No Category', 3], ['Without Amount', 1], ['Still in the inbox', 1]])
    const thisYear = archive.filter((d) => d.createdDate?.startsWith('2026') && d.correspondent !== 'Beta')
    const absent = missingSenders(thisYear, [{ field: 'created', op: 'relative', period: 'thisYear' }], (docs) => docs, ctx)!
    expect(absent.year).toBe('2025')
    expect(absent.senders).toContain('Beta')
    expect(absent.senders).not.toContain('Alpha')
    expect(archive.slice(0, 11).map((d) => folderOf(d, options.group, ctx))).toEqual(expect.arrayContaining(['Travel', 'No Category', 'Not counted']))
  })
})

describe('files', () => {
  it('get safe and unique names', () => {
    expect(safeName('../a/b:c?.')).toBe('-a-b-c-')
    expect(uniqueNames(['x/a.pdf', 'x/A.pdf', 'x/a.pdf', 'a'])).toEqual(['x/a.pdf', 'x/A (2).pdf', 'x/a (3).pdf', 'a'])
  })
  it('are packed so that any program can read them', async () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    const bytes = new Uint8Array(await zip([{ name: 'ä.txt', data: new TextEncoder().encode('hello') }, { name: 'b', data: new Uint8Array() }]).arrayBuffer())
    const v = new DataView(bytes.buffer)
    const end = bytes.length - 22
    const directory = v.getUint32(end + 16, true)
    expect([v.getUint32(end, true), v.getUint16(end + 10, true), v.getUint32(directory, true), directory + v.getUint32(end + 12, true)]).toEqual([0x06054b50, 2, 0x02014b50, end])
  })
  it('make a PDF whose table points at its objects', async () => {
    const text = await wrapPages([{ jpeg: new Uint8Array([65, 66]), width: 1, height: 1 }]).text()
    const starts = [...text.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]))
    expect(starts.map((s) => text.slice(s).split('\n')[0])).toEqual(['1 0 obj', '2 0 obj', '3 0 obj', '4 0 obj', '5 0 obj'])
  })
})

it('cards share rows and never leave a half one alone', () => {
  const c = (id: string, more: Partial<Card> = {}): Card => ({ id, kind: 'chart', ...more })
  const n = (id: string) => c(id, { kind: 'number' })
  const shape = (cards: Card[]) => layoutCards(cards).map((p) => `${p.span}:${p.cards.map((x) => x.id).join('')}`)
  expect(shape([c('a')])).toEqual(['6:a'])
  expect(shape([c('a', { width: 'half' })])).toEqual(['3:a'])
  expect(shape([c('a'), n('b'), n('c'), c('d')])).toEqual(['3:a', '3:bc', '6:d'])
  expect(shape(['a', 'b', 'c'].map((id) => c(id, { width: 'third' })))).toEqual(['2:a', '2:b', '2:c'])
  expect(shape([c('a'), c('p', { kind: 'pivot' }), c('b'), c('d')])).toEqual(['6:a', '6:p', '3:b', '3:d'])
})

it('an axis is cut only when a few bars dwarf the rest', () => {
  expect(axisCap([10, 12, 9, 500])).toBe(15)
  expect(axisCap([10, 12, 9, 15])).toBeNull()
})

it('big changes read as times', () => {
  expect(formatChange(150, 100)).toBe('+50%')
  expect(formatChange(1200, 100)).toBe('12 times as much')
})

it('empty years on the timeline are cut short', () => {
  const stretches = computeStretches([doc({ date: '1990-05-01' }), doc({ date: '2026-01-01' })])
  expect(stretches.some((s) => 'gapFrom' in s)).toBe(true)
  expect(stretches.length).toBeLessThan(6)
})
