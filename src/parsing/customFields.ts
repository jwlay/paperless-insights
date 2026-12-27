import type { CustomField } from '@/api/types'

export interface SelectOption {
  id: string
  label: string
}

export interface CustomFieldDef {
  id: number
  name: string
  dataType: string
  selectOptions: SelectOption[]
  defaultCurrency?: string | null
}

export function toCustomFieldDefs(fields: CustomField[]): CustomFieldDef[] {
  return fields.map((f) => ({
    id: f.id,
    name: f.name,
    dataType: f.data_type,
    // Values refer to an option by its id, or by position in older versions.
    selectOptions: (f.extra_data?.select_options ?? []).map((option, index) =>
      option && typeof option === 'object'
        ? { id: String(option.id), label: option.label }
        : { id: String(index), label: option ?? '' },
    ),
    defaultCurrency: f.extra_data?.default_currency || null,
  }))
}

export function isNumericDataType(dataType: string): boolean {
  return dataType === 'monetary' || dataType === 'integer' || dataType === 'float'
}

export interface ParsedCustomFieldValue {
  fieldId: number
  fieldName: string
  dataType: string
  /** Whether the field is attached to this document at all, filled in or not. */
  assigned?: boolean
  /** The stored value as text; for dates this is the sortable ISO form. */
  raw: string | null
  /** Human-readable rendering, e.g. "USD 25.11" for monetary, "Yes" for boolean. */
  display: string | null
  /** Usable for sum/average aggregation — set for monetary/integer/float, null otherwise. */
  numericValue: number | null
  /** Only set for monetary values. */
  currency: string | null
  /** IDs of linked documents. */
  links?: number[]
}

// "USD25.11", or a bare "25.11" that uses the field's default currency.
const MONETARY_PATTERN = /^([A-Z]{3})?(-?\d+(?:\.\d+)?)$/

export function parseCustomFieldValue(def: CustomFieldDef, raw: unknown): ParsedCustomFieldValue {
  const empty = {
    fieldId: def.id,
    fieldName: def.name,
    dataType: def.dataType,
    raw: null,
    numericValue: null,
    currency: null,
  }
  if (raw == null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
    return { ...empty, display: null }
  }
  // Values arrive typed (true, 42, [12, 15]) or as strings, depending on version.
  const text = String(raw).trim()
  const base = { ...empty, raw: text }

  switch (def.dataType) {
    case 'monetary': {
      const match = MONETARY_PATTERN.exec(text)
      if (!match) return { ...base, display: text }
      const currency = match[1] ?? def.defaultCurrency ?? null
      return {
        ...base,
        display: currency ? `${currency} ${match[2]}` : match[2],
        numericValue: Number(match[2]),
        currency,
      }
    }
    case 'integer':
    case 'float': {
      const num = Number(text)
      return { ...base, display: text, numericValue: Number.isFinite(num) ? num : null }
    }
    case 'boolean':
      return { ...base, display: text.toLowerCase() === 'true' ? 'Yes' : 'No' }
    case 'select':
      return { ...base, display: def.selectOptions.find((o) => o.id === text)?.label ?? text }
    case 'date':
      return { ...base, display: text }
    case 'documentlink':
      return Array.isArray(raw)
        ? { ...base, display: raw.map((id) => `#${id}`).join(', '), links: raw.map(Number) }
        : { ...base, display: text }
    default:
      return { ...base, display: text }
  }
}
