import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context/AppContext'
import type { Dashboard, Settings } from '@/core/schema'
import { describeChanges } from '@/core/settings'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The file on the server changed, but this browser has its own version of what it changed. */
export function SharedChange() {
  const { sharedBefore, fileSettings, own, dashboards, acceptShared, replaceSettings, updateSettings } = useApp()
  const [open, setOpen] = useState(false)
  if (!sharedBefore) return null
  const changes = describeChanges(sharedBefore, fileSettings)
  const mine = (d: Dashboard) => dashboards.find((x) => x.id === d.id) ?? dashboards.find((x) => x.name === d.name)
  const offered = (own.dashboards && fileSettings.dashboards?.filter((d) => !same(d, mine(d)) && !same(d, sharedBefore.dashboards?.find((x) => x.id === d.id)))) || []
  const takeOver = (d: Dashboard) => {
    const old = mine(d)
    updateSettings({ dashboards: old ? dashboards.map((x) => (x === old ? d : x)) : [...dashboards, d] }, `Took over “${d.name}”`)
  }
  const useAll = () => {
    const next = { ...own } as Record<string, unknown>
    for (const key of Object.keys(next) as (keyof Settings)[]) if (key !== 'version' && !same(sharedBefore[key], fileSettings[key])) delete next[key]
    replaceSettings(next as Settings, 'The shared setup is in use')
    acceptShared()
  }
  return (
    <div role="region" aria-label="Changed setup" className="border-b border-l-[3px] border-l-primary bg-card px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-64"><span className="font-semibold">The shared setup has changed.</span> This browser uses your own version of what changed.</p>
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} changes</Button>
        <Button variant="outline" onClick={acceptShared}>Keep mine</Button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          {changes.length > 0 && <ul className="list-disc pl-5">{changes.map((c) => <li key={c}>{c}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            {offered.map((d) => <Button key={d.id} variant="outline" onClick={() => takeOver(d)}>{mine(d) ? 'Replace mine with' : 'Add'} “{d.name}”</Button>)}
            <Button variant="outline" onClick={useAll}>Use everything that changed</Button>
          </div>
        </div>
      )}
    </div>
  )
}
