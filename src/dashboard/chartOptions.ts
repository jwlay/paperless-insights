import type { EChartsOption } from 'echarts'
import { NONE, OTHER, axisCap, colorSlots, isAdditive, isOrdered, isTime, type Context, type Panel, type Result } from '@/core/aggregate'
import type { Card } from '@/core/schema'
import { formatCompact, formatCount, formatMoney, formatNumber, formatPercent } from '@/lib/format'

// ECharts draws to canvas, which can't use CSS variables. Keep accent, surface and
// ink in step with index.css. The eight categorical colors are validated for color
// blindness on both surfaces; four are under 3:1 on white, which is why every
// chart also has a table.
const LIGHT = {
  categorical: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  other: '#8d979c', accent: '#3a3f9f', faint: '#cfd1ec', warning: '#d9921a', surface: '#ffffff',
  ink: '#1d2b33', secondary: '#3f4e57', muted: '#5a6972', grid: '#e3e7e8', axis: '#b7c0c4',
}
const DARK: typeof LIGHT = {
  categorical: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  other: '#7f8b91', accent: '#a3a9f5', faint: '#454b78', warning: '#e9ae45', surface: '#273034',
  ink: '#e8edee', secondary: '#c5ced1', muted: '#a3b1b7', grid: '#374348', axis: '#52616a',
}
export const paletteFor = (dark: boolean) => (dark ? DARK : LIGHT)
export type Palette = typeof LIGHT

/** Writes a value the way the card means it; `bare` where the currency is already named nearby. */
export function valueFormat(card: Card, result: Result, panel: Panel, bare = false): (value: number | null) => string {
  const total = panel.total.value ?? 0
  const plain = (v: number) =>
    result.isMoney ? formatMoney(v, bare ? null : panel.currency) : card.measure?.agg === undefined || ['count', 'filled'].includes(card.measure.agg) ? formatCount(v) : formatNumber(v)
  return (v) => (v == null ? '' : card.share && total ? formatPercent(v / total) : plain(v))
}

// Every slice has its own line below the pie, where names never get cut off.
const PIE_ROW = 22

/** A pie can't show negative parts, and averages are not parts of anything. */
export function drawnAs(card: Card, panel: Panel, ctx: Context): 'bar' | 'column' | 'line' | 'area' | 'pie' {
  const time = isTime(card.kind === 'compare' ? (card.groupBy ?? { field: card.dateField ?? 'created' }) : card.groupBy, ctx.catalog)
  const visual = card.visual ?? 'bar'
  if (visual === 'pie') {
    const possible = !time && !card.splitBy && isAdditive(card.measure ?? { agg: 'count' }) && panel.marks.every((m) => (m.value ?? 0) >= 0)
    return possible ? 'pie' : time ? 'column' : 'bar'
  }
  if ((visual === 'line' || visual === 'area') && time) return visual
  return isOrdered(card.groupBy, ctx.catalog) || time ? 'column' : 'bar'
}

export function autoHeight(card: Card, panel: Panel, ctx: Context): number {
  if (card.height) return { small: 180, medium: 280, large: 440 }[card.height]
  const shape = drawnAs(card, panel, ctx)
  if (shape === 'pie') return 200 + panel.marks.length * PIE_ROW
  if (shape !== 'bar') return 260
  const perMark = card.kind === 'compare' ? 40 : 26
  return Math.min(520, Math.max(90, panel.marks.length * perMark + (panel.segments.length ? 60 : 24)))
}

