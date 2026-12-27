import type { Catalog } from './catalog'
import type { Card, Clause, Condition, Dimension, Filter, Settings } from './schema'

// Inside the app, settings hold IDs, so renaming a tag breaks nothing. IDs differ
// between installations, so files hold names. This translates between the two.

interface Translate {
  field: (ref: string) => string
  /** `ref` is the field as the app knows it. */
  value: (ref: string, value: string) => string
  /** A saved view, by ID or name. */
  view: (ref: string) => string
}

function mapSettings(settings: Settings, t: Translate, resolve: (ref: string) => string): Settings {
  const condition = (c: Condition): Condition => ({
    ...c,
    field: t.field(c.field),
    ...(c.values && { values: c.values.map((v) => t.value(resolve(c.field), v)) }),
  })
  const clause = (c: Clause): Clause => ('any' in c ? { any: c.any.map(condition) } : condition(c))
  const filter = (f: Filter): Filter => f.map(clause)
  const dimension = (d: Dimension): Dimension => ({ ...d, field: t.field(d.field) })
  const keys = <T,>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [t.field(k), v]))
  const columns = (c: NonNullable<Settings['columns']>) => ({
    ...(c.visible && { visible: keys(c.visible) }),
    ...(c.order && { order: c.order.map(t.field) }),
    ...(c.widths && { widths: keys(c.widths) }),
  })
  const card = (c: Card): Card => ({
    ...c,
    ...(c.groupBy && { groupBy: dimension(c.groupBy) }),
    ...(c.splitBy && { splitBy: dimension(c.splitBy) }),
    ...(c.measure?.field && { measure: { ...c.measure, field: t.field(c.measure.field) } }),
    ...(c.filter && { filter: filter(c.filter) }),
    ...(c.view && { view: t.view(c.view) }),
    ...(c.noticeField && { noticeField: t.field(c.noticeField) }),
    ...(c.budgets && c.groupBy && { budgets: c.budgets.map((b) => ({ ...b, value: t.value(valuesOf(c.groupBy!.field), b.value) })) }),
    ...(c.dateField && { dateField: t.field(c.dateField) }),
    ...(c.sortField && { sortField: t.field(c.sortField) }),
  })
  // A tag set holds tags, whatever it is called.
  const valuesOf = (ref: string) => (ref.startsWith('set:') ? 'tags' : resolve(ref))
  const tag = (v: string) => t.value('tags', v)

  return {
    ...settings,
    ...(settings.excluded && { excluded: filter(settings.excluded) }),
    ...(settings.income && { income: filter(settings.income) }),
    ...(settings.due && { due: { ...settings.due, field: t.field(settings.due.field), ...(settings.due.unless && { unless: filter(settings.due.unless) }) } }),
    ...(settings.recurring && { recurring: settings.recurring.map((r) => ({ ...r, correspondent: t.value('correspondent', r.correspondent) })) }),
    ...(settings.linkedOnce && { linkedOnce: { ...settings.linkedOnce, field: t.field(settings.linkedOnce.field) } }),
    ...(settings.tagSets && { tagSets: settings.tagSets.map((s) => ({ ...s, tags: s.tags.map(tag) })) }),
    ...(settings.requiredMetadata && {
      requiredMetadata: settings.requiredMetadata.map((r) => ({ when: filter(r.when), fields: r.fields.map(t.field) })),
    }),
    ...(settings.hiddenTags && { hiddenTags: settings.hiddenTags.map(tag) }),
    ...(settings.columns && { columns: columns(settings.columns) }),
    ...(settings.views && {
      views: settings.views.map((v) => ({
        ...v,
        filter: filter(v.filter),
        ...(v.sort && { sort: v.sort.map((s) => ({ ...s, colId: t.field(s.colId) })) }),
        ...(v.columns && { columns: columns(v.columns) }),
      })),
    }),
    ...(settings.dashboards && {
      dashboards: settings.dashboards.map((d) => ({
        ...d,
        ...(d.filter && { filter: filter(d.filter) }),
        cards: d.cards.map(card),
      })),
    }),
  }
}

export function toPortable(settings: Settings, catalog: Catalog): Settings {
  const nameCount = new Map<string, number>()
  for (const f of catalog.fields) nameCount.set(f.label.toLowerCase(), (nameCount.get(f.label.toLowerCase()) ?? 0) + 1)
  return mapSettings(
    settings,
    {
      field: (ref) => {
        const field = catalog.byRef.get(ref)
        // Keep the ID if the name could be mistaken for another field.
        return field && ref.startsWith('cf:') && nameCount.get(field.label.toLowerCase()) === 1 && !catalog.byRef.has(field.label)
          ? field.label
          : ref
      },
      value: (ref, id) =>
        ref === 'missing' ? id : (catalog.byRef.get(ref)?.options.find((o) => o.id === id)?.label ?? id),
      view: (ref) => {
        const view = settings.views?.find((v) => v.id === ref)
        return view && settings.views!.filter((v) => v.name === view.name).length === 1 ? view.name : ref
      },
    },
    (ref) => ref,
  )
}

const ALIASES: Record<string, string> = { type: 'documentType', date: 'created', tag: 'tags' }

/** Also accepts IDs, so files and stored settings go through the same door. */
export function fromPortable(settings: Settings, catalog: Catalog): { settings: Settings; notFound: string[] } {
  const notFound = new Set<string>()
  const resolve = (name: string): string => {
    if (catalog.byRef.has(name) || name.startsWith('set:') || name === 'flow') return name
    const lower = name.toLowerCase()
    const custom = catalog.fields.find((f) => f.ref.startsWith('cf:') && f.label.toLowerCase() === lower)
    return custom?.ref ?? ALIASES[lower] ?? catalog.fields.find((f) => f.label.toLowerCase() === lower)?.ref ?? name
  }
  const result = mapSettings(
    settings,
    {
      field: (name) => {
        const ref = resolve(name)
        if (!catalog.byRef.has(ref) && !ref.startsWith('set:') && ref !== 'flow') notFound.add(`field “${name}”`)
        return ref
      },
      value: (ref, value) => {
        const field = catalog.byRef.get(ref)
        if (!field) return value
        const lower = value.toLowerCase()
        const option =
          field.options.find((o) => o.label === value) ??
          field.options.find((o) => o.label.toLowerCase() === lower) ??
          field.options.find((o) => o.id === value)
        if (!option) notFound.add(`${field.label} “${value}”`)
        return option?.id ?? value
      },
      // One that isn't in the file may be here already; importing settles that.
      view: (ref) => (settings.views?.find((v) => v.id === ref) ?? settings.views?.find((v) => v.name === ref))?.id ?? ref,
    },
    resolve,
  )
  return { settings: result, notFound: [...notFound] }
}
