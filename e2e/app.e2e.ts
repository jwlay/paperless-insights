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
const amount = (text: string | null) => Number(/-?[\d,]+(\.\d+)?/.exec((text ?? '').replace(/^-?[A-Z]{3} /, ''))![0].replaceAll(',', ''))

test('adds, edits and removes a card, with undo, and keeps it after a reload', async ({ page }) => {
  await open(page, '#/dashboard')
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
  { kind: 'text', text: 'Some words' },
  { kind: 'chart', visual: 'bar', groupBy: { field: 'cf:99' }, measure: { agg: 'sum', field: 'cf:98' } },
].map((c, i) => ({ id: `c${i}`, title: `Card ${i}`, ...c }))

test('saving any card unchanged leaves it exactly as it was', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, '#/dashboard', { version: 1, dashboards: [{ id: 'd', name: 'All kinds', cards: CARDS }] })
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
  await expect(page.getByText(`${count} of 600 documents`)).toBeVisible()

  // It limits the dashboard too, survives a reload, and the back button undoes it.
  await page.getByRole('tab', { name: 'Dashboard' }).click()
  await page.reload()
  await expect(page.getByText(`${count} of 600 documents`)).toBeVisible()
  await page.goBack()
  await page.goBack()
  await expect(page.getByText('600 documents', { exact: true })).toBeVisible()
})

test('saves a view and applies it again', async ({ page }) => {
  await open(page)
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('payslip')
  await expect(page.getByText(/of 600 documents/)).toBeVisible()
  const heading = await page.getByText(/of 600 documents/).textContent()
  await page.getByRole('button', { name: 'Views' }).click()
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click()
  await page.getByLabel('Name').fill('Payslips')
  await page.getByRole('button', { name: 'Save view' }).click()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('600 documents', { exact: true })).toBeVisible()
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
    await expect(dialog.locator('strong')).toHaveText(shown!)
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
  expect(page.url()).toBe(url)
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
  await cardMenu(page, 'Hello', 'Remove')
  await expect(card(page, 'Hello')).toHaveCount(0)
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Reset all to the shared setup' }).click()
  await expect(card(page, 'Hello')).toBeVisible()
})

test('exports documents with plain numbers and a currency column', async ({ page }) => {
  await open(page)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
  const [header, ...rows] = (await readFile(await file.path(), 'utf8')).replace('\ufeff', '').split('\r\n')
  expect(header).toMatch(/^Document ID,Document date,.*Amount,Amount currency.*,Link$/)
  expect(rows).toHaveLength(600)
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
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click()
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
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([])
    })
  }
}

for (const [button, name] of [['Settings', 'Settings'], ['Report', 'Report'], ['Add card', 'Add card']]) {
  test(`no accessibility problems: ${name} dialog`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, '#/dashboard')
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).include('[role=dialog]').analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])
  })
}

test('every settings page works and is accessible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const dialog = page.getByRole('dialog')
  const check = async () => {
    const { violations } = await new AxeBuilder({ page }).include('[role=dialog]').analyze()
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
  await dialog.getByRole('tab', { name: 'Display' }).click()
  await dialog.getByLabel('Dates and numbers').selectOption('de-DE')
  await dialog.getByLabel('Theme').selectOption('dark')
  await check()
  await dialog.getByRole('tab', { name: 'Export and import' }).click()
  await check()
  expect(await stored(page)).toEqual({
    version: 1, baseCurrency: 'EUR', rates: [{ currency: 'USD', rate: 0.9 }],
    tagSets: [{ name: 'Topics', tags: ['5'] }], requiredMetadata: [{ when: [], fields: ['storagePath'] }],
    display: { locale: 'de-DE', theme: 'dark' },
  })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '600 missing metadata' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Amount .*\d,\d\d/ }).first()).toBeVisible()
})

test('cards can be moved by dragging and from the menu', async ({ page }) => {
  await open(page, '#/dashboard', { version: 1, display: { recent: 'hidden' }, dashboards: [{ id: 'd', name: 'D', cards: ['A', 'B', 'C'].map((t) => ({ id: t, kind: 'text', title: t, text: t })) }] })
  const order = async () => (await stored(page)).dashboards[0].cards.map((c: { id: string }) => c.id).join('')
  await card(page, 'C').getByTitle('Drag to move').dragTo(card(page, 'A'))
  await expect.poll(order).toBe('CAB')
  await cardMenu(page, 'C', 'Move down')
  await expect.poll(order).toBe('ACB')
})
