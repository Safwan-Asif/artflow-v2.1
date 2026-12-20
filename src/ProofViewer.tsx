import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Link2, ZoomIn, ZoomOut } from 'lucide-react'
import type { Project, Proof } from './domain'
import { Modal, Badge } from './ui'
import { SamplePack, samplePack } from './SamplePack'
import { ArtworkSlot } from './Botanical'
import { previewSources, type Source } from './previewData'
import { previewCache } from './previewFiles'
import './previews.css'

type Cache = ReturnType<typeof previewCache>
type Preview = {
  project: Project
  source?: Source
  url?: string
  pdf?: boolean
}
const PreviewContext = createContext<{
  projects: Map<string, Project>
  headers: () => Record<string, string>
  load: Cache
  open: (v: Preview) => void
} | null>(null)
export function usePreviewHeaders() {
  return useContext(PreviewContext)!.headers
}
export function usePreviewOpen() {
  return useContext(PreviewContext)!.open
}
export function PreviewProvider({
  projects,
  headers,
  children,
}: {
  projects: Project[]
  headers: () => Record<string, string>
  children: ReactNode
}) {
  const [preview, open] = useState<Preview>()
  const load = useMemo(() => previewCache(headers), [headers])
  const context = useMemo(
    () => ({
      projects: new Map(projects.map((p) => [p.id, p])),
      headers,
      load,
      open,
    }),
    [projects, headers, load],
  )
  return (
    <PreviewContext.Provider value={context}>
      {children}
      {preview &&
        createPortal(
          <ProofViewer
            preview={preview}
            load={load}
            close={() => open(undefined)}
          />,
          document.body,
        )}
    </PreviewContext.Provider>
  )
}

function useUrl(blob?: Blob) {
  const [url, set] = useState<string>()
  useEffect(() => {
    if (!blob) {
      set(undefined)
      return
    }
    const address = URL.createObjectURL(blob)
    set(address)
    return () => URL.revokeObjectURL(address)
  }, [blob])
  return url
}
type Visual = { source: Source; blob: Blob; pdf: boolean }
export function Artwork({
  project,
  proof,
  hero = false,
  zoomable = true,
}: {
  project: Project
  proof?: Proof
  hero?: boolean
  zoomable?: boolean
}) {
  const context = useContext(PreviewContext)!
  const sources = previewSources(project, proof, context.projects)
  const signature = JSON.stringify(sources)
  return (
    <Thumbnail
      key={signature}
      project={project}
      proof={proof}
      hero={hero}
      zoomable={zoomable}
      signature={signature}
    />
  )
}
function Thumbnail({
  project,
  proof,
  hero,
  zoomable,
  signature,
}: {
  project: Project
  proof?: Proof
  hero: boolean
  zoomable: boolean
  signature: string
}) {
  const { load, open } = useContext(PreviewContext)!
  const sources = useMemo(() => JSON.parse(signature) as Source[], [signature])
  const ref = useRef<HTMLDivElement>(null)
  const [result, set] = useState<Visual | null>()
  const url = useUrl(result?.blob)
  useEffect(() => {
    if (!sources.length) return
    let cancelled = false
    async function resolve() {
      for (const source of sources) {
        if (cancelled) return
        try {
          const image = await load(source)
          if (!cancelled) set({ source, ...image })
          return
        } catch {
          /* Skip audio, missing files and unreadable documents. */
        }
      }
      if (!cancelled) set(null)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect()
          void resolve()
        }
      },
      { rootMargin: '160px' },
    )
    observer.observe(ref.current!)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [load, sources])
  const sample = !sources.length && samplePack(project, proof)
  const linked = project.workflow?.attachmentLink?.startsWith('https://')
  const count = sources.filter((s) => !s.previous).length
  const ready = !!(sample || url)
  const label = result?.source.previous
    ? 'Previous artwork'
    : result?.pdf
      ? 'PDF · page 1'
      : 'Artwork'
  return (
    <>
      <div ref={ref} className={hero ? 'art hero' : 'art'} data-visual={ready}>
        {sample ? (
          <SamplePack project={project} />
        ) : url ? (
          <img src={url} alt={label + ' · ' + project.title} />
        ) : sources.length && result !== null ? (
          <span className="art-wait" aria-label="Loading artwork" />
        ) : (
          <div
            className={'art-slot ' + project.category}
            title={
              sources.length
                ? 'Preview unavailable'
                : 'Artwork not yet attached'
            }
          >
            <ArtworkSlot />
            <Badge name={project.category} />
          </div>
        )}
        {zoomable && ready && (
          <button
            className="art-open"
            type="button"
            aria-label={'Preview ' + project.title}
            title={label + ' · Zoom'}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              open({ project, source: result?.source, url, pdf: result?.pdf })
            }}
          />
        )}
        {count > 1 && <span className="art-count">+{count - 1}</span>}
        {linked && (
          <a
            className="art-link"
            href={project.workflow?.attachmentLink}
            target="_blank"
            rel="noreferrer"
            aria-label="Open external proof"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <Link2 />
          </a>
        )}
        {result?.source.previous && (
          <span className="art-prior" title="Previous artwork">
            Prev
          </span>
        )}
      </div>
      {hero && zoomable && ready && (
        <div className="proofTools">
          <button
            type="button"
            onClick={() =>
              open({ project, source: result?.source, url, pdf: result?.pdf })
            }
          >
            <ZoomIn size={15} />
            Zoom
          </button>
          {result?.source.previous && <small>Previous artwork</small>}
        </div>
      )}
    </>
  )
}

