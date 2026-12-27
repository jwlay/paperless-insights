// A Paperless with an invented archive, for browser tests and for looking at
// the app without your own documents: npm run build && npm run demo
// Also serves the built app the way the container does. Everything is synthetic.
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'

const PORT = Number(process.env.PORT || 9100)
const COUNT = Number(process.env.COUNT || 600)
/** Requires this token, as Paperless does; without it everyone may read. */
const TOKEN = process.env.TOKEN
const DIST = path.resolve(import.meta.dirname, '../dist')

let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const pick = (list) => list[Math.floor(random() * list.length)]
const named = (names) => names.map((name, i) => ({ id: i + 1, name }))
const pad = (n) => String(n).padStart(2, '0')

const correspondents = named(['City Power', 'Tax Office', 'Health Fund', 'Berger Homes', 'Phone Co', 'First Bank', 'Zürich Insurance', 'Dr. Lind', 'Online Shop', 'Employer Ltd', 'Book Store', 'University'])
const document_types = named(['Invoice', 'Statement', 'Tax notice', 'Contract', 'Payslip', 'Letter'])
const tags = [['Inbox', '#a6cee3', true], ['Taxes', '#e31a1c'], ['Home', '#33a02c'], ['Health', '#fdbf6f'], ['Car', '#6a3d9a'], ['Paid', '#b2df8a'], ['Home office', '#ffff99']].map(
  // The text colour is wrong on purpose: Paperless' own choice often is.
  ([name, color, inbox], i) => ({ id: i + 1, name, color, text_color: '#ffffff', is_inbox_tag: Boolean(inbox) }),
)
const custom_fields = [
  { id: 1, name: 'Amount', data_type: 'monetary', extra_data: {} },
  { id: 2, name: 'Category', data_type: 'select', extra_data: { select_options: ['Travel', 'Subscriptions', 'Office', 'Health', 'Education'].map((label, i) => ({ id: `opt${i}`, label })) } },
  { id: 3, name: 'Due date', data_type: 'date', extra_data: {} },
  { id: 4, name: 'Tax relevant', data_type: 'boolean', extra_data: {} },
  { id: 5, name: 'Related documents', data_type: 'documentlink', extra_data: {} },
  { id: 6, name: 'Never used', data_type: 'string', extra_data: {} },
]
const now = new Date()
const documents = Array.from({ length: COUNT }, (_, i) => {
  const id = i + 1
  const date = new Date(now.getTime() - random() ** 1.5 * 6 * 365 * 864e5)
  const created = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const type = pick(document_types)
  const from = pick(correspondents)
  const fields = []
  if (type.id === 1) {
    const currency = random() < 0.8 ? 'EUR' : pick(['USD', 'CHF', 'GBP', 'SEK', 'JPY'])
    const refund = random() < 0.05 ? '-' : ''
    fields.push({ field: 1, value: random() < 0.04 ? null : `${currency}${refund}${(random() ** 2 * 900 + 5).toFixed(2)}` })
    if (random() < 0.9) fields.push({ field: 2, value: pick(custom_fields[1].extra_data.select_options).id })
    fields.push({ field: 3, value: `${created.slice(0, 8)}28` })
    if (id > 3 && random() < 0.1) fields.push({ field: 5, value: [id - 1, id - 2] })
  }
  if (random() < 0.4) fields.push({ field: 4, value: random() < 0.5 })
  const added = new Date(Math.min(now.getTime(), date.getTime() + random() * 20 * 864e5)).toISOString()
  return {
    id, title: `${type.name} ${from.name} ${created.slice(0, 7)}`,
    correspondent: random() < 0.05 ? null : from.id, document_type: random() < 0.03 ? null : type.id, storage_path: null,
    tags: tags.filter(() => random() < 0.25).map((t) => t.id),
    created, created_date: created, added, modified: added,
    original_file_name: `scan_${id}.pdf`, page_count: 1 + Math.floor(random() * 5), custom_fields: fields,
  }
})
// A few documents on purpose, after the random ones so that those stay the same.
const extra = (title, from, daysAgo, fields = [], more = {}) => {
  const day = new Date(now.getTime() - daysAgo * 864e5)
  const created = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
  const id = documents.length + 1
  documents.push({ id, title, correspondent: from, document_type: 1, storage_path: null, tags: [], created, created_date: created, added: day.toISOString(), modified: day.toISOString(), original_file_name: `${title}.pdf`, page_count: 2, custom_fields: fields, ...more })
}
if (process.env.EXTRA !== '0') {
  const streaming = correspondents.push({ id: 13, name: 'Streaming Ltd' })
  // Monthly, but the last two receipts never arrived.
  for (let i = 14; i >= 2; i--) extra(`Subscription ${i}`, streaming, i * 30.4 + 3, [{ field: 1, value: 'EUR12.99' }, { field: 2, value: 'opt1' }])
  extra('Roof repair', 4, 40, [{ field: 1, value: 'EUR1234.00' }, { field: 2, value: 'opt2' }], { tags: [3] })
}
/** Only in the text of this document, nowhere in its metadata. */
const HIDDEN_WORD = 'chimney'
const textOf = (d) => `${d.title} ${d.title === 'Roof repair' ? HIDDEN_WORD : ''}`.toLowerCase()

