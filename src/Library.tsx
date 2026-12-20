import {AssignCode} from './WorkflowTools'
import {productLabel} from './productMatch'
import type { Start, Directory } from './libraryData'
import { useMemo, useState, type FormEvent } from 'react'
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
} from 'lucide-react'
import {
  key,
  stages,
  recordId,
  type RecordData,
  type Submission,
  type ProductRow,
  type SupplierRow,
  type Journey,
} from './libraryData'
import { type User, type Project, type Command } from './domain'
import { date as formatPrefDate } from './metrics'
import { Inspector } from './Inspector'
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
const names = (r: ProductRow) => unique(r.journeys.map((j) => j.supplier))
const active = (p: Project) => !p.closed && !p.state
const version = (s: Submission) => (s.number ? 'V' + s.number : '')

function performance(s: SupplierRow) {
  const decisions = s.projects.flatMap((p) =>
    p.items.flatMap((i) => i.versions.flatMap((v) => v.gates)),
  )
  const approved = decisions.filter((g) => g.status === 'Approved').length
  const declined = decisions.filter((g) => g.status === 'Rejected').length
  return {
    running: s.projects.filter(active).length,
    approved,
    declined,
    rate:
      approved + declined
        ? Math.round((100 * approved) / (approved + declined)) + '%'
        : '—',
  }
}

function stageStates(row: ProductRow) {
  const primary = row.journeys[0]
  return stages.map((name, i) => {
    const s = primary?.history.find((h) => h.stage === i)
    return { name, state: s?.status || 'Pending' }
  })
}

function Status({ status }: { status: string }) {
  const Icon =
    status === 'Approved' || status === 'Production active'
      ? CheckCircle2
      : status === 'Declined'
        ? XCircle
        : status === 'Pending'
          ? CircleDashed
          : Clock3
  return (
    <span className="lib-status" data-state={status}>
      <Icon size={14} />
      {status}
    </span>
  )
}

type Inspect = (s: Submission) => void

function LibraryArtwork({submission}:{submission?:Submission}){
  if(!submission)return null
  const {p,item}=submission
  return <Artwork project={p} proof={p.items[item]?.versions.at(-1)}/>
}

