import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export function RenameDialog({ name, onRename, onClose }: { name: string; onRename: (name: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(name)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-lg">Rename</DialogTitle>
          <DialogDescription className="sr-only">Choose a new name</DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) onRename(value.trim()) }}>
          <Input aria-label="Name" className="bg-card" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button type="submit" disabled={!value.trim()}>Rename</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
