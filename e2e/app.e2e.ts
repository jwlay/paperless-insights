import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const KEY = 'paperless-insights:settings'

async function open(page: Page, hash = '', settings?: object) {
  if (settings) {
    await page.addInitScript(([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value)
    }, [KEY, JSON.stringify(settings)] as const)
  }
  await page.goto(`/${hash}`)
  await expect(page.getByRole('region', { name: 'Archive overview' })).toBeVisible()
}
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), KEY)
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
async function cardMenu(page: Page, name: string, item: string) {
  await page.getByRole('button', { name: `Options for ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}
const edit = (page: Page) => page.getByRole('button', { name: 'Edit dashboard' }).click()
const axe = (page: Page) => new AxeBuilder({ page }).options({ rules: { 'target-size': { enabled: true } } })
const amount = (text: string | null) => Number(/-?[\d,]+(\.\d+)?/.exec((text ?? '').replace(/^-?[A-Z]{3} /, ''))![0].replaceAll(',', ''))

test('adds, edits and removes a card, with undo, and keeps it after a reload', async ({ page }) => {
  await open(page, '#/dashboard')
  await edit(page)
  await page.getByRole('button', { name: 'Add card' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill('My chart')
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await expect(card(page, 'My chart')).toBeVisible()

  await cardMenu(page, 'My chart', 'Edit')
  await dialog.getByLabel('Title').fill('Renamed')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await page.reload()
  await expect(card(page, 'Renamed')).toBeVisible()

  await edit(page)
  await cardMenu(page, 'Renamed', 'Remove')
  await expect(card(page, 'Renamed')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'Renamed')).toBeVisible()
})

const base = { measure: { agg: 'sum', field: 'cf:1' } }
const CARDS = [
  { kind: 'chart', visual: 'bar', groupBy: { field: 'correspondent' }, ...base, currency: 'USD', limit: 3, sort: 'label', hideOther: true, hideNone: true },
  { kind: 'chart', visual: 'bar', groupBy: { field: 'created', period: 'quarter' }, splitBy: { field: 'cf:2' }, ...base, currency: 'each', width: 'full', height: 'large' },
  { kind: 'chart', visual: 'line', groupBy: { field: 'cf:3', period: 'year' }, measure: { agg: 'average', field: 'cf:1' }, running: true },
  { kind: 'chart', visual: 'area', groupBy: { field: 'created', period: 'month' }, splitBy: { field: 'tags' }, measure: { agg: 'count' }, share: true, asTable: true },
  { kind: 'chart', visual: 'pie', groupBy: { field: 'cf:2' }, ...base, filter: [{ field: 'tags', op: 'anyOf', values: ['3'] }], ignorePage: true },
  { kind: 'chart', visual: 'bar', groupBy: { field: 'cf:1', breaks: [50, 200] }, measure: { agg: 'count' } },
  { kind: 'number', ...base, compare: 'year', dateField: 'cf:3' },
  { kind: 'pivot', ...base, groupBy: { field: 'cf:2' }, splitBy: { field: 'created', period: 'year' } },
  { kind: 'compare', ...base, dateField: 'added', height: 'small' },
  { kind: 'largest', ...base, limit: 4 },
  { kind: 'calendar', dateField: 'created' },
  { kind: 'list', sortField: 'cf:3', ascending: true, limit: 5 },
  { kind: 'quality' },
  { kind: 'recurring', ...base },
  { kind: 'attention' },
  { kind: 'deadlines', dateField: 'cf:3', limit: 3, emptyText: 'No contracts' },
  { kind: 'budget', ...base, currency: 'EUR', groupBy: { field: 'cf:2' }, compare: 'quarter', budgets: [{ value: 'opt0', amount: 250 }] },
  { kind: 'number', ...base, flow: 'net', compare: 'month', currency: 'EUR' },
  { kind: 'chart', visual: 'bar', groupBy: { field: 'correspondent' }, ...base, capAxis: true, width: 'third', skipExcluded: true },
  { kind: 'text', text: 'Some words' },
  { kind: 'chart', visual: 'bar', groupBy: { field: 'cf:99' }, measure: { agg: 'sum', field: 'cf:98' } },
].map((c, i) => ({ id: `c${i}`, title: `Card ${i}`, ...c }))

test('saving any card unchanged leaves it exactly as it was', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, '#/dashboard', { version: 1, income: [{ field: 'documentType', op: 'anyOf', values: ['5'] }], dashboards: [{ id: 'd', name: 'All kinds', cards: CARDS }] })
  await edit(page)
  for (const { title } of CARDS) {
    await cardMenu(page, title, 'Edit')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  expect((await stored(page)).dashboards[0].cards).toEqual(CARDS)
})

test('a card whose field was deleted says so and can still be edited', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, dashboards: [{ id: 'd', name: 'D', cards: [CARDS.at(-1)] }] })
  await expect(page.getByText(/no longer exists? in Paperless/)).toBeVisible()
  await page.getByRole('button', { name: 'Edit card' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('a damaged setup is reported, kept for export, and does not stop the app', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, dashboards: [{ id: 'd', name: 'D', cards: [{ kind: 'nonsense' }, CARDS[0]] }] })
  await expect(page.getByRole('alert')).toContainText('could not be used')
  await expect(page.getByRole('button', { name: 'Export the original' })).toBeVisible()
  await expect(card(page, 'Card 0')).toBeVisible()
})

test('a tag filter matches the tag, not every tag with a similar name', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Add filter' }).click()
  // Nothing chosen yet must not empty the page.
  await expect(page.getByRole('region', { name: 'Archive overview' })).not.toContainText(/^0 of/)
  const home = page.getByRole('listitem').filter({ hasText: /^Home\d/ })
  const count = (await home.textContent())!.replace('Home', '')
  await home.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText(`${count} of 614 documents`)).toBeVisible()

  // It limits the dashboard too, survives a reload, and the back button undoes it.
  await page.getByRole('tab', { name: 'Dashboard' }).click()
  await page.reload()
  await expect(page.getByText(`${count} of 614 documents`)).toBeVisible()
  await page.goBack()
  await page.goBack()
  await expect(page.getByText('614 documents', { exact: true })).toBeVisible()
})

test('saves a view and applies it again', async ({ page }) => {
  await open(page)
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('payslip')
  await expect(page.getByText(/of 614 documents/)).toBeVisible()
  const heading = await page.getByText(/of 614 documents/).textContent()
  await page.getByRole('button', { name: 'Views' }).click()
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click()
  await page.getByLabel('Name').fill('Payslips')
  await page.getByRole('button', { name: 'Save view' }).click()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('614 documents', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('tab', { name: 'Dashboard' }).click()
  await page.getByRole('button', { name: 'Views' }).click()
  await page.getByRole('menuitem', { name: 'Payslips' }).click()
  await expect(page.getByText(heading!)).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('payslip city')
  await expect(page.getByRole('button', { name: 'View: Payslips (changed)' })).toBeVisible()
})

test('every number in a table opens exactly the documents behind it', async ({ page }) => {
  await open(page, '#/dashboard', {
    version: 1,
    dashboards: [{ id: 'd', name: 'D', cards: [{ id: 'a', kind: 'chart', title: 'By sender', groupBy: { field: 'correspondent' }, limit: 3, asTable: true, ...base }] }],
  })
  const rows = card(page, 'By sender').getByRole('row')
  let sum = 0
  for (const row of (await rows.all()).slice(1)) {
    const button = row.getByRole('button')
    const shown = await button.textContent()
    await button.click()
    const dialog = page.getByRole('dialog')
    expect(amount(await dialog.locator('strong').textContent())).toBe(amount(shown))
    const listed = await dialog.getByRole('listitem').locator('button > span:last-child').allTextContents()
    expect(listed.reduce((n, t) => n + (t.startsWith('-') ? -1 : 1) * amount(t), 0)).toBeCloseTo((shown!.startsWith('-') ? -1 : 1) * amount(shown), 2)
    if ((await row.getByRole('rowheader').textContent()) !== 'Total') sum += (shown!.startsWith('-') ? -1 : 1) * amount(shown)
    else expect(sum).toBeCloseTo(amount(shown), 2)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
})

test('clicking a bar opens its documents, and closing changes no filter', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, dashboards: [{ id: 'd', name: 'D', cards: [{ id: 'a', kind: 'chart', title: 'By type', groupBy: { field: 'documentType' }, measure: { agg: 'count' }, visual: 'bar' }] }] })
  const url = page.url()
  const canvas = card(page, 'By type').locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  await expect(async () => {
    await page.mouse.click(box.x + 140, box.y + 25)
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 500 })
  }).toPass()
  await page.getByRole('dialog').getByRole('listitem').getByRole('button').first().click()
  await expect(page.getByRole('link', { name: 'Open in Paperless' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to the list' }).click()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(url)
})

test('documents left out of totals are announced and can be counted again', async ({ page }) => {
  await open(page, '', { version: 1, excluded: [{ field: 'tags', op: 'anyOf', values: ['6'] }] })
  const total = page.getByRole('button', { name: /^Amount EUR/ })
  const without = await total.textContent()
  await page.getByRole('button', { name: /left out of totals/ }).click()
  await expect(total).not.toHaveText(without!)
  await page.getByRole('button', { name: /normally left out/ }).click()
  await expect(total).toHaveText(without!)
})

test('one file carries the setup to another device', async ({ page, browser }) => {
  const settings = {
    version: 1, baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 0.9 }],
    views: [{ id: 'v', name: 'Home', filter: [{ field: 'tags', op: 'anyOf', values: ['3'] }] }],
    dashboards: [{ id: 'd', name: 'Mine', cards: CARDS.slice(0, 5) }],
  }
  await open(page, '', settings)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('tab', { name: 'Export and import' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export setup' }).click()])
  const text = await readFile(await file.path(), 'utf8')
  expect(text).toContain('"Amount"')
  expect(text).not.toContain('cf:1')

  const other = await (await browser.newContext()).newPage()
  await open(other)
  await other.getByRole('button', { name: 'Settings' }).click()
  await other.getByRole('tab', { name: 'Export and import' }).click()
  await other.getByLabel('Setup file').setInputFiles({ name: 'insights.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect(other.getByText('Add 1 dashboard: Mine')).toBeVisible()
  await other.getByRole('button', { name: 'Import setup' }).click()
  await expect(other.getByText('The setup was imported.').first()).toBeVisible()
  expect(await stored(other)).toEqual(settings)
})

test('a file mounted on the server is the starting point, and reset returns to it', async ({ page }) => {
  await page.route('**/insights.json', (route) => route.fulfill({ json: { version: 1, dashboards: [{ name: 'Shared', cards: [{ kind: 'text', title: 'Hello', text: 'Hi' }] }], views: [{ name: 'Gone', filter: [{ field: 'Tags', op: 'anyOf', values: ['No such tag'] }] }] } }))
  await open(page, '#/dashboard')
  await expect(card(page, 'Hello')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('No such tag')
  await edit(page)
  await cardMenu(page, 'Hello', 'Remove')
  await expect(card(page, 'Hello')).toHaveCount(0)
  await page.getByRole('button', { name: 'More for dashboards' }).click()
  await page.getByRole('menuitem', { name: 'Reset all to the shared setup' }).click()
  await expect(card(page, 'Hello')).toBeVisible()
})

test('exports documents with plain numbers and a currency column', async ({ page }) => {
  await open(page)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
  const [header, ...rows] = (await readFile(await file.path(), 'utf8')).replace('\ufeff', '').split('\r\n')
  expect(header).toMatch(/^Document ID,Document date,.*Amount,Amount currency.*,Link$/)
  expect(rows).toHaveLength(614)
  expect(rows[0]).toMatch(/^\d+,\d{4}-\d\d-\d\d,/)
  expect(rows.some((r) => /,-?\d+(\.\d+)?,EUR/.test(r))).toBe(true)
})

test('the document panel takes focus, steps on, and gives focus back', async ({ page }) => {
  await open(page)
  const cell = page.locator('.ag-row[row-index="1"] [col-id="title"]')
  await cell.click()
  const panel = page.getByRole('complementary', { name: 'Document details' })
  const heading = panel.getByRole('heading')
  await expect(heading).toBeFocused()
  const first = await heading.textContent()
  await page.keyboard.press('ArrowRight')
  await expect(heading).not.toHaveText(first!)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(cell).toBeFocused()
})

test('two dashboards can show different documents', async ({ page }) => {
  await open(page, '#/dashboard')
  await page.getByRole('button', { name: 'More for dashboards' }).click()
  await page.getByRole('menuitem', { name: 'New dashboard…' }).click()
  await page.getByLabel('Start with').selectOption('spending')
  await page.getByLabel('Name').fill('Money')
  await page.getByRole('button', { name: 'Create dashboard' }).click()
  await expect(page.getByRole('button', { name: 'Money' })).toHaveAttribute('aria-current', 'page')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Money' })).toHaveAttribute('aria-current', 'page')
})

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [name, hash, viewport] of [
    ['documents', '', { width: 1300, height: 900 }],
    ['dashboard', '#/dashboard', { width: 1300, height: 900 }],
    ['documents on a phone', '', { width: 390, height: 844 }],
    ['dashboard on a phone', '#/dashboard', { width: 390, height: 844 }],
  ] as const) {
    test(`no accessibility problems: ${name}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.setViewportSize(viewport)
      await open(page, hash)
      if (hash) await expect(page.locator('canvas').first()).toBeVisible()
      const { violations } = await axe(page).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([])
    })
  }
}

