import { useMemo, useState } from 'react'
import { DocumentDetails, StepButtons, useStepKeys } from '@/components/DocumentPanel'
import { DocumentList } from '@/components/DocumentList'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context/AppContext'
import { entryTotal } from '@/core/totals'
import { formatCount } from '@/lib/format'

const PAGE = 100

/** The documents behind a number. Closing it leaves every filter as it was. */
export function DrillDialog() {
  const { drill, setDrill, selected, select } = useApp()
  const onKeyDown = useStepKeys()
  const [shown, setShown] = useState(PAGE)
  const entries = useMemo(
    () => [...(drill?.entries ?? [])].sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || (b.doc.createdDate ?? '').localeCompare(a.doc.createdDate ?? '')),
    [drill],
  )
  return (
    <Dialog
      open={drill !== null}
      onOpenChange={(open) => {
        if (open) return
        select(null)
        setDrill(null)
        setShown(PAGE)
      }}
    >
      {drill && selected && (
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl" onKeyDown={onKeyDown}>
          <DialogHeader>
            <div className="flex items-center gap-1 pr-8">
              <Button variant="outline" className="mr-auto" onClick={() => select(null)}>
                Back to the list
              </Button>
              <StepButtons />
            </div>
            <DialogTitle className="text-lg">{selected.title}</DialogTitle>
            <DialogDescription className="sr-only">Document details</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <DocumentDetails doc={selected} onFilter={() => { select(null); setDrill(null) }} />
          </div>
        </DialogContent>
      )}
      {drill && !selected && (
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="pr-8 text-lg">{drill.title}</DialogTitle>
            <DialogDescription className="text-base text-foreground">
              {formatCount(entries.length)} {entries.length === 1 ? 'document' : 'documents'}
              {drill.format && <strong className="ml-3 tabular-nums">{drill.format(drill.total ?? entryTotal(entries))}</strong>}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <DocumentList entries={entries} limit={shown} format={drill.format} />
            {entries.length > shown && (
              <Button variant="outline" className="mt-3" onClick={() => setShown((n) => n + PAGE)}>
                Show more
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
