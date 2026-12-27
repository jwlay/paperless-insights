import { useEffect, useState } from 'react'
import { SEARCH_ID } from '@/components/FilterBar'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const KEYS = [
  ['/', 'Search'],
  ['↑ ↓', 'Move through the table; an open document follows'],
  ['Enter', 'Open the document'],
  ['← →', 'Previous and next document, inside an open one'],
  ['o', 'Open the document in Paperless'],
  ['Esc', 'Close the document or list'],
  ['?', 'Show these shortcuts'],
]

export function Shortcuts() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === '/' && !document.querySelector('[role=dialog][data-state=open]')) {
        e.preventDefault()
        document.getElementById(SEARCH_ID)?.focus()
      } else if (e.key === 'o') {
        // The one on top, if a list lies over the page.
        ;[...document.querySelectorAll<HTMLAnchorElement>('a[data-open-paperless]')].at(-1)?.click()
      } else if (e.key === '?') setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-lg">Keyboard shortcuts</DialogTitle>
          <DialogDescription>They work whenever you are not typing.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
          {KEYS.map(([key, what]) => <div key={key} className="contents"><dt><kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans">{key}</kbd></dt><dd>{what}</dd></div>)}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
