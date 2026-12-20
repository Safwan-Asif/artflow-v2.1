import {
  getDocument,
  GlobalWorkerOptions,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker

export async function pdfPage(
  blob: Blob,
  pageNumber = 1,
  side = 1800,
): Promise<{ blob: Blob; pageCount: number; page: number }> {
  const base = new URL(
    import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : '/pdf-assets/',
    location.origin,
  ).href
  const job = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    maxImageSize: 32000000,
    cMapUrl: base + 'cmaps/',
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
    iccUrl: base + 'iccs/',
  })
  try {
    const pdf = await job.promise
    const pageCount = pdf.numPages
    const safePage = Math.min(Math.max(1, pageNumber), pageCount)
    const page = await pdf.getPage(safePage)
    const view = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({
      scale: side / Math.max(view.width, view.height),
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    const rendered = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PDF render failed'))),
        'image/jpeg',
        0.94,
      ),
    )
    return { blob: rendered, pageCount, page: safePage }
  } finally {
    await job.destroy()
  }
}

export async function firstPage(blob: Blob, side: number) {
  return (await pdfPage(blob, 1, side)).blob
}