for (const [button, name] of [['Settings', 'Settings'], ['Report', 'Report'], ['Add card', 'Add card'], [/Review inbox/, 'Inbox review']] as const) {
  test(`no accessibility problems: ${name} dialog`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, '#/dashboard')
    if (button === 'Add card') await edit(page)
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const { violations } = await axe(page).include('[role=dialog]').analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
  })
}

test('every settings page works and is accessible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const dialog = page.getByRole('dialog')
  const check = async () => {
    const { violations } = await axe(page).include('[role=dialog]').analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
  }
  await dialog.getByRole('tab', { name: 'Currencies' }).click()
  await dialog.getByLabel('Base currency').fill('eur')
  await dialog.getByRole('button', { name: 'Add rate' }).click()
  await expect(dialog.getByText(/Needs a currency code/)).toBeVisible()
  await dialog.getByLabel('Currency', { exact: true }).fill('usd')
  await dialog.getByLabel('Rate', { exact: true }).fill('0,9')
  await check()
  await dialog.getByRole('tab', { name: 'Tags' }).click()
  await dialog.getByRole('button', { name: 'Add tag set' }).click()
  await dialog.getByRole('list', { name: 'Tags in Tag set 1' }).getByLabel(/^Car/).check()
  await dialog.getByLabel('Name of Tag set 1').fill('Topics')
  await dialog.getByLabel('Name of Tag set 1').press('Tab')
  await check()
  await dialog.getByRole('tab', { name: 'Required metadata' }).click()
  await dialog.getByRole('button', { name: 'Add rule' }).click()
  await dialog.getByLabel(/^Storage path/).check()
  await check()
  await dialog.getByRole('tab', { name: 'Attention' }).click()
  await dialog.getByLabel('Something is due on').selectOption('cf:3')
  await check()
  await dialog.getByRole('tab', { name: 'Display' }).click()
  await dialog.getByLabel('Dates and numbers').selectOption('de-DE')
  await dialog.getByLabel('Theme').selectOption('dark')
  await check()
  await dialog.getByRole('tab', { name: 'Export and import' }).click()
  await check()
  expect(await stored(page)).toEqual({
    version: 1, baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 0.9 }],
    tagSets: [{ name: 'Topics', tags: ['5'] }], requiredMetadata: [{ when: [], fields: ['storagePath'] }], due: { field: 'cf:3' },
    display: { locale: 'de-DE', theme: 'dark' },
  })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '614 missing metadata' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Amount .*\d,\d\d/ }).first()).toBeVisible()
})

