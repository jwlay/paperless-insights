// Validated palette (light + dark) — see the dataviz skill's palette.md.
// ECharts renders to canvas, which can't inherit CSS variables the way the
// rest of the app (shadcn/Tailwind, AG Grid) does, so light/dark values are
// picked explicitly in JS based on the OS color scheme (see lib/theme.ts).
// Keep accent, warning, surface and ink in step with index.css.
//
// Only the first 3 categorical slots are used for any all-pairs-visible
// context (e.g. a pie chart), per the "past three, fold to Other" rule.
export interface ChartPalette {
  categorical: readonly [string, string, string]
  categoricalOther: string
  accent: string
  accentFaint: string
  warning: string
  surface: string
  ink: {
    primary: string
    secondary: string
    muted: string
    gridline: string
    axis: string
  }
}

const LIGHT: ChartPalette = {
  categorical: ['#2a78d6', '#eb6834', '#1baf7a'],
  categoricalOther: '#898781',
  accent: '#3a3f9f',
  accentFaint: '#cfd1ec',
  warning: '#d9921a',
  surface: '#ffffff',
  ink: {
    primary: '#1d2b33',
    secondary: '#3f4e57',
    muted: '#5a6972',
    gridline: '#e3e7e8',
    axis: '#b7c0c4',
  },
}

const DARK: ChartPalette = {
  categorical: ['#3987e5', '#d95926', '#199e70'],
  categoricalOther: '#898781',
  accent: '#a3a9f5',
  accentFaint: '#454b78',
  warning: '#e9ae45',
  surface: '#273034',
  ink: {
    primary: '#e8edee',
    secondary: '#c5ced1',
    muted: '#9babb1',
    gridline: '#374348',
    axis: '#52616a',
  },
}

export function getPalette(isDark: boolean): ChartPalette {
  return isDark ? DARK : LIGHT
}
