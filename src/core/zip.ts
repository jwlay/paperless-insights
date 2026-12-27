const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function crc32(data: Uint8Array): number {
  let crc = ~0
  for (const byte of data) crc = TABLE[(crc ^ byte) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

export interface ZipFile {
  name: string
  data: Uint8Array<ArrayBuffer>
}

/** Safe on every system, and never a way out of its folder. */
export const safeName = (name: string) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120).trim() || 'document'

/** The same name twice gets a number, also where upper and lower case are the same. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    const [, stem, end] = /^(.*?)(\.[^./]{1,8})?$/s.exec(name)!
    let next = name
    for (let n = 2; used.has(next.toLowerCase()); n++) next = `${stem} (${n})${end ?? ''}`
    used.add(next.toLowerCase())
    return next
  })
}

/**
 * Packs files without compressing them: PDFs and photos hardly get smaller.
 * ponytail: classic ZIP, so 4 GB and 65535 files at most; ZIP64 if anyone gets there.
 */
export function zip(files: ZipFile[], stamp = new Date()): Blob {
  const time = (stamp.getHours() << 11) | (stamp.getMinutes() << 5) | (stamp.getSeconds() >> 1)
  const date = ((stamp.getFullYear() - 1980) << 9) | ((stamp.getMonth() + 1) << 5) | stamp.getDate()
  const parts: BlobPart[] = []
  const directory: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  const block = (size: number, fill: (view: DataView) => void) => {
    const bytes = new Uint8Array(size)
    fill(new DataView(bytes.buffer))
    return bytes
  }
  for (const { name, data } of files) {
    const path = new TextEncoder().encode(name)
    // Shared by both headers: version, UTF-8 names, stored, time, date, checksum, sizes, name length.
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true)
      v.setUint16(at + 2, 0x0800, true)
      v.setUint16(at + 6, time, true)
      v.setUint16(at + 8, date, true)
      v.setUint32(at + 10, crc, true)
      v.setUint32(at + 14, data.length, true)
      v.setUint32(at + 18, data.length, true)
      v.setUint16(at + 22, path.length, true)
    }
    const crc = crc32(data)
    const start = offset
    parts.push(block(30, (v) => { v.setUint32(0, 0x04034b50, true); common(v, 4) }), path, data)
    directory.push(block(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, start, true) }), path)
    offset += 30 + path.length + data.length
  }
  const size = directory.reduce((n, d) => n + d.length, 0)
  if (offset + size > 0xffffffff || files.length > 0xffff) throw new Error('too large for one ZIP file')
  const end = block(22, (v) => {
    v.setUint32(0, 0x06054b50, true)
    v.setUint16(8, files.length, true)
    v.setUint16(10, files.length, true)
    v.setUint32(12, size, true)
    v.setUint32(16, offset, true)
  })
  return new Blob([...parts, ...directory, end], { type: 'application/zip' })
}