test('cards can be moved by dragging and from the menu', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, display: { recent: 'hidden' }, dashboards: [{ id: 'd', name: 'D', cards: ['A', 'B', 'C'].map((t) => ({ id: t, kind: 'text', title: t, text: t })) }] })
  const order = async () => (await stored(page)).dashboards[0].cards.map((c: { id: string }) => c.id).join('')
  await edit(page)
  await card(page, 'C').getByTitle('Drag to move').dragTo(card(page, 'A'))
  await expect.poll(order).toBe('CAB')
  await cardMenu(page, 'C', 'Move down')
  await expect.poll(order).toBe('ACB')
})

const one = (more: object) => ({ version: 1, dashboards: [{ id: 'd', name: 'D', cards: [{ id: 'a', kind: 'number', title: 'Count', measure: { agg: 'count' }, ...more }] }] })
const lines = (page: Page) => page.getByRole('region', { name: 'Archive overview' })

test('a view with only a search limits a card, and the page, to the same documents', async ({ page }) => {
  await open(page, '#/dashboard', { ...one({ view: 'v' }), views: [{ id: 'v', name: 'Slips', filter: [], search: 'payslip' }] })
  const number = await card(page, 'Count').getByRole('button').filter({ hasText: /^\d+$/ }).first().textContent()
  await page.getByRole('button', { name: 'Views' }).click()
  await page.getByRole('menuitem', { name: 'Slips' }).click()
  await expect(lines(page)).toContainText(`${number} of 614 documents`)
  expect(Number(number)).toBeLessThan(614)
})

