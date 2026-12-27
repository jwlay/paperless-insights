import { useEffect, useRef, useState } from 'react'
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?worker'
import { Thumbnail } from '@/components/Thumbnail'
import { getConnection, request } from '@/lib/connection'

// Drawn here rather than by the browser, because phones show only the first page
// of an embedded PDF or none at all.
GlobalWorkerOptions.workerPort = new PdfWorker()
const FILES = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : '/pdfjs/'

function Page({ pdf, number, ratio, label }: { pdf: PDFDocumentProxy; number: number; ratio: number; label: string }) {
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [shape, setShape] = useState(ratio)

  // Drawn once it comes near the screen, and again when its width changes.
  useEffect(() => {
    const element = frame.current!
    let near = false
    const measure = () => near && element.clientWidth && setWidth(element.clientWidth)
    const seen = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting
      measure()
    }, { rootMargin: '600px' })
    const sized = new ResizeObserver(measure)
    seen.observe(element)
    sized.observe(element)
    return () => {
      seen.disconnect()
      sized.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!width) return
    let stopped = false
    let stop = () => {}
    void pdf.getPage(number).then((page) => {
      if (stopped || !canvas.current) return
      const plain = page.getViewport({ scale: 1 })
      setShape(plain.width / plain.height)
      const viewport = page.getViewport({ scale: (width / plain.width) * Math.min(2, window.devicePixelRatio || 1) })
      canvas.current.width = viewport.width
      canvas.current.height = viewport.height
      const task = page.render({ canvas: canvas.current, viewport })
      stop = () => task.cancel()
      return task.promise
    }).catch((cause) => {
      if (!stopped) console.error(`Could not draw page ${number}:`, cause)
    })
    return () => {
      stopped = true
      stop()
    }
  }, [pdf, number, width])

  return (
    <div ref={frame} className="w-full border bg-white" style={{ aspectRatio: shape }}>
      <canvas ref={canvas} role="img" aria-label={label} className="size-full" />
    </div>
  )
}

/** Every page of a document, one below the other. */
export function Pages({ id }: { id: number }) {
  const [state, setState] = useState<{ pdf?: PDFDocumentProxy; ratio?: number; image?: string; failed?: string }>({})

  useEffect(() => {
    const connection = getConnection()
    if (!connection) return
    const controller = new AbortController()
    let url: string | undefined
    let task: ReturnType<typeof getDocument> | undefined
    const load = async () => {
      const response = await request(connection, `/api/documents/${id}/preview/`, { signal: controller.signal, headers: { Accept: '*/*' } })
      const type = response.headers.get('content-type') ?? ''
      if (type.startsWith('image/')) {
        url = URL.createObjectURL(await response.blob())
        if (!controller.signal.aborted) setState({ image: url })
        return
      }
      // Anything else, such as an e-mail, is not opened inside this app.
      if (!type.startsWith('application/pdf')) return setState({ failed: 'Only the first page can be shown here. Open the document in Paperless to see all of it.' })
      const data = await response.arrayBuffer()
      if (controller.signal.aborted) return
      task = getDocument({
        data, cMapUrl: `${FILES}cmaps/`, cMapPacked: true, standardFontDataUrl: `${FILES}standard_fonts/`, wasmUrl: `${FILES}wasm/`, iccUrl: `${FILES}iccs/`,
      })
      const pdf = await task.promise
      const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 })
      if (!controller.signal.aborted) setState({ pdf, ratio: width / height })
    }
    load().catch((cause) => {
      if (controller.signal.aborted) return
      console.error('Could not show the pages:', cause)
      setState({ failed: 'The pages could not be loaded, so this is only the first one. Open the document in Paperless to see all of it.' })
    })
    return () => {
      controller.abort()
      void task?.destroy()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])

  if (state.image) return <img src={state.image} alt="The document" className="w-full border bg-white" />
  if (state.pdf) {
    const count = state.pdf.numPages
    return (
      <div className="space-y-2">
        {Array.from({ length: count }, (_, i) => <Page key={i} pdf={state.pdf!} number={i + 1} ratio={state.ratio!} label={`Page ${i + 1} of ${count}`} />)}
      </div>
    )
  }
  return (
    <>
      {state.failed && <p className="mb-2 text-sm">{state.failed}</p>}
      {/* The first page is there at once, the others follow. */}
      <Thumbnail id={id} />
    </>
  )
}
