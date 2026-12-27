import { useRef, useState } from 'react'
import { FilterBuilder } from '@/components/FilterBuilder'
import { ViewsMenu } from '@/components/ViewsMenu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context/AppContext'

/** What both tabs are limited to, always in sight. */
export function FilterBar() {
  const { all, url, setUrl, setFilter } = useApp()
  const [text, setText] = useState(url.search)
  const [known, setKnown] = useState(url.search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Changed from elsewhere: a view, the back button, "Clear filters".
  if (known !== url.search) {
    setKnown(url.search)
    setText(url.search)
  }
  return (
    <div role="search" className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-6">
      <Input
        type="search"
        aria-label="Search documents"
        placeholder="Search documents"
        value={text}
        onChange={(e) => {
          const search = e.target.value
          setText(search)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setUrl({ search }, true), 150)
        }}
        className="w-full bg-card sm:w-72"
      />
      <ViewsMenu />
      <FilterBuilder filter={url.filter} docs={all} onChange={setFilter} />
    </div>
  )
}
