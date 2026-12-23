import { AssignCode } from './WorkflowTools'
import { productLabel } from './productMatch'
import type { Start, Directory } from './libraryData'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Package,
  Factory,
  Search,
  SlidersHorizontal,
  Plus,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  ChevronLeft,
  CheckCircle2,
  Clock3,
  CircleDashed,
  XCircle,
  Layers,
  RotateCcw,
  Activity,
  Eye,
  Download,
  Palette,
} from 'lucide-react'
import {
  key,
  stages,
  recordId,
  approvedMaster,
  type RecordData,
  type Submission,
  type ProductRow,
  type SupplierBranch,
  type SupplierRow,
} from './libraryData'
import {
  isInternalDesignName,
  type User,
  type Project,
  type Command,
} from './domain'
import { date as formatPrefDate } from './metrics'
import { Inspector } from './Inspector'
import { Artwork, usePreviewHeaders, usePreviewOpen } from './ProofViewer'
import { Modal } from './ui'
import './library.css'

const date = (t: number) => (t ? formatPrefDate(t, true) : '—')

const blank = {
  query: '',
  company: '',
  brand: '',
  category: '',
  status: '',
  id: '',
}
const unique = (items: string[]) => [...new Set(items.filter(Boolean))].sort()
const active = (p: Project) => !p.closed && !p.state
const version = (s: Submission) => (s.number ? 'v.' + s.number : '')

function performance(s: SupplierRow) {
  const durations = s.projects.flatMap((p) =>
    p.signed && p.signed >= (p.received ?? p.registered)
      ? [p.signed - (p.received ?? p.registered)]
      : [],
  )
  const revisions = s.projects.reduce(
    (sum, p) =>
      sum +
      p.items.reduce((n, item) => n + Math.max(0, item.versions.length - 1), 0),
    0,
  )
  const decisions = s.projects.flatMap((p) =>
    p.items.flatMap((i) => i.versions.flatMap((v) => v.gates)),
  )
  const approved = decisions.filter((g) => g.status === 'Approved').length
  const declined = decisions.filter((g) => g.status === 'Rejected').length
  return {
    running: s.projects.filter(active).length,
    revisions,
    average: durations.length
      ? (
          durations.reduce((a, b) => a + b, 0) /
          durations.length /
          86400000
        ).toFixed(1) + 'd'
      : '—',
    approved,
    declined,
    rate:
      approved + declined
        ? Math.round((100 * approved) / (approved + declined)) + '%'
        : '—',
  }
}

function Status({ status }: { status: string }) {
  const Icon =
    status === 'Approved' || status === 'Production active'
      ? CheckCircle2
      : status === 'Declined'
        ? XCircle
        : status === 'Pending' || status === 'Allocated'
          ? CircleDashed
          : Clock3
  return (
    <span className="lib-status" data-state={status}>
      <Icon size={14} />
      {status}
    </span>
  )
}

type Inspect = (
  s: Submission,
  openFull?: boolean,
  versionOneBased?: number,
) => void

function LibraryArtwork({ submission }: { submission?: Submission }) {
  if (!submission) return null
  const { p, item } = submission
  return <Artwork project={p} proof={p.items[item]?.versions.at(-1)} />
}

function safeHttpsUrl(raw?: string) {
  if (!raw) return undefined
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

function safeFileExtension(mimeType: string) {
  const clean = mimeType.split(';')[0].trim().toLowerCase()
  const map: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
  }
  if (map[clean]) return map[clean]
  const sub = clean.split('/')[1]?.replace(/[^a-z0-9]/gi, '')
  return sub || 'bin'
}

function safeDownloadName(raw: string) {
  return (
    raw
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ') || 'master-artwork'
  )
}