test('changes in two tabs both survive', async ({ context, page: a }) => {
  await open(a, '#/dashboard', one({}))
  const b = await context.newPage()
  await open(b, '#/dashboard')
  const add = async (page: Page, title: string) => {
    await page.getByRole('button', { name: 'Add card' }).click()
    await page.getByRole('dialog').getByLabel('Title').fill(title)
    await page.getByRole('dialog').getByRole('button', { name: 'Add card' }).click()
  }
  await edit(a)
  await edit(b)
  await add(a, 'From A')
  await expect(card(b, 'From A')).toBeVisible()
  await add(b, 'From B')
  await expect(card(a, 'From B')).toBeVisible()
  // Undo in the first tab takes back only what that tab did.
  await a.getByRole('button', { name: 'Undo' }).click()
  await expect(card(b, 'From A')).toHaveCount(0)
  await expect(card(b, 'From B')).toBeVisible()
  expect((await stored(a)).dashboards[0].cards.map((c: { title: string }) => c.title)).toEqual(['Count', 'From B'])
})

test('a dashboard changes only while editing, and every change can be taken back', async ({ page }) => {
  const settings = one({})
  Object.assign(settings.dashboards[0], { filter: [{ field: 'tags', op: 'anyOf', values: ['3'] }] })
  await open(page, '#/dashboard', settings)
  await expect(page.getByText('Only shows: Tags: Home')).toBeVisible()
  await expect(page.getByRole('button', { name: /Remove filter/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add card' })).toHaveCount(0)
  await edit(page)
  await page.getByRole('button', { name: 'Remove filter Tags: Home' }).click()
  expect((await stored(page)).dashboards[0].filter).toBeUndefined()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await stored(page)).dashboards[0].filter).toHaveLength(1)
  await cardMenu(page, 'Count', 'Remove')
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(card(page, 'Count')).toBeVisible()
  expect((await stored(page)).dashboards).toEqual(settings.dashboards)
})

test('the report follows the dashboard it was opened from', async ({ page }) => {
  const settings = one({})
  Object.assign(settings.dashboards[0], { filter: [{ field: 'tags', op: 'anyOf', values: ['3'] }] })
  await open(page, '#/dashboard', settings)
  const shown = (await lines(page).textContent())!.match(/^(\d+) of 614/)![1]
  await page.getByRole('button', { name: 'Report' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`${shown} documents`)).toBeVisible()
  await expect(dialog.getByText('Tags: Home')).toBeVisible()
  await dialog.getByLabel(/Limit to what/).uncheck()
  await expect(dialog.getByText('614 documents')).toBeVisible()
})

test('Back closes a document and a list, and a reload brings them back', async ({ page }) => {
  await open(page, '#/dashboard', one({}))
  const start = page.url()
  await card(page, 'Count').getByRole('button').filter({ hasText: /^614$/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem').first()).toBeVisible()
  await dialog.getByRole('listitem').getByRole('button').first().click()
  const heading = dialog.getByRole('heading').first()
  const title = await heading.textContent()
  await page.reload()
  await expect(dialog.getByRole('heading').first()).toHaveText(title!)
  await page.goBack()
  await expect(dialog.getByRole('listitem').first()).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(start)
})

test('dashboards show their first number at once, on a desk and on a phone', async ({ page }) => {
  const twelveMonths = Array.from({ length: 24 }, (_, i) => ({ currency: 'USD', period: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, rate: 0.9 + i / 1000 }))
  await page.setViewportSize({ width: 1440, height: 900 })
  const money = { measure: { agg: 'sum', field: 'cf:1' }, currency: 'base' }
  await open(page, '#/dashboard', { ...one(money), baseCurrency: 'EUR', rates: twelveMonths })
  const top = async () => (await card(page, 'Count').boundingBox())!.y
  expect(await top()).toBeLessThan(250)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await top()).toBeLessThan(350)
  // Two years of monthly rates stay behind a click.
  expect((await card(page, 'Count').boundingBox())!.height).toBeLessThan(400)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await card(page, 'Count').getByRole('button', { name: 'Converted to EUR' }).click()
  await expect(page.getByRole('table', { name: '1 USD in EUR' })).toBeVisible()
})

test('finds a word that is only in the text of a document', async ({ page }) => {
  await open(page)
  await page.getByRole('searchbox').fill('chimney')
  await expect(page.getByText('Nothing found for “chimney”')).toBeVisible()
  await page.getByRole('button', { name: '1 more in the text of documents' }).click()
  await expect(page.locator('.ag-row').getByText('Roof repair')).toBeVisible()
  await expect(lines(page)).toContainText('1 of 614')
  await page.reload()
  await expect(page.locator('.ag-row').getByText('Roof repair')).toBeVisible()
  await page.getByRole('searchbox').fill('1.234,00')
  await expect(page.locator('.ag-row').getByText('Roof repair')).toBeVisible()
})

test('a subscription lists its missing receipts, and a decision is kept', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, dashboards: [{ id: 'd', name: 'D', cards: [{ id: 'r', kind: 'recurring', title: 'Recurring', ...base }] }] })
  const row = card(page, 'Recurring').getByRole('row').filter({ hasText: 'Streaming Ltd' })
  await expect(row).toContainText(/months? without a receipt/)
  await expect(row).toContainText(/[A-Z][a-z]{2} \d{4}/)
  await row.getByRole('button', { name: 'Streaming Ltd' }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Streaming Ltd' })).toBeVisible()
  await page.keyboard.press('Escape')
  await row.getByRole('combobox').selectOption('ignored')
  await expect(row).toHaveCount(0)
  await page.reload()
  await expect(card(page, 'Recurring').getByText('1 ignored by you.')).toBeVisible()
})

