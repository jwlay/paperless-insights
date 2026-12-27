import { useRef, useState } from 'react'
import { FilterBuilder } from '@/components/FilterBuilder'
import { ViewsMenu } from '@/components/ViewsMenu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context/AppContext'
import { formatCount } from '@/lib/format'

export const SEARCH_ID = 'search'
const link = 'min-h-6 font-semibold text-primary hover:underline'

/** What the search did beyond comparing metadata, and what more it could do. */
function SearchNote() {
  const { url, setUrl, textSearch } = useApp()
  const { more, pending, failed, meant } = textSearch
  if (!url.search.trim()) return null
  const notes = [
    ...(meant.size
      ? [<span key="meant">Nothing contains {[...meant.keys()].map((w) => `“${w}”`).join(', ')}, so this shows {[...new Set([...meant.values()].flat())].map((w) => `“${w}”`).join(', ')}.</span>]
      : []),
    ...(more > 0 ? [<button key="more" type="button" className={link} onClick={() => setUrl({ inText: true })}>{formatCount(more)} more in the text of documents</button>] : []),
    ...(url.inText
      ? [<span key="text">Searching the text of documents too. <button type="button" className={link} onClick={() => setUrl({ inText: undefined })}>Only titles and metadata</button></span>]
      : []),
    ...(pending ? [<span key="pending" className="text-muted-foreground">Searching the text of documents…</span>] : []),
    ...(failed ? [<span key="failed">The text of documents could not be searched, so there may be more matches.</span>] : []),
  ]
  // Always there, so that screen readers notice when something appears in it.
  return <p role="status" className="order-last flex basis-full flex-wrap items-center gap-x-4 text-sm empty:hidden">{notes}</p>
}

/** What both tabs are limited to, always in sight. */
export function FilterBar() {
  const { all, url, setUrl, setFilter, clearFilters } = useApp()
  const [text, setText] = useState(url.search)
  const [known, setKnown] = useState(url.search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Changed from elsewhere: a view, the back button, "Clear filters".
  if (known !== url.search) {
    setKnown(url.search)
    setText(url.search)
  }
  return (
    <div role="search" className="sticky top-0 z-20 flex flex-wrap items-center gap-2 bg-background px-4 py-2 sm:px-6">
      <Input
        id={SEARCH_ID}
        type="search"
        aria-label="Search documents"
        placeholder="Search documents"
        value={text}
        onChange={(e) => {
          const search = e.target.value
          setText(search)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setUrl({ search, ...(!search && { inText: undefined }) }, true), 150)
        }}
        className="w-auto min-w-0 flex-1 bg-card sm:w-72 sm:flex-none"
      />
      <ViewsMenu />
      <FilterBuilder slim filter={url.filter} docs={all} onChange={setFilter} />
      {(url.filter.length > 0 || url.search !== '') && (
        <button type="button" onClick={clearFilters} className={`${link} text-sm`}>Clear filters</button>
      )}
      <SearchNote />
    </div>
  )
}

/** Nothing found: what was looked for, and the next thing to try. */
export function NothingFound() {
  const { url, setUrl, clearFilters, textSearch, all } = useApp()
  const search = url.search.trim()
  return (
    <div className="space-y-2 bg-card p-6">
      <p className="text-base font-semibold">
        {all.length === 0 ? 'There are no documents in Paperless yet.' : search ? `Nothing found for “${search}”${url.filter.length ? ' among the filtered documents' : ''}` : 'No documents match these filters'}
      </p>
      {search && (
        <p>
          {url.inText && !textSearch.failed ? 'Searched titles, senders, tags, dates, amounts, all other fields and the text of documents.' : 'Searched titles, senders, tags, dates, amounts and all other fields.'}
          {!url.inText && !textSearch.pending && !textSearch.failed && textSearch.more === 0 && search.length > 2 && ' The text of documents doesn’t contain it either.'}
        </p>
      )}
      <p className="flex flex-wrap gap-x-4">
        {textSearch.more > 0 && <button type="button" className={link} onClick={() => setUrl({ inText: true })}>Show {formatCount(textSearch.more)} with it in their text</button>}
        {url.filter.length > 0 && search && <button type="button" className={link} onClick={() => setUrl({ filter: [], view: undefined })}>Search all documents</button>}
        {(url.filter.length > 0 || search) && <button type="button" className={link} onClick={clearFilters}>Clear filters</button>}
      </p>
    </div>
  )
}