function MasterArtworkNodeCard({
  row,
  inspect,
  canAccess,
}: {
  row: ProductRow
  inspect: Inspect
  canAccess: boolean
}) {
  const preview = usePreviewOpen()
  const headers = usePreviewHeaders()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const versions = row.master!.versions
  const current = approvedMaster(versions)
  const selected = current || versions[0]
  if (!selected) return null
  const {
    submission: { p, item },
    localIndex,
    versionNumber,
    signed,
  } = selected
  const proof = p.items[item]?.versions[localIndex]
  // A missing file on a revision must never serve an earlier workflow upload.
  const file =
    proof?.file || (localIndex === 0 ? p.workflow?.attachmentId : undefined)
  const externalLink =
    localIndex === 0 ? safeHttpsUrl(p.workflow?.attachmentLink) : undefined
  const label = productLabel(row) + '-V' + versionNumber
  async function download() {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/files/' + encodeURIComponent(file), {
        headers: headers(),
        signal: AbortSignal.timeout(30000),
      })
      if (!res.ok) throw Error()
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${safeDownloadName(label)}.${safeFileExtension(blob.type)}`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch {
      setError('Download failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="lib-master-card" data-state={selected.status}>
      <div className="lib-current">
        {canAccess && (file || proof?.sample) && (
          <Artwork project={p} proof={proof} zoomable={false} />
        )}
        <div className="lib-current-copy">
          <b>
            <Palette size={13} /> Master artwork
          </b>
          <strong>{row.title}</strong>
          <small>
            V{versionNumber} · {selected.status} · {date(signed || selected.at)}
            {!current && ' · No approved master yet'}
            {current && !file && !externalLink && ' · File unavailable'}
          </small>
        </div>
        {canAccess && (file || (current && externalLink)) && (
          <div className="lib-current-actions">
            {file && (
              <button
                type="button"
                onClick={() =>
                  preview({
                    project: p,
                    source: {
                      id: file,
                      name: label,
                      label,
                      thumbnail: !!proof?.thumbnail,
                      previous: false,
                    },
                  })
                }
              >
                <Eye size={15} /> Quick Preview
              </button>
            )}
            {current && file ? (
              <button
                type="button"
                className="lib-download-btn"
                disabled={busy}
                onClick={download}
              >
                <Download size={15} /> {busy ? 'Downloading…' : 'Download'}
              </button>
            ) : current && externalLink ? (
              <a
                className="lib-download-btn"
                href={externalLink}
                target="_blank"
                rel="noopener noreferrer"
                title="Opens approved master artwork link in a new tab"
              >
                <Download size={15} /> Download
              </a>
            ) : null}
          </div>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="lib-ver-strip" aria-label="Master Artwork versions">
        <span className="lib-ver-strip-label">Version history</span>
        {versions.map((v) => (
          <button
            key={
              v.submission.p.id + ':' + v.submission.item + ':' + v.localIndex
            }
            type="button"
            className="lib-ver-chip"
            data-state={v.status}
            title={date(v.at) + ' · ' + v.submission.p.title}
            onClick={() => inspect(v.submission, false, v.localIndex + 1)}
          >
            <strong>V{v.versionNumber}</strong>
            <span>{v === current ? 'Current master' : v.status}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function branchState(b: SupplierBranch) {
  if (b.outdated || b.status === 'Cancelled') return 'Inactive'
  if (b.stages.some((st) => st?.status === 'Declined')) return 'Revisions'
  if (b.stages.every((st) => st?.approved)) return 'Print ready'
  if (b.history.some((h) => active(h.p))) return 'In review'
  return b.status
}
function supplierBranches(row: ProductRow, id: string) {
  return row.branches.filter((b) => key(b.supplier) === id)
}
function ProofLine({
  row,
  branch,
  inspect,
}: {
  row: ProductRow
  branch: SupplierBranch
  inspect: Inspect
}) {
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const share = branch.sharedArtwork
  const master = share?.submission
  const pinned = row.master?.versions.find(
    (v) =>
      v.submission.p.id === master?.p.id && v.versionNumber === share?.version,
  )
  const entries = [master, ...branch.stages]
  return (
    <div className="lib-stages supplier-stages">
      {entries.map((sub, index) => {
        const idx = index
        const name = stages[idx]
        const state =
          (idx === 0 ? pinned?.status : undefined) || sub?.status || 'Pending'
        const ver = idx === 0 ? share?.version : sub?.number
        const detail = [
          name,
          ver && 'V' + ver,
          state,
          sub && date(idx === 0 && pinned ? pinned.at : sub.approved || sub.at),
        ]
          .filter(Boolean)
          .join(' · ')
        const open = (full = false) =>
          sub &&
          inspect(
            sub,
            full,
            idx === 0 && pinned ? pinned.localIndex + 1 : undefined,
          )
        return (
          <button
            type="button"
            key={name}
            className="lib-stage-card"
            title={detail}
            aria-label={detail}
            disabled={!sub}
            data-state={state}
            onClick={(e) => {
              window.clearTimeout(timer.current)
              if (e.detail === 0 || matchMedia('(pointer: coarse)').matches)
                open(e.shiftKey)
              else if (e.detail === 1)
                timer.current = window.setTimeout(() => open(), 210)
            }}
            onDoubleClick={() => {
              window.clearTimeout(timer.current)
              open(true)
            }}
          >
            <strong>
              {name} {ver ? <em>v.{ver}</em> : null}
            </strong>
            <Status status={state} />
            <small>
              {sub
                ? date(
                    idx === 0 && pinned
                      ? pinned.signed || pinned.at
                      : sub.approved || sub.at,
                  )
                : 'No submission'}
            </small>
            {sub && <ChevronRight size={15} />}
          </button>
        )
      })}
    </div>
  )
}

function HistoryList({
  history,
  inspect,
}: {
  history: Submission[]
  inspect: Inspect
}) {
  const clickTimer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])
  return (
    <details>
      <summary>Workflow history · {history.length}</summary>
      <div className="lib-past">
        {history.map((h) => (
          <button
            type="button"
            className="lib-history"
            key={h.p.id + '-' + h.item}
            onClick={(e) => {
              window.clearTimeout(clickTimer.current)
              if (e.detail === 0 || matchMedia('(pointer: coarse)').matches)
                inspect(h, e.shiftKey)
              else if (e.detail === 1)
                clickTimer.current = window.setTimeout(
                  () => inspect(h, false),
                  210,
                )
            }}
            onDoubleClick={() => {
              window.clearTimeout(clickTimer.current)
              inspect(h, true)
            }}
          >
            <span>
              {h.p.items[h.item].name} · {stages[h.stage]} {version(h)} ·{' '}
              {h.status} · {date(h.at)}
            </span>
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
    </details>
  )
}

function SupplierDetails({
  launch,
  s,
  user,
  visitProduct,
  visitSupplier,
  focusedSku,
  inspect,
}: {
  launch?: (s: Start) => void
  s: SupplierRow
  user: User
  visitProduct: (id: string) => void
  visitSupplier: (id: string, focusSkuId?: string) => void
  focusedSku?: string
  inspect: Inspect
}) {
  const [opened, setOpened] = useState<string[]>(() =>
    focusedSku ? [focusedSku] : [],
  )
  const [lastFocusedSku, setLastFocusedSku] = useState(focusedSku)
  if (focusedSku !== lastFocusedSku) {
    setLastFocusedSku(focusedSku)
    if (focusedSku && !opened.includes(focusedSku)) {
      setOpened((prev) => [...prev, focusedSku])
    }
  }
  const allOpen = s.products.every((p) => opened.includes(p.id))
  const canSeeCrossSupplier = user.role === 'Admin' || user.role === 'Marketing'

  return (
    <div className="lib-supplier">
      {s.products.length > 0 && (
        <div className="lib-line">
          <b>Linked SKUs · {s.products.length}</b>
          <button
            type="button"
            className="lib-expand"
            onClick={() =>
              setOpened(allOpen ? [] : s.products.map((p) => p.id))
            }
          >
            {allOpen ? 'Collapse timelines' : 'Expand timelines'}
          </button>
        </div>
      )}
      {s.products.map((row) => {
        const branches = row.branches.filter((b) => key(b.supplier) === s.id)
        const peerSuppliers = canSeeCrossSupplier
          ? row.branches.filter((b) => key(b.supplier) !== s.id)
          : []
        const show = opened.includes(row.id)
        const art =
          branches[0]?.sharedArtwork?.submission ||
          row.master?.primary ||
          branches[0]?.history[0]
        return (
          <div
            className="lib-linked"
            key={row.id}
            data-flow={
              branches.some((b) => branchState(b) === 'In review')
                ? 'In review'
                : ''
            }
          >
            <div className="supply-name">
              <LibraryArtwork submission={art} />
              <button
                type="button"
                className="sku-toggle"
                aria-expanded={show}
                aria-label={
                  (show ? 'Hide timeline for ' : 'View timeline for ') +
                  productLabel(row) +
                  ' · ' +
                  row.title
                }
                onClick={() =>
                  setOpened(
                    show
                      ? opened.filter((id) => id !== row.id)
                      : [...opened, row.id],
                  )
                }
              >
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {[productLabel(row), row.company, row.brand, row.category]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {branches.map((b) => (
                  <span
                    className="flow-pill"
                    data-flow={branchState(b)}
                    key={b.component}
                  >
                    {b.sharedArtwork && 'V' + b.sharedArtwork.version + ' · '}
                    {branchState(b)}
                  </span>
                ))}
                <ChevronDown size={16} />
              </button>
            </div>
            {show && (
              <>
                {branches.map((b) => (
                  <ProofLine
                    key={b.component}
                    row={row}
                    branch={b}
                    inspect={inspect}
                  />
                ))}
                {!branches.length && <small>Awaiting first submission</small>}
                <div className="lib-linked-links">
                  <button
                    className="lib-mini-link"
                    onClick={() => visitProduct(row.id)}
                  >
                    View product <ArrowUpRight size={12} />
                  </button>
                  {peerSuppliers.length > 0 && (
                    <span className="lib-peer-group">
                      <span className="lib-peer-label">Also Shared With:</span>
                      {peerSuppliers.map((peer) => (
                        <button
                          key={peer.supplier}
                          type="button"
                          className="lib-peer-link"
                          onClick={() =>
                            visitSupplier(key(peer.supplier), row.id)
                          }
                        >
                          <span>{peer.supplier}</span>
                          <ArrowUpRight size={11} />
                        </button>
                      ))}
                    </span>
                  )}
                  {branches.map((b) => (
                    <div key={b.component} className="supply-more">
                      {b.component && <small>{b.component}</small>}
                      {launch && (
                        <button
                          className="lib-launch-inline"
                          onClick={() =>
                            launch({
                              product: row,
                              supplier: s.name,
                              component: b.component,
                            })
                          }
                        >
                          <Plus size={13} /> New Workflow
                        </button>
                      )}
                      {b.history.length > 0 && (
                        <HistoryList history={b.history} inspect={inspect} />
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )
      })}
      {!s.products.length && (
        <p className="lib-empty-inline">No linked SKUs yet</p>
      )}
    </div>
  )
}

type Register = (fields: Record<string, string>) => Promise<RecordData>

function Registration({
  products,
  suppliers,
  product,
  register,
  close,
  done,
}: {
  products: ProductRow[]
  suppliers: SupplierRow[]
  product: boolean
  register: Register
  close: () => void
  done: (id: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const suggestions = useMemo<Record<string, string[]>>(
    () => ({
      company: unique(products.map((r) => r.company)),
      brand: unique(products.map((r) => r.brand)),
      category: unique(products.map((r) => r.category)),
      subcategory: unique(products.map((r) => r.subcategory)),
      pack: unique(products.map((r) => r.pack)),
      packaging: unique(products.map((r) => r.packaging)),
    }),
    [products],
  )

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >
    setBusy(true)
    try {
      done(
        recordId(
          await register({ ...fields, kind: product ? 'product' : 'supplier' }),
        ),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register')
      setBusy(false)
    }
  }

  const fields = product
    ? {
        company: 'Company',
        sku: 'SKU code',
        title: 'Product description',
        brand: 'Brand',
        category: 'Category',
        subcategory: 'Subcategory',
        variant: 'Variant (optional)',
        pack: 'Pack size',
        packaging: 'Packaging type',
      }
    : {
        name: 'Supplier name',
      }

  return (
    <Modal title={product ? 'Register SKU' : 'Register Supplier'} close={close}>
      <form className="lib-form" onSubmit={submit}>
        {Object.entries(fields).map(([k, label]) => {
          const list = suggestions[k]
          const listId = list?.length ? 'lib-suggest-' + k : undefined
          return (
            <label key={k}>
              {label}
              <input
                type="text"
                required={k !== 'variant' && k !== 'packaging'}
                name={k}
                maxLength={180}
                list={listId}
                autoComplete="off"
              />
              {listId && (
                <datalist id={listId}>
                  {list.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              )}
            </label>
          )
        })}
        {product && (
          <label>
            Supplier (optional)
            <select name="supplier">
              <option value="">None selected yet</option>
              {suppliers
                .filter((s) => !isInternalDesignName(s.name))
                .map((s) => (
                  <option key={s.id}>{s.name}</option>
                ))}
            </select>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : product ? 'Save SKU' : 'Save supplier'}
        </button>
      </form>
    </Modal>
  )
}

type Props = {
  product: boolean
  showProducts: () => void
  launch?: (s: Start) => void
  projects: Project[]
  user: User
  now: number
  directory: Directory
  demo: boolean
  register?: Register
  save: (c: Command) => Promise<Project>
}

export default function Library({
  product,
  showProducts,
  launch,
  projects,
  user,
  now,
  directory,
  demo,
  save,
  register,
}: Props) {
  const canRegister = user.role === 'Marketing' && !!register
  const { products, suppliers } = directory
  const [expanded, setExpanded] = useState<string[]>([])
  const [filters, setFilters] = useState([blank, blank])
  const [form, setForm] = useState(false)
  const [proof, setProof] = useState<{
    p: Project
    item: number
    version?: number
  }>()
  const [full, expand] = useState(false)
  const [productFocus, setProductFocus] = useState('')
  const [supplierFocus, setSupplierFocus] = useState('')
  const focus = product ? productFocus : supplierFocus
  const focusOn = product ? setProductFocus : setSupplierFocus
  const [focusSku, setFocusSku] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)

  const kpiStats = useMemo(() => {
    const activeSuppliers = suppliers.filter((s) =>
      s.projects.some(active),
    ).length
    const paths = products.flatMap((p) => p.branches)
    const pending = paths.filter((b) => branchState(b) === 'In review').length
    const ready = paths.filter((b) => branchState(b) === 'Print ready').length
    return {
      activeSuppliers,
      pending,
      ready,
    }
  }, [products, suppliers])

  const available = useMemo(
    () => (product ? products : suppliers.flatMap((s) => s.products)),
    [product, products, suppliers],
  )
  function cascade(raw: typeof blank) {
    const company = available.some((p) => p.company === raw.company)
      ? raw.company
      : ''
    const byCompany = available.filter((p) => !company || p.company === company)
    const brands = unique(byCompany.map((p) => p.brand))
    const brand = brands.includes(raw.brand) ? raw.brand : ''
    const categories = unique(
      byCompany
        .filter((p) => !brand || p.brand === brand)
        .map((p) => p.category),
    )
    return {
      values: {
        ...raw,
        company,
        brand,
        category: categories.includes(raw.category) ? raw.category : '',
      },
      brands,
      categories,
    }
  }
  const { values: f, brands, categories } = cascade(filters[product ? 0 : 1])
  const filterCount = [f.company, f.category, f.status, f.brand].filter(
    Boolean,
  ).length
  const hasAnyFilter = filterCount > 0 || !!f.query.trim()

  function update(change: Partial<typeof blank>) {
    if (product && change.id === undefined) setExpanded([])
    setFilters((prev) =>
      prev.map((old, i) =>
        i === (product ? 0 : 1)
          ? cascade({ ...old, id: product ? '' : old.id, ...change }).values
          : old,
      ),
    )
  }

  function visitProduct(id: string) {
    setExpanded([])
    setFocusSku('')
    setProductFocus(id)
    showProducts()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function visitSupplier(id: string, skuId?: string) {
    setExpanded([])
    setFocusSku(skuId || '')
    focusOn(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const search = (values: string[]) =>
    key(values.join(' ')).includes(key(f.query))

  const quick = ['In review', 'Revisions', 'Print ready', 'Inactive']
  const productScope =
    !product || focus
      ? products
      : products.filter(
          (row) =>
            (!f.company || row.company === f.company) &&
            (!f.category || row.category === f.category) &&
            (!f.brand || row.brand === f.brand) &&
            search([
              row.title,
              productLabel(row),
              row.company,
              row.brand,
              row.category,
              row.subcategory,
              row.variant || '',
              row.pack,
              row.packaging,
            ]),
        )
  const source = product
    ? productScope
    : suppliers.map((supplier) => {
        const unallocated = !supplier.products.length
        if (focus || !hasAnyFilter) return { ...supplier, unallocated }

        const visible = matching(supplier)
        // A workflow can appear in several submission histories. Count its ID once.
        const ids = new Set<string>()
        for (const sku of visible) {
          for (const journey of sku.journeys) {
            if (key(journey.supplier) !== supplier.id) continue
            for (const entry of journey.history) ids.add(entry.p.id)
          }
        }
        const projects = supplier.projects.filter((p) => ids.has(p.id))
        const last = projects.reduce(
          (latest, p) =>
            Math.max(
              latest,
              p.registered,
              ...p.items.map((i) => i.versions.at(-1)?.at || 0),
            ),
          0,
        )
        return { ...supplier, unallocated, products: visible, projects, last }
      })
  const rows = source.filter((row) => {
    if (focus) return row.id === focus
    if (row.kind === 'product') {
      return (
        !f.status ||
        (f.status === 'Item code pending'
          ? !row.sku
          : f.status === 'No artwork'
            ? !row.master
            : row.master?.versions[0]?.status === f.status)
      )
    }
    return (
      row.products.length > 0 ||
      (row.unallocated &&
        (!f.status || f.status === 'No active workflows') &&
        !f.company &&
        !f.brand &&
        !f.category &&
        search([row.name]))
    )
  })

  function matching(row: SupplierRow) {
    return row.products
      .filter((p) => {
        if (quick.includes(f.status))
          return supplierBranches(p, row.id).some(
            (b) => branchState(b) === f.status,
          )
        if (!f.status) return true
        const running = p.journeys.some(
          (j) =>
            key(j.supplier) === row.id && j.history.some((h) => active(h.p)),
        )
        return f.status === 'Active workflows' ? running : !running
      })
      .filter(
        (p) =>
          (!f.company || p.company === f.company) &&
          (!f.brand || p.brand === f.brand) &&
          (!f.category || p.category === f.category) &&
          search([
            row.name,
            productLabel(p),
            p.title,
            p.brand,
            p.company,
            p.category,
          ]),
      )
  }

  function filter(
    field: 'company' | 'brand' | 'category' | 'status',
    label: string,
    values: string[],
  ) {
    return (
      <select
        aria-label={label}
        value={f[field]}
        onChange={(e) => update({ [field]: e.target.value })}
      >
        <option value="">{label}</option>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    )
  }

  function inspect(s: Submission, openFull = false, versionOneBased?: number) {
    expand(openFull)
    setProof({ p: s.p, item: s.item, version: versionOneBased })
  }

  const live = projects.find((p) => p.id === proof?.p.id)
  return (
    <div className="lib" data-directory={product ? 'products' : 'suppliers'}>
      <div className="lib-head">
        <div className="lib-head-title">
          <h2>{product ? 'Products' : 'Suppliers'}</h2>
          <p>
            {product
              ? 'Master artwork and version history'
              : 'Linked products and proof history'}
          </p>
        </div>
        <div className="lib-head-right">
          {product && products.some((r) => !r.sku) && (
            <button
              className="wf-pending"
              aria-pressed={f.status === 'Item code pending'}
              onClick={() => {
                focusOn('')
                update({
                  status:
                    f.status === 'Item code pending' ? '' : 'Item code pending',
                })
              }}
            >
              Item code pending · {products.filter((r) => !r.sku).length}
            </button>
          )}
          {canRegister && (
            <button
              type="button"
              className="primary"
              onClick={() => setForm(true)}
            >
              <Plus size={16} />
              Register {product ? 'SKU' : 'Supplier'}
            </button>
          )}
        </div>
      </div>

      {!focus && (
        <div className="lib-kpis" role="group" aria-label="Library summary">
          {product ? (
            <>
              {(['', 'Approved', 'In review', 'Declined'] as const).map(
                (status, i) => {
                  const Icon = [Package, CheckCircle2, Clock3, XCircle][i]
                  return (
                    <button
                      key={status}
                      type="button"
                      className="lib-kpi"
                      data-tone={
                        ['accent', 'approved', 'pending', 'declined'][i]
                      }
                      aria-pressed={f.status === status}
                      onClick={() =>
                        update({ status: f.status === status ? '' : status })
                      }
                    >
                      <span className="lib-kpi-top">
                        <span className="lib-kpi-label">
                          {status || 'Total SKUs'}
                        </span>
                        <i className="lib-kpi-icon" aria-hidden="true">
                          <Icon size={15} />
                        </i>
                      </span>
                      <span className="lib-kpi-bottom">
                        <span className="lib-kpi-val">
                          {
                            productScope.filter(
                              (r) =>
                                !status ||
                                r.master?.versions[0]?.status === status,
                            ).length
                          }
                        </span>
                      </span>
                    </button>
                  )
                },
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="lib-kpi"
                data-tone="accent"
                aria-pressed={!f.status}
                onClick={() => update({ status: '' })}
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Suppliers</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Factory size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{suppliers.length}</span>
                  <small className="lib-kpi-sub">In directory</small>
                </span>
              </button>
              <button
                type="button"
                className="lib-kpi"
                data-tone="approved"
                aria-pressed={f.status === 'Active workflows'}
                onClick={() =>
                  update({
                    status:
                      f.status === 'Active workflows' ? '' : 'Active workflows',
                  })
                }
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Active suppliers</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Activity size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">
                    {kpiStats.activeSuppliers}
                  </span>
                  <small className="lib-kpi-sub">With live jobs</small>
                </span>
              </button>
              {(['In review', 'Print ready'] as const).map((state, i) => (
                <button
                  key={state}
                  className="lib-kpi"
                  data-tone={i ? 'info' : 'pending'}
                  aria-pressed={f.status === state}
                  onClick={() =>
                    update({ status: f.status === state ? '' : state })
                  }
                >
                  <span className="lib-kpi-top">
                    <span className="lib-kpi-label">
                      {i ? 'Print ready' : 'Pending proofs'}
                    </span>
                    <i className="lib-kpi-icon">
                      {i ? <Layers size={15} /> : <Clock3 size={15} />}
                    </i>
                  </span>
                  <span className="lib-kpi-bottom">
                    <span className="lib-kpi-val">
                      {i ? kpiStats.ready : kpiStats.pending}
                    </span>
                    <small className="lib-kpi-sub">
                      {i ? 'All proofs approved' : 'Open proof lines'}
                    </small>
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {focus ? (
        <button type="button" className="lib-back" onClick={() => focusOn('')}>
          <ChevronLeft size={16} />
          Back to {product ? 'products' : 'suppliers'}
        </button>
      ) : (
        <div className="lib-tools" data-open={filtersOpen}>
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search library"
              placeholder={
                product
                  ? 'Search SKU, product or brand'
                  : 'Search supplier or SKU'
              }
              value={f.query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="lib-filter-toggle"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal size={15} /> Filters
            {filterCount > 0 && ' · ' + filterCount}
          </button>
          {filter(
            'status',
            product ? 'All SKUs' : 'All suppliers',
            product
              ? [
                  'Item code pending',
                  'Approved',
                  'In review',
                  'Declined',
                  'Awaiting upload',
                  'Sign-off',
                  'No artwork',
                ]
              : ['Active workflows', 'No active workflows', ...quick],
          )}
          {filter(
            'company',
            'All companies',
            unique(available.map((r) => r.company)),
          )}
          {filter('brand', 'All brands', brands)}
          {filter('category', 'All categories', categories)}
          <button
            type="button"
            className="lib-reset"
            data-active={hasAnyFilter}
            onClick={() => update(blank)}
          >
            <RotateCcw size={14} />
            Reset
          </button>
        </div>
      )}

      {!product && !focus && (
        <div className="supply-tabs">
          {['', ...quick].map((state) => (
            <button
              key={state}
              aria-pressed={f.status === state}
              onClick={() => update({ status: state })}
            >
              {state || 'All'}
            </button>
          ))}
        </div>
      )}
      <section
        className="lib-panel"
        data-suppliers={!product}
        key={String(product)}
      >
        <div className="lib-caption">
          <h3>{product ? 'Product register' : 'Supplier directory'}</h3>
          <span className="lib-caption-count">{rows.length}</span>
          {!focus && rows.length > 1 && (
            <button
              type="button"
              className="lib-expand"
              onClick={() => {
                update({ id: '' })
                setExpanded(
                  expanded.length ? [] : rows.slice(0, 25).map((r) => r.id),
                )
              }}
            >
              {expanded.length
                ? 'Collapse all'
                : rows.length > 25
                  ? 'Expand first 25'
                  : 'Expand all'}
            </button>
          )}
          <small>
            {demo ? 'Sample library' : 'Library'} ·{' '}
            {product
              ? 'Master artwork & version history'
              : 'Printing vendors & approval rates'}
          </small>
        </div>

        <div className="lib-scroll">
          <div className="lib-cols lib-labels">
            {(product
              ? [
                  'SKU / Brand',
                  'Product description',
                  'Packaging',
                  'Latest',
                  'Status',
                ]
              : ['Supplier', 'Linked SKUs', 'Active workflows', 'Approval rate']
            ).map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>

          {rows.map((row) => {
            const open = focus
              ? focus === row.id
              : expanded.includes(row.id) || f.id === row.id
            const stats = row.kind === 'supplier' ? performance(row) : null
            const latest =
              row.kind === 'product' ? row.master?.versions[0] : undefined
            return (
              <article key={row.id} className="lib-row" data-open={open}>
                {latest && user.role !== 'Guest' && (
                  <LibraryArtwork submission={latest.submission} />
                )}
                <button
                  type="button"
                  className="lib-cols lib-summary"
                  aria-expanded={open}
                  onClick={() => {
                    focusOn('')
                    if (expanded.length)
                      setExpanded(
                        expanded.includes(row.id)
                          ? expanded.filter((id) => id !== row.id)
                          : [...expanded, row.id],
                      )
                    else update({ id: open ? '' : row.id })
                  }}
                >
                  {row.kind === 'product' ? (
                    <>
                      <span className="lib-sku-cell">
                        <strong className={row.sku ? undefined : 'wf-pending'}>
                          {productLabel(row)}
                        </strong>
                        <em className="lib-brand-tag">
                          {row.brand || 'Unbranded'}
                        </em>
                      </span>
                      <span>
                        <b className="lib-subject">{row.title}</b>
                        <small>
                          {[
                            row.company,
                            row.category,
                            row.subcategory,
                            row.variant,
                            row.pack,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </span>
                      <span className="lib-pack-cell">
                        <span className="lib-pack-name">
                          <Package size={14} />
                          {row.packaging || '—'}
                        </span>
                      </span>
                      <span>
                        {latest ? (
                          <>
                            V{latest.versionNumber}
                            <small>{date(latest.at)}</small>
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                      <span className="lib-supplier-cell">
                        {latest ? (
                          <Status status={latest.status} />
                        ) : (
                          'No artwork yet'
                        )}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="lib-supplier-title">
                        <Factory size={16} />
                        <span>
                          <b className="lib-subject">{row.name}</b>
                          {open && (
                            <small className="supplier-metrics">
                              {stats!.average} avg. to sign-off ·{' '}
                              {stats!.revisions} revisions
                            </small>
                          )}
                        </span>
                      </span>
                      <span className="lib-pack-name">
                        <Layers size={14} />
                        {row.products.length}{' '}
                        {row.products.length === 1 ? 'SKU' : 'SKUs'}
                      </span>
                      <span
                        className="lib-active-count"
                        data-active={stats!.running > 0}
                      >
                        {stats!.running} active
                      </span>
                      <span
                        className="lib-rate"
                        data-empty={stats!.rate === '—'}
                      >
                        {stats!.rate}
                        <span className="lib-mobile-rate"> approval</span>
                        <small>Last sent {date(row.last)}</small>
                      </span>
                    </>
                  )}
                  <ChevronDown size={16} />
                </button>
                {open && (
                  <div className="lib-body">
                    {canRegister &&
                      row.kind === 'product' &&
                      !row.sku &&
                      row.productId && <AssignCode id={row.productId} />}
                    {row.kind === 'product' ? (
                      row.master ? (
                        <MasterArtworkNodeCard
                          row={row}
                          inspect={inspect}
                          canAccess={true}
                        />
                      ) : (
                        <p className="lib-empty-inline">
                          No master artwork yet
                          {launch && (
                            <button
                              type="button"
                              className="lib-launch-inline"
                              onClick={() =>
                                launch({
                                  product: row,
                                  supplier: '',
                                  component: '',
                                })
                              }
                            >
                              <Plus size={13} />
                              New Workflow
                            </button>
                          )}
                        </p>
                      )
                    ) : (
                      <SupplierDetails
                        launch={launch}
                        user={user}
                        s={row}
                        visitProduct={visitProduct}
                        visitSupplier={visitSupplier}
                        focusedSku={focusSku}
                        inspect={inspect}
                      />
                    )}
                  </div>
                )}
              </article>
            )
          })}

          {!rows.length && (
            <div className="lib-none">
              <span>No matching records</span>
              <button
                type="button"
                onClick={() => {
                  focusOn('')
                  update(blank)
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>

      {canRegister && form && (
        <Registration
          products={products}
          product={product}
          suppliers={suppliers}
          register={register}
          close={() => setForm(false)}
          done={(id) => {
            setForm(false)
            focusOn(product ? id : id.slice('supplier:'.length))
          }}
        />
      )}

      {proof && (
        <Inspector
          key={`${proof.p.id}-${proof.item}-${proof.version || 'latest'}`}
          p={live || proof.p}
          projects={projects}
          suppliers={suppliers
            .filter((s) => !isInternalDesignName(s.name))
            .map((s) => s.name)}
          visit={(id) => {
            const target = projects.find((row) => row.id === id)
            if (target) setProof({ p: target, item: 0 })
          }}
          initialProof={{ item: proof.item, version: proof.version }}
          user={live ? user : { ...user, role: 'Admin' }}
          now={now}
          full={full}
          expand={() => expand(true)}
          close={() => setProof(undefined)}
          save={async (c) => {
            const updated = await save(c)
            if (c.kind === 'create') setProof({ p: updated, item: 0 })
          }}
        />
      )}
    </div>
  )
}