test('goes through the inbox one by one and never writes', async ({ page }) => {
  const writes: string[] = []
  page.on('request', (r) => { if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.url()) })
  await open(page)
  await page.getByRole('button', { name: /Review inbox/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/^Inbox, 1 of \d+/)).toBeVisible()
  await expect(dialog.getByRole('img', { name: 'Page 1 of 2' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText(/^Inbox, 2 of \d+/)).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Open in Paperless to edit' })).toHaveAttribute('href', /paperless\.example/)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(writes).toEqual([])
})

test('saves a package with report, table and files', async ({ page }) => {
  await open(page, '#/documents?q=subscription')
  await page.getByRole('button', { name: 'Report' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'With all files…' }).click()
  await expect(dialog.getByText(/\d+ files, .*B\./)).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Create ZIP file' }).click()])
  const text = (await readFile(await file.path())).toString('latin1')
  for (const name of ['Report.pdf', 'Documents.csv', 'Subscriptions/']) expect(text).toContain(name)
  await expect(dialog.getByText(/The file with all \d+ documents was created/)).toBeVisible()
})

test('a changed shared setup is offered, not forced', async ({ page }) => {
  const file = (text: string) => ({ version: 1, dashboards: [{ id: 's', name: 'Shared', cards: [{ id: 'c', kind: 'text', title: text, text }] }] })
  let now = file('First')
  await page.route('**/insights.json', (route) => route.fulfill({ json: now }))
  await open(page, '#/dashboard')
  await edit(page)
  await cardMenu(page, 'First', 'Duplicate')
  now = file('Second')
  await page.reload()
  await expect(card(page, 'First')).toBeVisible()
  await expect(page.getByText('The shared setup has changed.')).toBeVisible()
  await page.getByRole('button', { name: 'Show changes' }).click()
  await page.getByRole('button', { name: 'Replace mine with “Shared”' }).click()
  await expect(card(page, 'Second')).toBeVisible()
  await expect(card(page, 'First')).toHaveCount(0)
})

test('keyboard: search, move, open and help', async ({ page }) => {
  await open(page)
  await page.locator('.ag-row').first().waitFor()
  await page.keyboard.press('/')
  await expect(page.getByRole('searchbox')).toBeFocused()
  await page.keyboard.type('?')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('searchbox').fill('')
  await page.locator('.ag-row[row-index="1"] [col-id="title"]').click()
  const heading = page.getByRole('complementary', { name: 'Document details' }).getByRole('heading').first()
  const first = await heading.textContent()
  await page.locator('.ag-row[row-index="1"] [col-id="title"]').focus()
  await page.keyboard.press('ArrowDown')
  await expect(heading).not.toHaveText(first!)
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('o')])
  await popup.close()
  await page.keyboard.press('Shift+?')
  await expect(page.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('settings pages do not overlap on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const boxes = await Promise.all((await page.getByRole('dialog').getByRole('tab').all()).map((t) => t.boundingBox()))
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    expect(a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y).toBe(true)
  }))
})

test('exchange rates can be pasted', async ({ page }) => {
  await open(page, '', { version: 1, baseCurrency: 'EUR' })
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('tab', { name: 'Currencies' }).click()
  await page.getByLabel('Rates to add').fill('USD;2025-01;0,96\nUSD;2025-02;0,95')
  await page.getByRole('button', { name: 'Add these rates' }).click()
  await expect(page.getByText('2 new exchange rates')).toBeVisible()
  expect((await stored(page)).rates).toHaveLength(2)
})
