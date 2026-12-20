import type { Source } from './previewData'

type ImageFile = { blob: Blob; pdf: boolean }
async function load(
  id: string,
  side: number,
  headers: () => Record<string, string>,
): Promise<ImageFile> {
  const res = await fetch('/api/files/' + encodeURIComponent(id), {
    headers: headers(),
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw Error('Attachment unavailable')
  const blob = await res.blob()
  if (blob.type === 'application/pdf') {
    const { firstPage } = await import('./pdfPreview')
    return { blob: await firstPage(blob, side), pdf: true }
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type))
    throw Error('No visual preview')
  const img = await createImageBitmap(blob)
  try {
    if (side <= 400 && Math.max(img.width, img.height) > side) {
      const scale = side / Math.max(img.width, img.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      const small = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', 0.92),
      )
      if (small) return { blob: small, pdf: false }
    }
    return { blob, pdf: false }
  } finally {
    img.close()
  }
}

// Keep a bounded, session-local cache and limit concurrent PDF workers.
export function previewCache(headers: () => Record<string, string>) {
  const cache = new Map<string, Promise<ImageFile>>()
  const queue: Array<() => void> = []
  let busy = 0
  async function fetchPreview(s: Source, full: boolean) {
    if (!full && busy >= 2)
      await new Promise<void>((resolve) => queue.push(resolve))
    if (!full) busy++
    try {
      if (!full && s.thumbnail) {
        try {
          return await load(s.id + '-thumb', 320, headers)
        } catch {
          /* Older proofs can lack a saved thumbnail. */
        }
      }
      return await load(s.id, full ? 3200 : 400, headers)
    } finally {
      if (!full) {
        busy--
        queue.shift()?.()
      }
    }
  }
  return (s: Source, full = false) => {
    if (full) return fetchPreview(s, true)
    const found = cache.get(s.id)
    if (found) return found
    const next = fetchPreview(s, false)
    cache.set(s.id, next)
    next.catch(() => cache.delete(s.id))
    if (cache.size > 48) cache.delete(cache.keys().next().value!)
    return next
  }
}
