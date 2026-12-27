export interface PdfCell {
  text: string
  /** Share of the page width. */
  width: number
  right?: boolean
}
export interface PdfLine {
  cells: PdfCell[]
  bold?: boolean
  size?: number
  /** Space above, in points. */
  gap?: number
  rule?: boolean
}

const [WIDTH, HEIGHT, MARGIN, SCALE] = [595, 842, 42, 2.5]

/** Puts JPEG pages into a PDF file. */
export function wrapPages(pages: { jpeg: Uint8Array; width: number; height: number }[]): Blob {
  const encode = (t: string) => new TextEncoder().encode(t)
  const parts: Uint8Array[] = []
  const starts: number[] = []
  let size = 0
  const write = (...chunks: (string | Uint8Array)[]) => {
    for (const chunk of chunks) {
      const bytes = typeof chunk === 'string' ? encode(chunk) : chunk
      parts.push(bytes)
      size += bytes.length
    }
  }
  const object = (...chunks: (string | Uint8Array)[]) => {
    starts.push(size)
    write(`${starts.length} 0 obj\n`, ...chunks, '\nendobj\n')
  }
  write('%PDF-1.4\n')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  pages.forEach(({ jpeg, width, height }, i) => {
    const id = 3 + i * 3
    const draw = `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /P Do Q`
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`)
    object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
    object(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream')
  })
  const table = size
  write(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n`, ...starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`))
  write(`trailer\n<< /Size ${starts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

/**
 * Sets lines of text on A4 pages.
 * ponytail: pages are pictures, so any script works without embedding fonts, but
 * their text can't be searched. The CSV next to it can.
 */
export async function linesToPdf(lines: PdfLine[]): Promise<Blob> {
  await document.fonts.ready
  const family = getComputedStyle(document.body).fontFamily
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * SCALE
  canvas.height = HEIGHT * SCALE
  const ctx = canvas.getContext('2d')!
  const pages: { jpeg: Uint8Array; width: number; height: number }[] = []
  const begin = () => {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#bbb'
    ctx.lineWidth = 0.5
  }
  const finish = async () => {
    ctx.font = `8px ${family}`
    ctx.fillText(String(pages.length + 1), WIDTH / 2, HEIGHT - 20)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
    if (!blob) throw new Error('could not draw the page')
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height })
  }
  const fit = (text: string, width: number) => {
    if (ctx.measureText(text).width <= width) return text
    let [low, high] = [0, text.length]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (ctx.measureText(`${text.slice(0, middle)}…`).width <= width) low = middle
      else high = middle - 1
    }
    return `${text.slice(0, low)}…`
  }
  begin()
  let y = MARGIN
  for (const line of lines) {
    const size = line.size ?? 9
    y += (line.gap ?? 0) + size * 1.5
    if (y > HEIGHT - MARGIN) {
      await finish()
      begin()
      y = MARGIN + size * 1.5
    }
    ctx.font = `${line.bold ? 600 : 400} ${size}px ${family}`
    let x = MARGIN
    for (const cell of line.cells) {
      const width = cell.width * (WIDTH - 2 * MARGIN)
      const text = fit(cell.text, width - 6)
      ctx.fillText(text, cell.right ? x + width - ctx.measureText(text).width : x, y)
      x += width
    }
    if (line.rule) {
      ctx.beginPath()
      ctx.moveTo(MARGIN, y + size * 0.4)
      ctx.lineTo(WIDTH - MARGIN, y + size * 0.4)
      ctx.stroke()
    }
  }
  await finish()
  return wrapPages(pages)
}
