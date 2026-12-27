import { useEffect, useState } from 'react'
import { getConnection, request } from '@/lib/connection'
import { cn } from '@/lib/utils'

/** First page of a document. Decorative: the title is always next to it. */
export function Thumbnail({ id, className }: { id: number; className?: string }) {
  const connection = getConnection()
  const path = `/api/documents/${id}/thumb/`
  // An <img> can't send a token, so without the proxy the image is fetched.
  const needsFetch = connection?.token != null
  const [blobUrl, setBlobUrl] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const current = getConnection()
    if (!needsFetch || !current) return
    const controller = new AbortController()
    let url: string | undefined
    request(current, path, { signal: controller.signal, headers: { Accept: 'image/*' } })
      .then((res) => res.blob())
      .then((blob) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setBlobUrl(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [needsFetch, path])

  const src = needsFetch ? blobUrl : path
  return (
    <div className={cn('aspect-[1/1.414] w-full overflow-hidden border bg-white', className)}>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover object-top" />
      ) : (
        failed && <p className="p-3 text-sm text-neutral-600">No preview</p>
      )}
    </div>
  )
}