const pdf = (title) => {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>']
  for (const n of [1, 2]) {
    const text = `BT /F 20 Tf 60 760 Td (${title.replace(/[^\x20-\x7e]|[()\\]/g, '')}) Tj 0 -40 Td (Page ${n}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${objects.length + 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const starts = objects.map((o, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return start
  })
  const table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(out)
}
const lists = { documents, correspondents, document_types, storage_paths: [], tags, custom_fields }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm' }

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type })
      res.end(typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body)
    }
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(200, { wrote: true }) // The proxy must never let this happen.
      if (TOKEN && req.headers.authorization !== `Token ${TOKEN}`) return send(401, { detail: 'Invalid token.' })
      if (/^\/api\/documents\/\d+\/thumb\/$/.test(url.pathname)) {
        return send(200, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297"><rect width="210" height="297" fill="#fff"/><path d="M20 35h90M20 60h150M20 75h160M20 90h130M20 105h155" stroke="#999" stroke-width="4"/></svg>', 'image/svg+xml')
      }
      const file = /^\/api\/documents\/(\d+)\/(preview|download)\/$/.exec(url.pathname)
      if (file) {
        const doc = documents.find((d) => d.id === Number(file[1]))
        if (!doc) return send(404, {})
        const body = pdf(doc.title)
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': body.length })
        return res.end(req.method === 'HEAD' ? undefined : body)
      }
      let list = lists[/^\/api\/(\w+)\/$/.exec(url.pathname)?.[1]]
      if (!list) return send(404, {})
      const query = url.searchParams.get('query')?.toLowerCase()
      if (query) list = list.filter((d) => query.split(/\s+/).every((w) => textOf(d).includes(w)))
      const ids = url.searchParams.get('id__in')?.split(',').map(Number)
      if (ids) list = list.filter((d) => ids.includes(d.id))
      const page = Number(url.searchParams.get('page') ?? 1)
      const size = Number(url.searchParams.get('page_size') ?? 25)
      return send(200, { count: list.length, next: page * size < list.length ? `${url.pathname}?page=${page + 1}` : null, results: list.slice((page - 1) * size, page * size) })
    }
    if (url.pathname === '/config.js') return send(200, 'window.__PAPERLESS_INSIGHTS_CONFIG__ = { proxied: true, serverToken: true, publicUrl: "https://paperless.example" }', 'text/javascript')
    const file = path.join(DIST, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname))
    try {
      send(200, await readFile(file), TYPES[path.extname(file)] ?? 'application/octet-stream')
    } catch {
      send(404, {})
    }
  })
  .listen(PORT, () => console.log(`http://localhost:${PORT}`))