export function chartOption(card: Card, result: Result, panel: Panel, ctx: Context, dark: boolean): EChartsOption {
  const p = paletteFor(dark)
  const format = valueFormat(card, result, panel)
  const short = valueFormat(card, result, panel, true)
  const cap = card.capAxis ? axisCap(panel.marks.map((m) => m.value ?? 0)) : null
  const shape = drawnAs(card, panel, ctx)
  const horizontal = shape === 'bar'
  const { marks, segments } = panel
  const compact = (v: number) => (card.share ? format(v) : formatCompact(v))
  const base: EChartsOption = {
    animationDuration: 250,
    textStyle: { fontFamily: '"Sofia Sans Variable", sans-serif', fontSize: 13 },
    tooltip: {
      confine: true,
      backgroundColor: p.surface,
      borderColor: p.axis,
      textStyle: { color: p.ink },
      extraCssText: 'max-width: 22rem; white-space: normal;',
      valueFormatter: (v) => format(v == null ? null : Number(v)),
    },
  }
  const splitDim = card.kind === 'compare' ? { field: card.dateField ?? 'created', period: 'year' as const } : card.splitBy
  const slots = splitDim ? colorSlots(splitDim, segments, ctx) : new Map<string, number>()
  const colorOf = (key: string, from: Map<string, number>) =>
    // Two years aren't two categories: this one speaks, last one is the backdrop.
    card.kind === 'compare' ? (key === segments.at(-1)?.key ? p.accent : p.other)
    : key === OTHER || key === NONE ? p.other : p.categorical[from.get(key) ?? 0]

  if (shape === 'pie') {
    const own = colorSlots(card.groupBy!, marks, ctx)
    return {
      ...base,
      tooltip: { ...base.tooltip, trigger: 'item' },
      legend: {
        orient: 'vertical', type: card.height ? 'scroll' : 'plain', left: 0, top: 190, itemGap: 8, itemWidth: 12, itemHeight: 12, selectedMode: false,
        textStyle: { color: p.secondary, fontSize: 13, lineHeight: 14 },
        formatter: (name) => `${name}  ${format(marks.find((m) => m.label === name)?.value ?? null)}`,
      },
      series: [
        {
          type: 'pie',
          radius: [50, 84],
          center: [90, 90],
          data: marks.map((m) => ({ name: m.label, value: m.value ?? 0, itemStyle: { color: colorOf(m.key, own) } })),
          itemStyle: { borderColor: p.surface, borderWidth: 2 },
          label: { show: false },
        },
      ],
    }
  }

  const accent = card.groupBy?.field === 'missing' ? p.warning : p.accent
  const line = shape === 'line' || shape === 'area'
  const stacked = segments.length > 0 && card.kind !== 'compare' && shape !== 'line' && isAdditive(card.measure ?? { agg: 'count' })
  const drawn = horizontal ? [...marks].reverse() : marks
  const categoryAxis = {
    type: 'category' as const,
    data: drawn.map((m) => m.label),
    axisTick: { show: false },
    axisLine: { show: !horizontal, lineStyle: { color: p.axis }, onZero: true },
    axisLabel: horizontal
      ? { color: p.secondary, fontSize: 13, interval: 0, width: 150, overflow: 'truncate' as const }
      : { color: p.muted, hideOverlap: true },
  }
  const valueAxis = {
    type: 'value' as const,
    // Single bars carry their own value, so an axis would only repeat it.
    show: !horizontal || segments.length > 0,
    axisLabel: { color: p.muted, formatter: compact },
    splitLine: { lineStyle: { color: p.grid } },
    ...(cap !== null && { min: (v: { min: number }) => (v.min < -cap ? -cap : (null as unknown as number)) }),
    // Without headroom the label of the longest bar would be cut off.
    max: (v: { max: number }) => cap !== null && v.max > cap ? cap : (horizontal && !segments.length && v.max > 0 ? v.max * 1.02 : (null as unknown as number)),
  }
  const lineLook = {
    lineStyle: { width: 2 },
    symbolSize: 8,
    showSymbol: marks.length < 25,
    ...(shape === 'area' && { areaStyle: { opacity: segments.length ? 0.75 : 0.12 } }),
  }
  const series = segments.length
    ? segments.map((s) => ({
        name: s.label,
        type: line ? ('line' as const) : ('bar' as const),
        color: colorOf(s.key, slots),
        data: drawn.map((m) => m.parts.get(s.key)?.value ?? (line ? 0 : null)),
        ...(stacked && { stack: 'all' }),
        ...(line ? lineLook : { barMaxWidth: 22, itemStyle: { borderColor: p.surface, borderWidth: stacked ? 1 : 0 } }),
      }))
    : [
        {
          name: card.title ?? '',
          type: line ? ('line' as const) : ('bar' as const),
          color: accent,
          data: drawn.map((m) => ({
            value: m.value,
            itemStyle: {
              ...((m.key === OTHER || m.key === NONE) && { color: p.other }),
              borderRadius: (horizontal
                ? (m.value ?? 0) < 0 ? [3, 0, 0, 3] : [0, 3, 3, 0]
                : (m.value ?? 0) < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0]) as [number, number, number, number],
            },
            // A negative bar points left, so the room to the right of zero is free.
            ...(horizontal && { label: { position: (m.value ?? 0) < 0 ? ('insideRight' as const) : ('right' as const), ...((m.value ?? 0) < 0 && { align: 'left' as const, distance: -5 }) } }),
          })),
          ...(line
            ? lineLook
            : { barMaxWidth: horizontal ? 14 : 28, label: { show: horizontal, color: p.ink, formatter: (d: { value?: unknown }) => `${short(Number(d.value))}${cap !== null && Math.abs(Number(d.value)) > cap ? ' (cut off)' : ''}` } }),
        },
      ]

  return {
    ...base,
    tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: line ? 'line' : 'shadow' } },
    grid: {
      left: 8,
      right: horizontal && !segments.length ? (cap !== null ? 130 : 96) : 12,
      top: segments.length ? 34 : 10,
      bottom: 6,
      containLabel: true,
    },
    ...(segments.length && { legend: { type: 'scroll', top: 0, left: 0, textStyle: { color: p.secondary }, pageTextStyle: { color: p.muted }, itemWidth: 12, itemHeight: 12 } }),
    ...(horizontal ? { xAxis: valueAxis, yAxis: categoryAxis } : { xAxis: categoryAxis, yAxis: valueAxis }),
    series: series as EChartsOption['series'],
  }
}

export function calendarOption(days: Map<string, number>, dark: boolean, weekStart: number): EChartsOption {
  const p = paletteFor(dark)
  const dates = [...days.keys()].sort()
  const last = dates[dates.length - 1]
  const start = new Date(`${last}T00:00`)
  start.setDate(start.getDate() - 364)
  const first = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
  return {
    textStyle: { fontFamily: '"Sofia Sans Variable", sans-serif' },
    tooltip: { confine: true, backgroundColor: p.surface, borderColor: p.axis, textStyle: { color: p.ink } },
    visualMap: { show: false, min: 0, max: Math.max(1, ...days.values()), inRange: { color: [p.faint, p.accent] } },
    calendar: {
      top: 24, left: 36, right: 4, range: [first, last], cellSize: ['auto', 16],
      itemStyle: { borderWidth: 2, borderColor: p.surface, color: p.grid },
      dayLabel: { color: p.muted, fontSize: 11, firstDay: weekStart },
      monthLabel: { color: p.muted, fontSize: 11 },
      yearLabel: { show: false },
      splitLine: { show: false },
    },
    series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: dates.map((d) => [d, days.get(d)!]) }],
  }
}
