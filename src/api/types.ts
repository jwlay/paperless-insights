export interface PaginatedResponse<T> {
  count: number
  next: string | null
  results: T[]
}

/** Only these are requested; the full record includes the whole OCR text. */
export const DOCUMENT_FIELDS = [
  'id', 'title', 'correspondent', 'document_type', 'storage_path', 'tags', 'created',
  'created_date', 'added', 'modified', 'original_file_name', 'page_count', 'custom_fields',
] as const

export interface PaperlessDocument {
  id: number
  title: string
  correspondent: number | null
  document_type: number | null
  storage_path: number | null
  tags: number[]
  created: string | null
  /** Older versions only: `created` was a timestamp then. */
  created_date?: string | null
  added: string | null
  modified: string | null
  original_file_name: string | null
  page_count?: number | null
  custom_fields: { field: number; value: unknown }[]
}

export interface NamedObject {
  id: number
  name: string
}

export interface Tag extends NamedObject {
  color: string
  text_color: string
  is_inbox_tag: boolean
}

export interface CustomField extends NamedObject {
  data_type: string
  extra_data?: {
    /** Plain strings before Paperless 2.14, {id, label} objects since. */
    select_options?: (string | { id: string; label: string } | null)[]
    default_currency?: string | null
  } | null
}
