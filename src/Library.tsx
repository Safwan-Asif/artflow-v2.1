import type { Start, Directory } from './libraryData'
import { useEffect, useRef, useState, type FormEvent } from 'react'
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
import { Inspector } from './Inspector'
import { Modal } from './ui'
import './library.css'

const date = (t: number) =>
  t
    ? new Date(t).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Qatar',
      })
    : '—'
const blank = {
  query: '',
  company: '',
  brand: '',
  category: '',
  status: '',
  page: 0,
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
function Status({ status }: { status: string }) {
  const Icon =
    status === 'Approved'
      ? CheckCircle2
      : status === 'Declined'
        ? XCircle
        : status === 'Pending'
          ? CircleDashed
          : Clock3
  return (
    <span className="lib-status" data-state={status}>
      <Icon size={15} />
      {status}
    </span>
  )
}
type Inspect = (s: Submission) => void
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
        <Factory size={16} />
        {j.supplier && visit ? (
          <button onClick={() => visit(key(j.supplier))}>
            <span className="lib-subject">{j.supplier}</span>
            <ArrowUpRight size={14} />
          </button>
        ) : (
          <span className="lib-subject">{j.supplier || 'Unassigned'}</span>
        )}
        <small>{j.component}</small>
        {launch && (
          <button onClick={launch}>
            <Plus size={14} />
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
              disabled={!s}
              key={name}
              data-state={s?.status || 'Pending'}
              onClick={() => s && inspect(s)}
            >
              <strong>
                {name} <em>{s && version(s)}</em>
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
    <details className="lib-past">
      <summary>Workflow history · {history.length}</summary>
      {history.map((h) => (
        <button
          className="lib-history"
          key={h.p.id + '-' + h.item}
          onClick={() => inspect(h)}
        >
          {h.p.items[h.item].name} · {stages[h.stage]} {version(h)} · {h.status}{' '}
          · {date(h.at)} <ChevronRight size={14} />
        </button>
      ))}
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
        const ready = journeys.every((j) =>
          stages.every(
            (_, i) => j.history.find((h) => h.stage === i)?.approved,
          ),
        )
        return (
          <div className="lib-linked" key={row.id}>
            <button onClick={() => visit(row.id)}>
              <b>{row.sku}</b>
              <span className="lib-subject">{row.title}</span>
              <ArrowUpRight size={15} />
            </button>
            <button
              aria-label={
                (show ? 'Hide timeline for ' : 'View timeline for ') + row.sku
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
      {!s.products.length && <p>No linked SKUs yet</p>}
    </div>
  )
}

type Register = (fields: Record<string, string>) => Promise<RecordData>
function Registration({
  suppliers,
  product,
  register,
  close,
  done,
}: {
  suppliers: SupplierRow[]
  product: boolean
  register: Register
  close: () => void
  done: (id: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
        pack: 'Pack size',
        packaging: 'Packaging type',
      }
    : {
        name: 'Supplier name',
      }
  return (
    <Modal title={product ? 'Register SKU' : 'Register Supplier'} close={close}>
      <form className="lib-form" onSubmit={submit}>
        {Object.entries(fields).map(([k, label]) => (
          <label key={k}>
            {label}
            <input type="text" required name={k} maxLength={180} />
          </label>
        ))}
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
  const [supplierId, chooseSupplier] = useState('')
  const [expanded, setExpanded] = useState<string[]>([])
  const [product, setProduct] = useState(true)
  const [filters, setFilters] = useState([blank, blank])
  const [form, setForm] = useState(false)
  const [proof, setProof] = useState<Submission>()
  const [full, expand] = useState(false)
  const [focus, focusOn] = useState('')

  const [filtersOpen, setFiltersOpen] = useState(false)
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = chips.current
    if (!strip) return
    const fade = () => {
      strip.dataset.left = String(strip.scrollLeft > 1)
      strip.dataset.right = String(
        strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1,
      )
    }
    const reveal = () => {
      const selected = strip.querySelector<HTMLElement>('[aria-pressed=true]')
      if (selected) {
        const left =
          selected.getBoundingClientRect().left -
          strip.getBoundingClientRect().left
        if (left < 20 || left + selected.offsetWidth > strip.clientWidth - 20)
          strip.scrollLeft +=
            left + (selected.offsetWidth - strip.clientWidth) / 2
      }
      fade()
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    strip.addEventListener('scroll', fade)
    reveal()
    return () => {
      observer.disconnect()
      strip.removeEventListener('scroll', fade)
    }
  }, [product, focus, supplierId, suppliers.length])
  const f = filters[product ? 0 : 1]
  const filterCount = [f.company, f.category, f.status, f.brand].filter(
    Boolean,
  ).length
  function update(change: Partial<typeof blank>) {
    if (change.id === undefined) setExpanded([])
    if (change === blank && !product) chooseSupplier('')
    setFilters((prev) =>
      prev.map((old, i) =>
        i === (product ? 0 : 1) ? { ...old, page: 0, id: '', ...change } : old,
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
    window.scrollTo({ top: 0 })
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
          row.sku,
          row.company,
          row.brand,
          row.category,
          row.subcategory,
          row.pack,
          row.packaging,
          ...names(row),
        ]) &&
        (!f.status ||
          (f.status === 'With approvals'
            ? row.last > 0
            : f.status === 'Multiple suppliers'
              ? names(row).length > 1
              : !row.journeys.some((j) => j.history.length)))
      )
    }
    return (
      (!supplierId || supplierId === row.id) &&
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
        search([row.name, p.sku, p.title, p.brand, p.company, p.category]),
    )
  }
  const pageSize = 10,
    pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    page = Math.min(f.page, pages - 1)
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
        <div>
          <h2>Library</h2>
          <p>Products, suppliers and approval history</p>
        </div>
        <div
          className="lib-toggle"
          data-products={product}
          role="group"
          aria-label="Library view"
        >
          <button aria-pressed={product} onClick={() => toggle(true)}>
            <Package size={18} />
            Products <b>{products.length}</b>
          </button>
          <button aria-pressed={!product} onClick={() => toggle(false)}>
            <Factory size={18} />
            Suppliers <b>{suppliers.length}</b>
          </button>
        </div>
        {canRegister && (
          <button className="primary" onClick={() => setForm(true)}>
            <Plus size={17} />
            Register {product ? 'SKU' : 'Supplier'}
          </button>
        )}
      </div>
      {focus ? (
        <button className="lib-back" onClick={() => focusOn('')}>
          <ChevronLeft size={16} />
          Back to {product ? 'products' : 'suppliers'}
        </button>
      ) : (
        <div className="lib-tools" data-open={filtersOpen}>
          <label>
            <Search size={18} />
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
            className="lib-filter-toggle"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal size={16} /> Filters
            {filterCount > 0 && ' · ' + filterCount}
          </button>
          {filter(
            'status',
            product ? 'All SKUs' : 'All suppliers',
            product
              ? ['With approvals', 'Multiple suppliers', 'No workflows']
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
          <button onClick={() => update(blank)}>
            <RotateCcw size={14} />
            Reset
          </button>
        </div>
      )}
      {!product && !focus && (
        <div
          ref={chips}
          className="lib-chips"
          aria-label="Supplier production lines"
        >
          <button
            aria-pressed={!supplierId}
            onClick={() => {
              chooseSupplier('')
              update({ page: 0 })
            }}
          >
            All suppliers · {suppliers.length}
          </button>
          {suppliers.map((s) => (
            <button
              key={s.id}
              aria-pressed={s.id === supplierId}
              onClick={() => {
                chooseSupplier(s.id === supplierId ? '' : s.id)
                update({ page: 0 })
              }}
            >
              {s.name} · {s.products.length}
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
          <b>{rows.length}</b>
          {!focus && rows.length > 1 && (
            <button
              className="lib-expand"
              onClick={() => {
                update({ id: '', page })
                setExpanded(
                  expanded.length
                    ? []
                    : rows
                        .slice(page * pageSize, (page + 1) * pageSize)
                        .map((r) => r.id),
                )
              }}
            >
              {expanded.length ? 'Collapse all' : 'Expand page'}
            </button>
          )}
          <small>
            {demo ? 'Sample library' : 'Library'} ·{' '}
            {product
              ? 'Grouped by company and SKU'
              : 'Approval rates by department decision'}
          </small>
        </div>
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
        {rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
          const open = focus
            ? focus === row.id
            : expanded.includes(row.id) || f.id === row.id
          const stats = row.kind === 'supplier' ? performance(row) : null
          return (
            <article key={row.id} className="lib-row" data-open={open}>
              <button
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
                  else update({ id: open ? '' : row.id, page })
                }}
              >
                {row.kind === 'product' ? (
                  <>
                    <span>
                      <strong>{row.sku}</strong>
                      <em>{row.brand || 'Unbranded'}</em>
                    </span>
                    <span>
                      <b className="lib-subject">{row.title}</b>
                      <small>
                        {[row.company, row.category, row.subcategory, row.pack]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <span>
                      <Package size={15} />
                      {row.packaging || '—'}
                    </span>
                    <span data-label="Last approved · ">{date(row.last)}</span>
                    <span>
                      {row.journeys.find((j) => j.supplier)?.supplier ||
                        'Unassigned'}
                      {names(row).length > 1 && (
                        <em>+{names(row).length - 1}</em>
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      <Factory size={18} />
                      <b className="lib-subject">{row.name}</b>
                    </span>
                    <span>
                      <Layers size={15} />
                      {row.products.length} SKUs
                    </span>
                    <span>{stats!.running} active</span>
                    <span className="lib-rate">
                      {stats!.rate}
                      <span className="lib-mobile-rate"> approval</span>
                      <small>Last sent {date(row.last)}</small>
                    </span>
                  </>
                )}
                <ChevronDown size={17} />
              </button>
              {open && (
                <div className="lib-body">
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
                      <p>
                        No supplier or workflow linked yet{' '}
                        {launch && (
                          <button
                            onClick={() =>
                              launch({
                                product: row,
                                supplier: '',
                                component: '',
                              })
                            }
                          >
                            + New Workflow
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
            No matching records{' '}
            <button
              onClick={() => {
                focusOn('')
                update(blank)
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        {!focus && (
          <div className="lib-foot">
            <span>
              {rows.length
                ? 'Showing ' +
                  (page * pageSize + 1) +
                  '–' +
                  Math.min(rows.length, (page + 1) * pageSize) +
                  ' of ' +
                  rows.length
                : '0 results'}
            </span>
            <button
              aria-label="Previous page"
              disabled={!page}
              onClick={() => {
                update({ page: page - 1 })
                window.scrollTo({ top: 0 })
              }}
            >
              <ChevronLeft size={16} />
            </button>{' '}
            {page + 1} / {pages}
            <button
              aria-label="Next page"
              disabled={page === pages - 1}
              onClick={() => {
                update({ page: page + 1 })
                window.scrollTo({ top: 0 })
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </section>
      {canRegister && form && (
        <Registration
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
          initialProof={{ item: proof.item }}
          user={live ? user : { ...user, role: 'Admin' }}
          now={now}
          full={full}
          expand={() => expand(true)}
          close={() => setProof(undefined)}
          save={async (c) => {
            await save(c)
          }}
        />
      )}
    </div>
  )
}
