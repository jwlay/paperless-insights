type Obj = Record<string, unknown>
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const listWithIds = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.every((i) => isObject(i) && typeof i.id === 'string')

/**
 * Applies the step from `base` to `next` on top of `current`, which someone else
 * (another tab) may have changed meanwhile. Only what the step changed is
 * touched; where both changed the same thing, the step wins.
 */
export function rebase<T>(base: T, current: T, next: T): T {
  if (same(base, next)) return current
  if (same(base, current)) return next
  if (listWithIds(next) && listWithIds(current) && (base === undefined || listWithIds(base))) {
    const old: { id: string }[] = listWithIds(base) ? base : []
    const before = new Map(old.map((i) => [i.id, i]))
    const theirs = new Map(current.map((i) => [i.id, i]))
    const ours = new Set(next.map((i) => i.id))
    // Order is taken from whoever changed it.
    if (old.map((i) => i.id).join() === next.map((i) => i.id).join()) {
      return current.map((other) => {
        const item = next.find((i) => i.id === other.id)
        return item ? rebase(before.get(other.id), other, item) : other
      }) as T
    }
    return [
      ...next.flatMap((item) => {
        const was = before.get(item.id)
        const other = theirs.get(item.id)
        if (other) return [rebase(was, other, item)]
        // Removed elsewhere; stays gone unless it was changed here.
        return was && same(was, item) ? [] : [item]
      }),
      ...current.filter((i) => !ours.has(i.id) && !before.has(i.id)),
    ] as T
  }
  if (isObject(next) && isObject(current) && (base === undefined || isObject(base))) {
    const result: Obj = {}
    for (const key of new Set([...Object.keys(current), ...Object.keys(next)])) {
      const value = rebase((base as Obj | undefined)?.[key], current[key], next[key])
      if (value !== undefined) result[key] = value
    }
    return result as T
  }
  return next
}
