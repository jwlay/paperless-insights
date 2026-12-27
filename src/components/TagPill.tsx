import type { DocumentTag } from '@/models/document'

/** Black or white, whichever reads better; Paperless' own choice often doesn't. */
export function inkOn(color: string): string {
  const channels = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color)?.slice(1).map((hex) => {
    const c = parseInt(hex, 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  if (!channels) return '#000000'
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  // Where black and white have the same contrast.
  return luminance > 0.179 ? '#000000' : '#ffffff'
}

export function TagPill({ tag }: { tag: DocumentTag }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full px-2 py-1 text-xs leading-none font-semibold"
      style={{ backgroundColor: tag.color, color: inkOn(tag.color) }}
    >
      {tag.name}
    </span>
  )
}
