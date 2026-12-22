import { AssignCode } from './WorkflowTools'
import { productLabel } from './productMatch'
import type { Start, Directory } from './libraryData'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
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
  GitBranch,
  Share2,
  Palette,
  RefreshCw,
} from 'lucide-react'
import {
  key,
  stages,
  recordId,
  type MasterArtworkVersion,
  type RecordData,
  type Submission,
  type ProductRow,
  type SupplierBranch,
  type SupplierRow,
} from './libraryData'
import {
  INTERNAL_DESIGN_OWNER,
  isInternalDesignName,
  type User,
  type Project,
  type Command,
} from './domain'
import { date as formatPrefDate } from './metrics'
import { Inspector } from './Inspector'
import { Handoff } from './Handoff'
import { Artwork } from './ProofViewer'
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
const names = (r: ProductRow) =>
  unique(
    (r.branches.length
      ? r.branches.map((b) => b.supplier)
      : r.journeys.map((j) => j.supplier)
    ).filter((s) => s && !isInternalDesignName(s)),
  )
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

function stageStates(row: ProductRow) {
  const firstBranch = row.branches[0]
  return [
    { name: stages[0], state: row.master?.status || 'Pending' },
    { name: stages[1], state: firstBranch?.stages[0]?.status || 'Pending' },
    { name: stages[2], state: firstBranch?.stages[1]?.status || 'Pending' },
    { name: stages[3], state: firstBranch?.stages[2]?.status || 'Pending' },
  ]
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

function MasterArtworkNodeCard({
  row,
  canShare,
  canLaunch,
  inspect,
  onShare,
  onLaunch,
}: {
  row: ProductRow
  canShare: boolean
  canLaunch: boolean
  inspect: Inspect
  onShare: (p: Project, prefillSupplier?: string) => void
  onLaunch: () => void
}) {
  const clickTimer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])

  const master = row.master
  const primary = master?.primary
  const canClickShare = Boolean(canShare && primary?.p.signed && primary.p.workflow?.workflowType === 'artwork')
  const latestVer = master?.versions[0]

  return (
    <div className="lib-tree-root">
      <div className="lib-master-card" data-state={master?.status || 'Pending'}>
        <div className="lib-master-top">
          <div className="lib-master-id">
            <span className="lib-node-kicker">
              <Palette size={13} />
              <span>Master Artwork</span>
            </span>
            <strong className="lib-master-owner">
              {INTERNAL_DESIGN_OWNER} (Internal)
            </strong>
            <small className="lib-master-meta">
              {master
                ? [
                    `v.${master.latestVersion}`,
                    master.intendedSupplier && !row.branches.length
                      ? `Intended: ${master.intendedSupplier}`
                      : '',
                    primary?.approved
                      ? `Signed ${date(primary.approved)}`
                      : primary?.at
                        ? `Started ${date(primary.at)}`
                        : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'No Master Artwork initiated yet'}
            </small>
          </div>

          <div className="lib-master-actions">
            {master ? <Status status={master.status} /> : null}
            {canClickShare && primary && (
              <button
                type="button"
                className="lib-share-btn"
                onClick={() => onShare(primary.p, master?.intendedSupplier)}
              >
                <Share2 size={13} />
                <span>+ Share with Supplier</span>
              </button>
            )}
            {!master && canLaunch && (
              <button
                type="button"
                className="lib-share-btn"
                onClick={onLaunch}
              >
                <Plus size={13} />
                <span>New Artwork</span>
              </button>
            )}
          </div>
        </div>

        {master && primary && (
          <div className="lib-master-body">
            <div className="lib-master-inspect">
              <LibraryArtwork submission={primary} />
              <button
                type="button"
                className="lib-master-inspect-btn"
                onClick={(e) => {
                  const targetVer = latestVer ? latestVer.localIndex + 1 : undefined
                  window.clearTimeout(clickTimer.current)
                  if (e.detail === 0 || matchMedia('(pointer: coarse)').matches)
                    inspect(primary, e.shiftKey, targetVer)
                  else if (e.detail === 1)
                    clickTimer.current = window.setTimeout(
                      () => inspect(primary, false, targetVer),
                      210,
                    )
                }}
                onDoubleClick={() => {
                  const targetVer = latestVer ? latestVer.localIndex + 1 : undefined
                  window.clearTimeout(clickTimer.current)
                  inspect(primary, true, targetVer)
                }}
              >
                <div className="lib-master-inspect-copy">
                  <strong>
                    {primary.p.workflow?.artworkSubtype === 'Modify'
                      ? 'Artwork revision / Master'
                      : 'Centralized Master Artwork'}
                    {' · v.'}
                    {master.latestVersion}
                  </strong>
                  <small>
                    Click to view artwork, approvals &amp; comments · Double-click
                    to expand
                  </small>
                </div>
                <ChevronRight size={15} />
              </button>
            </div>

            {master.versions.length > 1 && (
              <div className="lib-ver-strip" aria-label="Master Artwork versions">
                <span className="lib-ver-strip-label">Version history:</span>
                {master.versions.map((v: MasterArtworkVersion) => (
                  <button
                    key={`${v.submission.p.id}-${v.localIndex}-${v.versionNumber}`}
                    type="button"
                    className="lib-ver-chip"
                    data-state={v.status}
                    title={`Open v.${v.versionNumber} (${v.status})`}
                    onClick={() => inspect(v.submission, false, v.localIndex + 1)}
                  >
                    <strong>v.{v.versionNumber}</strong>
                    <span>{v.status}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {row.branches.length > 0 && (
        <div className="lib-tree-stem" aria-hidden="true" />
      )}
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
            <strong>{name} {ver ? <em>v.{ver}</em> : null}</strong>
            <Status status={state} />
            <small>{sub ? date(idx === 0 && pinned ? pinned.signed || pinned.at : sub.approved || sub.at) : 'No submission'}</small>
            {sub && <ChevronRight size={15} />}
          </button>
        )
      })}
    </div>
  )
}

function SupplierBranchNode({
  branch,
  row,
  defaultOpen,
  canShare,
  launch,
  inspect,
  visit,
  onShare,
}: {
  branch: SupplierBranch
  row: ProductRow
  defaultOpen: boolean
  canShare: boolean
  launch?: () => void
  inspect: Inspect
  visit?: (id: string) => void
  onShare?: (p: Project, prefillSupplier: string) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const clickTimer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])

  const proofStageLabels = [stages[1], stages[2], stages[3]] as const
  const masterLatest = row.master?.latestSignedVersion || 0
  const canUpdateBranch = Boolean(
    canShare && branch.outdated && row.master?.primary?.p.signed && onShare,
  )

  return (
    <section className="lib-journey lib-branch-card">
      <div className="lib-line lib-branch-head">
        {visit ? (
          <button
            type="button"
            className="lib-link-btn"
            onClick={() => visit(key(branch.supplier))}
          >
            <Factory size={14} />
            <span className="lib-subject">{branch.supplier}</span>
            <ArrowUpRight size={14} />
          </button>
        ) : (
          <span className="lib-subject-wrap">
            <Factory size={14} />
            <span className="lib-subject">{branch.supplier}</span>
          </span>
        )}

        {branch.sharedArtwork && (
          <button
            type="button"
            className="lib-shared-ver-tag"
            title={`Inspect Master Artwork v.${branch.sharedArtwork.version} shared with ${branch.supplier}`}
            onClick={() => {
              const targetSub =
                branch.sharedArtwork?.submission || row.master?.primary
              if (!targetSub) return
              const matchVer = row.master?.versions.find(
                (v) =>
                  v.submission.p.id === targetSub.p.id &&
                  v.versionNumber === branch.sharedArtwork?.version,
              )
              inspect(
                targetSub,
                false,
                matchVer ? matchVer.localIndex + 1 : undefined,
              )
            }}
          >
            Artwork v.{branch.sharedArtwork.version}
          </button>
        )}

        {canUpdateBranch && row.master?.primary && (
          <button
            type="button"
            className="lib-update-tag"
            onClick={() => onShare!(row.master!.primary!.p, branch.supplier)}
          >
            <RefreshCw size={12} />
            <span>Share v.{masterLatest} update</span>
          </button>
        )}

        {branch.component && <small>{branch.component}</small>}

        {launch && (
          <button
            type="button"
            className="lib-launch-inline"
            onClick={launch}
          >
            <Plus size={13} />
            New Workflow
          </button>
        )}

        <Status status={branch.status} />

        <button
          type="button"
          className="lib-branch-collapse"
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${branch.supplier} proof workflow`}
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown size={15} />
        </button>
      </div>

      {open && (
        <>
          <div className="lib-stages lib-stages-3">
            {proofStageLabels.map((name, i) => {
              const s = branch.stages[i]
              const prev = branch.history.find(
                (h) => h.stage === i + 1 && h.approved,
              )
              return (
                <button
                  type="button"
                  className="lib-stage-card"
                  disabled={!s}
                  key={name}
                  data-state={s?.status || 'Pending'}
                  onClick={(e) => {
                    if (!s) return
                    window.clearTimeout(clickTimer.current)
                    if (
                      e.detail === 0 ||
                      matchMedia('(pointer: coarse)').matches
                    )
                      inspect(s, e.shiftKey)
                    else if (e.detail === 1)
                      clickTimer.current = window.setTimeout(
                        () => inspect(s, false),
                        210,
                      )
                  }}
                  onDoubleClick={() => {
                    if (!s) return
                    window.clearTimeout(clickTimer.current)
                    inspect(s, true)
                  }}
                >
                  <strong>
                    {name} {s && <em>{version(s)}</em>}
                  </strong>
                  <Status status={s?.status || 'Pending'} />
                  <small>
                    {s?.approved
                      ? date(s.approved)
                      : prev
                        ? 'Last approved ' + version(prev)
                        : s
                          ? date(s.at)
                          : 'No submission'}
                  </small>
                  {s && <ChevronRight size={15} />}
                </button>
              )
            })}
          </div>
          {branch.history.length > branch.stages.filter(Boolean).length && (
            <HistoryList history={branch.history} inspect={inspect} />
          )}
        </>
      )}
    </section>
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
  const allOpen = s.products.every(p => opened.includes(p.id))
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
                aria-label={(show ? 'Hide timeline for ' : 'View timeline for ') + productLabel(row) + ' · ' + row.title}
                onClick={() => setOpened(show
                  ? opened.filter((id) => id !== row.id)
                  : [...opened, row.id])}
              >
                <span>
                  <strong>{row.title}</strong>
                  <small>{[productLabel(row), row.company, row.brand, row.category].filter(Boolean).join(' · ')}</small>
                </span>
                {branches.map(b => (
                  <span className="flow-pill" data-flow={branchState(b)} key={b.component}>
                    {b.sharedArtwork && 'V' + b.sharedArtwork.version + ' · '}
                    {branchState(b)}
                  </span>
                ))}
                <ChevronDown size={16} />
              </button>
            </div>
            {show && (
              <>
              {branches.map(b => <ProofLine key={b.component} row={row} branch={b} inspect={inspect}/>)}
              {!branches.length && <small>Awaiting first submission</small>}
              <div className="lib-linked-links">
                <button className="lib-mini-link" onClick={() => visitProduct(row.id)}>
                  View product <ArrowUpRight size={12}/>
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
  const isMarketing = user.role === 'Marketing'
  const { products, suppliers } = directory
  const [expanded, setExpanded] = useState<string[]>([])
  const [product, setProduct] = useState(true)
  const [filters, setFilters] = useState([blank, blank])
  const [form, setForm] = useState(false)
  const [proof, setProof] = useState<{
    p: Project
    item: number
    version?: number
  }>()
  const [shareState, setShareState] = useState<{
    p: Project
    supplier?: string
  } | null>(null)
  const [full, expand] = useState(false)
  const [focus, focusOn] = useState('')
  const [focusSku, setFocusSku] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)

  const hasActiveWorkflow = (r: ProductRow) =>
    Boolean(r.master && active(r.master.primary!.p)) ||
    r.branches.some((b) => b.history.some((h) => active(h.p))) ||
    r.journeys.some((j) => j.history.some((h) => active(h.p)))

  const kpiStats = useMemo(() => {
    const withApprovals = products.filter((r) => r.last > 0).length
    const multiSupplier = products.filter((r) => names(r).length > 1).length
    const activeProducts = products.filter(hasActiveWorkflow).length
    const activeSuppliers = suppliers.filter((s) =>
      s.projects.some(active),
    ).length
    const paths = products.flatMap((p) => p.branches)
    const pending = paths.filter((b) => branchState(b) === 'In review').length
    const ready = paths.filter((b) => branchState(b) === 'Print ready').length
    return {
      withApprovals,
      multiSupplier,
      activeProducts,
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

  function toggle(value: boolean) {
    focusOn('')
    setFocusSku('')
    setExpanded([])
    setFiltersOpen(false)
    setProduct(value)
  }

  function visit(id: string) {
    setExpanded([])
    setFocusSku('')
    setProduct(!product)
    focusOn(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function visitProduct(id: string) {
    setExpanded([])
    setFocusSku('')
    setProduct(true)
    focusOn(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function visitSupplier(id: string, skuId?: string) {
    setExpanded([])
    setFocusSku(skuId || '')
    setProduct(false)
    focusOn(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const search = (values: string[]) =>
    key(values.join(' ')).includes(key(f.query))

  const quick = ['In review', 'Revisions', 'Print ready', 'Inactive']
  const source = product ? products : suppliers.map((supplier) => {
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
      (latest, p) => Math.max(latest, p.registered, ...p.items.map(i => i.versions.at(-1)?.at || 0)),
      0,
    )
    return { ...supplier, unallocated, products: visible, projects, last }
  })
  const rows = source.filter((row) => {
    if (focus) return row.id === focus
    if (row.kind === 'product') {
      return (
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
          ...names(row),
        ]) &&
        (!f.status ||
          (f.status === 'Item code pending'
            ? !row.sku
            : f.status === 'With approvals'
              ? row.last > 0
              : f.status === 'Multiple suppliers'
                ? names(row).length > 1
                : f.status === 'Active workflows'
                  ? hasActiveWorkflow(row)
                  : !row.master && !row.journeys.some((j) => j.history.length)))
      )
    }
    return (
      (row.products.length > 0 ||
        (row.unallocated &&
          (!f.status || f.status === 'No active workflows') &&
          !f.company &&
          !f.brand &&
          !f.category &&
          search([row.name])))
    )
  })

  function matching(row: SupplierRow) {
    return row.products
      .filter(
        (p) => {
          if (quick.includes(f.status))
            return supplierBranches(p, row.id).some(b => branchState(b) === f.status)
          if (!f.status) return true
          const running = p.journeys.some(j => key(j.supplier) === row.id && j.history.some(h => active(h.p)))
          return f.status === 'Active workflows' ? running : !running
        },
      )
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
  const liveShare = shareState
    ? projects.find((p) => p.id === shareState.p.id) || shareState.p
    : null

  return (
    <div className="lib" data-directory={product ? "products" : "suppliers"}>
      <div className="lib-head">
        <div className="lib-head-title">
          <h2>Library</h2>
          <p>Products, suppliers and approval history</p>
        </div>
        <div
          className="lib-toggle"
          data-products={product}
          role="group"
          aria-label="Library view"
        >
          <button
            type="button"
            aria-pressed={product}
            onClick={() => toggle(true)}
          >
            {product && (
              <motion.i
                className="lib-toggle-pill"
                layoutId="lib-toggle-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              />
            )}
            <Package size={16} />
            <span>Products</span>
          </button>
          <button
            type="button"
            aria-pressed={!product}
            onClick={() => toggle(false)}
          >
            {!product && (
              <motion.i
                className="lib-toggle-pill"
                layoutId="lib-toggle-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              />
            )}
            <Factory size={16} />
            <span>Suppliers</span>
          </button>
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
              <button
                type="button"
                className="lib-kpi"
                data-tone="accent"
                aria-pressed={!f.status}
                onClick={() => update({ status: '' })}
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Total SKUs</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Package size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{products.length}</span>
                  <small className="lib-kpi-sub">Registered</small>
                </span>
              </button>
              <button
                type="button"
                className="lib-kpi"
                data-tone="approved"
                aria-pressed={f.status === 'With approvals'}
                onClick={() =>
                  update({
                    status:
                      f.status === 'With approvals' ? '' : 'With approvals',
                  })
                }
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">With approvals</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <CheckCircle2 size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.withApprovals}</span>
                  <small className="lib-kpi-sub">
                    {products.length
                      ? Math.round(
                          (100 * kpiStats.withApprovals) / products.length,
                        ) + '% of catalog'
                      : 'None yet'}
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="lib-kpi"
                data-tone="info"
                aria-pressed={f.status === 'Multiple suppliers'}
                onClick={() =>
                  update({
                    status:
                      f.status === 'Multiple suppliers'
                        ? ''
                        : 'Multiple suppliers',
                  })
                }
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Multiple suppliers</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <GitBranch size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.multiSupplier}</span>
                  <small className="lib-kpi-sub">2+ vendors</small>
                </span>
              </button>
              <button
                type="button"
                className="lib-kpi"
                data-tone="pending"
                aria-pressed={f.status === 'Active workflows'}
                onClick={() =>
                  update({
                    status:
                      f.status === 'Active workflows' ? '' : 'Active workflows',
                  })
                }
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Active workflows</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Activity size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.activeProducts}</span>
                  <small className="lib-kpi-sub">In progress</small>
                </span>
              </button>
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
                  ? 'Search SKU, product or supplier'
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
                  'With approvals',
                  'Multiple suppliers',
                  'Active workflows',
                  'No workflows',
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
              ? 'Master Artwork & connected suppliers'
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
                  'Last approved',
                  'Owner / Suppliers',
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
            const dots = row.kind === 'product' ? stageStates(row) : null
            const vendorNames = row.kind === 'product' ? names(row) : []
            const primaryLabel =
              row.kind === 'product'
                ? vendorNames[0] ||
                  (row.master ? INTERNAL_DESIGN_OWNER : 'No workflow yet')
                : ''
            return (
              <article key={row.id} className="lib-row" data-open={open}>
                {row.kind === 'product' && (
                  <LibraryArtwork
                    submission={
                      row.master?.primary || row.journeys[0]?.history[0]
                    }
                  />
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
                        <span
                          className="lib-mini-dots"
                          aria-label={dots!
                            .map((d) => `${d.name}: ${d.state}`)
                            .join(', ')}
                        >
                          {dots!.map((d) => (
                            <i
                              key={d.name}
                              className="lib-mini-dot"
                              data-state={d.state}
                              title={`${d.name}: ${d.state}`}
                            />
                          ))}
                        </span>
                      </span>
                      <span data-label="Last approved · ">
                        {date(row.last)}
                      </span>
                      <span className="lib-supplier-cell">
                        {primaryLabel}
                        {vendorNames.length > 1 && (
                          <em className="lib-extra">
                            +{vendorNames.length - 1}
                          </em>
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
                        {row.products.length} {row.products.length === 1 ? 'SKU' : 'SKUs'}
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
                      row.master || row.branches.length > 0 ? (
                        <div className="lib-node-tree">
                          <MasterArtworkNodeCard
                            row={row}
                            canShare={isMarketing}
                            canLaunch={Boolean(launch && isMarketing)}
                            inspect={inspect}
                            onShare={(p, prefill) =>
                              setShareState({ p, supplier: prefill })
                            }
                            onLaunch={() =>
                              launch?.({
                                product: row,
                                supplier: '',
                                component: '',
                              })
                            }
                          />

                          {row.branches.length > 0 && (
                            <div
                              className="lib-branches"
                              data-multi={row.branches.length > 1}
                            >
                              {row.branches.map((branch) => (
                                <SupplierBranchNode
                                  key={`${branch.supplier}-${branch.component}`}
                                  branch={branch}
                                  row={row}
                                  defaultOpen={row.branches.length <= 3}
                                  canShare={isMarketing}
                                  inspect={inspect}
                                  visit={visit}
                                  onShare={(p, sup) =>
                                    setShareState({ p, supplier: sup })
                                  }
                                  launch={
                                    launch
                                      ? () =>
                                          launch({
                                            product: row,
                                            supplier: branch.supplier,
                                            component: branch.component,
                                          })
                                      : undefined
                                  }
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="lib-empty-inline">
                          No Master Artwork or supplier workflow linked yet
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

      {liveShare && (
        <Modal
          title="Share Master Artwork with Supplier"
          close={() => setShareState(null)}
        >
          <Handoff
            key={liveShare.id + '-' + (shareState?.supplier || '')}
            p={liveShare}
            suppliers={suppliers
              .filter((s) => !isInternalDesignName(s.name))
              .map((s) => s.name)}
            initialOpen
            initialSupplier={shareState?.supplier}
            save={async (c) => {
              await save(c)
            }}
            onDone={() => setShareState(null)}
            onCancel={() => setShareState(null)}
          />
        </Modal>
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
