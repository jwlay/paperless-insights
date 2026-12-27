export type Csv = (string | number | null | undefined)[][]

/**
 * Semicolon files are for spreadsheets set to a language with decimal commas,
 * so numbers in them use one too; otherwise they would arrive as text.
 */
export function toCsv(rows: Csv, separator: ',' | ';' = ','): string {
  const cell = (value: Csv[number][number]) => {
    if (value == null) return ''
    if (typeof value === 'number') return separator === ';' ? String(value).replace('.', ',') : String(value)
    // A leading = + - @ would run as a formula when the file is opened.
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
    return new RegExp(`["\\r\\n${separator}]`).test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  // The byte order mark is what makes Excel read umlauts correctly.
  return '\ufeff' + rows.map((row) => row.map(cell).join(separator)).join('\r\n')
}

export function download(name: string, content: string | Blob, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|]+/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