function ProofViewer({
  preview,
  load,
  close,
}: {
  preview: Preview
  load: Cache
  close: () => void
}) {
  const { project, source } = preview
  const [zoom, setZoom] = useState(100)
  const [large, setLarge] = useState<Blob>()
  const [failed, fail] = useState(false)
  const url = useUrl(large)
  useEffect(() => {
    if (!source) return
    let active = true
    load(source, true)
      .then((file) => {
        if (active) setLarge(file.blob)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [source, load])
  const adjust = (n: number) => setZoom(Math.min(400, Math.max(100, n)))
  return (
    <Modal variant="proofViewer" title="Artwork preview" close={close}>
      <div className="preview-caption">
        <strong>{project.title}</strong>
        <small>
          {source?.previous ? 'Previous artwork · ' : ''}
          {source?.name}
          {preview.pdf ? ' · Page 1' : ''}
          {failed ? ' · Full resolution unavailable' : ''}
        </small>
        {source && (
          <a
            href={'/api/files/' + encodeURIComponent(source.id)}
            target="_blank"
            rel="noreferrer"
          >
            Open original ↗
          </a>
        )}
      </div>
      <div
        className="viewport"
        onDoubleClick={() => adjust(zoom === 100 ? 200 : 100)}
      >
        <div
          className="proofCanvas"
          style={{ width: zoom + '%', height: zoom + '%' }}
        >
          {source ? (
            <img
              src={url || preview.url}
              alt={project.title}
              draggable={false}
            />
          ) : (
            <SamplePack project={project} />
          )}
        </div>
      </div>
      <div className="preview-scale">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom === 100}
          onClick={() => adjust(zoom - 25)}
        >
          <ZoomOut size={18} />
        </button>
        <input
          aria-label="Zoom level"
          type="range"
          min="100"
          max="400"
          step="10"
          value={zoom}
          onChange={(e) => adjust(+e.target.value)}
        />
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom === 400}
          onClick={() => adjust(zoom + 25)}
        >
          <ZoomIn size={18} />
        </button>
        <button type="button" title="Reset zoom" onClick={() => adjust(100)}>
          {zoom}%
        </button>
      </div>
    </Modal>
  )
}