function JourneyCards({
  launch,
  j,
  inspect,
  visit,
}: {
  launch?: () => void
  j: Journey
  inspect: Inspect
  visit?: (id: string) => void
}) {
  const current = stages.map((_, i) => j.history.find((h) => h.stage === i))
  const open = j.history.find((h) => active(h.p))
  const status =
    open?.status ||
    (current.every((s) => s?.approved)
      ? 'Production active'
      : j.history[0]?.status || 'Pending')
  return (
    <section className="lib-journey">
      <div className="lib-line">
        <LibraryArtwork submission={j.history[0]} />
        {j.supplier && visit ? (
          <button
            type="button"
            className="lib-link-btn"
            onClick={() => visit(key(j.supplier))}
          >
            <span className="lib-subject">{j.supplier}</span>
            <ArrowUpRight size={14} />
          </button>
        ) : (
          <span className="lib-subject">{j.supplier || 'Unassigned'}</span>
        )}
        {j.component && <small>{j.component}</small>}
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
        <Status status={status} />
      </div>
      <div className="lib-stages">
        {stages.map((name, i) => {
          const s = current[i]
          const prev = j.history.find((h) => h.stage === i && h.approved)
          return (
            <button
              type="button"
              className="lib-stage-card"
              disabled={!s}
              key={name}
              data-state={s?.status || 'Pending'}
              onClick={() => s && inspect(s)}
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
      {j.history.length > current.filter(Boolean).length && (
        <HistoryList history={j.history} inspect={inspect} />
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
  return (
    <details>
      <summary>Workflow history · {history.length}</summary>
      <div className="lib-past">
        {history.map((h) => (
          <button
            type="button"
            className="lib-history"
            key={h.p.id + '-' + h.item}
            onClick={() => inspect(h)}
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
  visit,
  inspect,
}: {
  launch?: (s: Start) => void
  s: SupplierRow
  visit: (id: string) => void
  inspect: Inspect
}) {
  const [opened, setOpened] = useState<string[]>([])
  return (
    <div className="lib-supplier">
      {s.products.length > 0 && (
        <div className="lib-line">
          <b>Allocated SKUs · {s.products.length}</b>
          <button
            type="button"
            className="lib-expand"
            onClick={() =>
              setOpened(opened.length ? [] : s.products.map((p) => p.id))
            }
          >
            {opened.length ? 'Collapse timelines' : 'Expand all timelines'}
          </button>
        </div>
      )}
      {s.products.map((row) => {
        const journeys = row.journeys.filter((j) => key(j.supplier) === s.id)
        const show = opened.includes(row.id)
        const ready =
          journeys.length > 0 &&
          journeys.every((j) =>
            stages.every(
              (_, i) => j.history.find((h) => h.stage === i)?.approved,
            ),
          )
        return (
          <div className="lib-linked" key={row.id}>
            <button type="button" onClick={() => visit(row.id)}>
              <b>{productLabel(row)}</b>
              <span className="lib-subject">{row.title}</span>
              <ArrowUpRight size={14} />
            </button>
            <button
              type="button"
              aria-label={
                (show ? 'Hide timeline for ' : 'View timeline for ') + productLabel(row)
              }
              aria-expanded={show}
              onClick={() =>
                setOpened(
                  show
                    ? opened.filter((id) => id !== row.id)
                    : [...opened, row.id],
                )
              }
            >
              {ready && <Status status="Approved" />}
              <span className="lib-timeline-label">
                {show ? 'Hide timeline' : 'View timeline'}
              </span>
              <ChevronDown size={15} />
            </button>
            {show && (
              <div className="lib-timelines">
                {journeys.map((j) => (
                  <JourneyCards
                    key={j.component}
                    j={j}
                    inspect={inspect}
                    launch={
                      launch
                        ? () =>
                            launch({
                              product: row,
                              supplier: s.name,
                              component: j.component,
                            })
                        : undefined
                    }
                  />
                ))}
              </div>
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
              <option value="">Unassigned</option>
              {suppliers.map((s) => (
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
  const { products, suppliers } = directory
  const [expanded, setExpanded] = useState<string[]>([])
  const [product, setProduct] = useState(true)
  const [filters, setFilters] = useState([blank, blank])
  const [form, setForm] = useState(false)
  const [proof, setProof] = useState<Pick<Submission,'p'|'item'>>()
  const [full, expand] = useState(false)
  const [focus, focusOn] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)

  const hasActiveWorkflow = (r: ProductRow) =>
    r.journeys.some((j) => j.history.some((h) => active(h.p)))

  const kpiStats = useMemo(() => {
    const withApprovals = products.filter((r) => r.last > 0).length
    const multiSupplier = products.filter((r) => names(r).length > 1).length
    const activeProducts = products.filter(hasActiveWorkflow).length
    const activeSuppliers = suppliers.filter((s) =>
      s.projects.some(active),
    ).length
    const idleSuppliers = suppliers.length - activeSuppliers
    const linkedTotal = suppliers.reduce((sum, s) => sum + s.products.length, 0)
    return {
      withApprovals,
      multiSupplier,
      activeProducts,
      activeSuppliers,
      idleSuppliers,
      linkedTotal,
    }
  }, [products, suppliers])

  const f = filters[product ? 0 : 1]
  const filterCount = [f.company, f.category, f.status, f.brand].filter(
    Boolean,
  ).length
  const hasAnyFilter = filterCount > 0 || !!f.query.trim()

  function update(change: Partial<typeof blank>) {
    if (change.id === undefined) setExpanded([])
    setFilters((prev) =>
      prev.map((old, i) =>
        i === (product ? 0 : 1) ? { ...old, id: '', ...change } : old,
      ),
    )
  }

  function toggle(value: boolean) {
    focusOn('')
    setExpanded([])
    setFiltersOpen(false)
    setProduct(value)
  }

  function visit(id: string) {
    setExpanded([])
    setProduct(!product)
    focusOn(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const search = (values: string[]) =>
    key(values.join(' ')).includes(key(f.query))

  const source = product ? products : suppliers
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
          (f.status === 'Item code pending' ? !row.sku : f.status === 'With approvals'
            ? row.last > 0
            : f.status === 'Multiple suppliers'
              ? names(row).length > 1
              : f.status === 'Active workflows'
                ? hasActiveWorkflow(row)
                : !row.journeys.some((j) => j.history.length)))
      )
    }
    return (
      (!f.status ||
        (f.status === 'Active workflows'
          ? row.projects.some(active)
          : !row.projects.some(active))) &&
      (matching(row).length > 0 ||
        (!row.products.length &&
          !f.company &&
          !f.brand &&
          !f.category &&
          search([row.name])))
    )
  })

  function matching(row: SupplierRow) {
    return row.products.filter(
      (p) =>
        (!f.company || p.company === f.company) &&
        (!f.brand || p.brand === f.brand) &&
        (!f.category || p.category === f.category) &&
        search([row.name, productLabel(p), p.title, p.brand, p.company, p.category]),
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

  function inspect(s: Submission) {
    expand(false)
    setProof(s)
  }

  const live = projects.find((p) => p.id === proof?.p.id)

  return (
    <div className="lib">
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
          {product && products.some(r=>!r.sku)&&<button className="wf-pending" aria-pressed={f.status==='Item code pending'} onClick={()=>{focusOn('');update({status:f.status==='Item code pending'?'':'Item code pending'})}}>Item code pending · {products.filter(r=>!r.sku).length}</button>}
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
                  <span className="lib-kpi-label">Active workflows</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Activity size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.activeSuppliers}</span>
                  <small className="lib-kpi-sub">With live jobs</small>
                </span>
              </button>
              <button
                type="button"
                className="lib-kpi"
                data-tone="muted"
                aria-pressed={f.status === 'No active workflows'}
                onClick={() =>
                  update({
                    status:
                      f.status === 'No active workflows'
                        ? ''
                        : 'No active workflows',
                  })
                }
              >
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Idle suppliers</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Clock3 size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.idleSuppliers}</span>
                  <small className="lib-kpi-sub">No open jobs</small>
                </span>
              </button>
              <div className="lib-kpi" data-tone="info">
                <span className="lib-kpi-top">
                  <span className="lib-kpi-label">Allocated SKUs</span>
                  <i className="lib-kpi-icon" aria-hidden="true">
                    <Layers size={15} />
                  </i>
                </span>
                <span className="lib-kpi-bottom">
                  <span className="lib-kpi-val">{kpiStats.linkedTotal}</span>
                  <small className="lib-kpi-sub">Total links</small>
                </span>
              </div>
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
              : ['Active workflows', 'No active workflows'],
          )}
          {filter(
            'company',
            'All companies',
            unique(products.map((r) => r.company)),
          )}
          {filter('brand', 'All brands', unique(products.map((r) => r.brand)))}
          {filter(
            'category',
            'All categories',
            unique(products.map((r) => r.category)),
          )}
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
                  expanded.length
                    ? []
                    : rows.slice(0, 25).map((r) => r.id),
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
              ? 'Grouped by company and SKU'
              : 'Approval rates by department decision'}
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
                  'Latest supplier',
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
            return (
              <article key={row.id} className="lib-row" data-open={open}>
                {row.kind==='product' && <LibraryArtwork submission={row.journeys[0]?.history[0]} />}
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
                      <strong className={row.sku?undefined:"wf-pending"}>{productLabel(row)}</strong>
                      <em className="lib-brand-tag">
                        {row.brand || 'Unbranded'}
                      </em>
                    </span>
                    <span>
                      <b className="lib-subject">{row.title}</b>
                      <small>
                        {[row.company, row.category, row.subcategory, row.variant, row.pack]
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
                    <span data-label="Last approved · ">{date(row.last)}</span>
                    <span className="lib-supplier-cell">
                      {row.journeys.find((j) => j.supplier)?.supplier ||
                        'Unassigned'}
                      {names(row).length > 1 && (
                        <em className="lib-extra">+{names(row).length - 1}</em>
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="lib-supplier-title">
                      <Factory size={16} />
                      <b className="lib-subject">{row.name}</b>
                    </span>
                    <span className="lib-pack-name">
                      <Layers size={14} />
                      {row.products.length} SKUs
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
                  {canRegister&&row.kind==='product'&&!row.sku&&row.productId&&<AssignCode id={row.productId}/>}
                  {row.kind === 'product' ? (
                    row.journeys.length ? (
                      row.journeys.map((j, i) => (
                        <JourneyCards
                          launch={
                            launch
                              ? () =>
                                  launch({
                                    product: row,
                                    supplier: j.supplier,
                                    component: j.component,
                                  })
                              : undefined
                          }
                          key={i}
                          j={j}
                          visit={visit}
                          inspect={inspect}
                        />
                      ))
                    ) : (
                      <p className="lib-empty-inline">
                        No supplier or workflow linked yet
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
                      s={{
                        ...row,
                        products: focus ? row.products : matching(row),
                      }}
                      visit={visit}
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
          key={proof.p.id + '-' + proof.item}
          p={live || proof.p}
          suppliers={suppliers.map(s=>s.name)}
          visit={id=>{const target=projects.find(row=>row.id===id);if(target)setProof({p:target,item:0})}}
          initialProof={{ item: proof.item }}
          user={live ? user : { ...user, role: 'Admin' }}
          now={now}
          full={full}
          expand={() => expand(true)}
          close={() => setProof(undefined)}
          save={async (c) => {
            const updated=await save(c)
            if(c.kind==='create')setProof({p:updated,item:0})
          }}
        />
      )}
    </div>
  )
}
