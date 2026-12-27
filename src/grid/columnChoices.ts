const STORAGE_KEY = 'paperless-insights:columns'

/** Columns someone explicitly showed (true) or hid (false); the rest follow the data. */
export type ColumnChoices = Record<string, boolean>

export function getColumnChoices(): ColumnChoices {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as ColumnChoices) ?? {}
  } catch {
    return {}
  }
}

export function saveColumnChoices(choices: ColumnChoices) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(choices))
}
