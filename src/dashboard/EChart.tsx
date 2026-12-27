import { useEffect, useRef } from 'react'
import { BarChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts'
import { CalendarComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { init, use as register, type ECharts } from 'echarts/core'
import { LabelLayout } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'

// Only the parts the cards use, which is about half of the library.
register([BarChart, HeatmapChart, LineChart, PieChart, CalendarComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent, LabelLayout, CanvasRenderer])

export interface ChartHandle {
  png: () => string
}

export function EChart({ option, label, height, onPick, onReady }: {
  option: EChartsOption
  label: string
  height: number
  onPick?: (at: { index: number; series: number; date?: string }) => void
  onReady?: (handle: ChartHandle | null) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const pickRef = useRef(onPick)
  const readyRef = useRef(onReady)
  useEffect(() => {
    pickRef.current = onPick
    readyRef.current = onReady
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const chart = init(container)
    chartRef.current = chart
    chart.on('click', (e) => {
      const value = e.value
      pickRef.current?.({
        index: e.dataIndex,
        series: e.seriesIndex ?? 0,
        date: Array.isArray(value) ? String(value[0]) : undefined,
      })
    })
    readyRef.current?.({
      png: () => chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: getComputedStyle(container).getPropertyValue('--card') || '#fff' }),
    })
    // Observes the element rather than the window: the document panel and tab
    // switches change its size too. Zero size means the tab is hidden.
    const observer = new ResizeObserver(() => {
      if (container.clientWidth > 0) chart.resize()
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      readyRef.current?.(null)
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    let current = true
    const draw = () => current && chartRef.current?.setOption(option, true)
    draw()
    // Labels are measured when drawn, so measure again once the font is there.
    if (!document.fonts.check('13px "Sofia Sans Variable"')) void document.fonts.load('13px "Sofia Sans Variable"').then(draw)
    return () => {
      current = false
    }
  }, [option])

  return <div ref={containerRef} style={{ height }} role="img" aria-label={label} />
}
