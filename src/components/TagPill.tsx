import type { DocumentTag } from '@/models/document'

export function TagPill({ tag }: { tag: DocumentTag }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full px-2 py-1 text-xs leading-none font-semibold"
      style={{ backgroundColor: tag.color, color: tag.textColor }}
    >
      {tag.name}
    </span>
  )
}
