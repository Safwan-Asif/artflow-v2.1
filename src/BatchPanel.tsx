import { useState, useEffect } from 'react'
import {
  Copy,
  Trash2,
  Plus,
  CheckCircle2,
  ChevronDown,
  Layers,
  Paperclip,
} from 'lucide-react'
import {
  entry,
  fileKey,
  inspectBatch,
  suggest,
  type Batch,
  type Settings,
  type Entry,
} from './batch'
import { key, stages, types, type Directory } from './libraryData'
import { productLabel } from './productMatch'
import { REVIEWABLE_DEPTS, prioritySlaHours } from './smartDefaults'
import { dateInput } from './metrics'
import type { Project } from './domain'
import './batch.css'

function Controls({
  s,
  change,
}: {
  s: Settings
  change: (v: Partial<Settings>) => void
}) {
  const artwork = s.workflowType === 'artwork'
  return (
    <div className="bt-controls">
      <label>
        Stage
        <select
          value={s.workflowType}
          onChange={(e) =>
            change({ workflowType: e.target.value as Settings['workflowType'] })
          }
        >
          {types.map((t, i) => (
            <option key={t} value={t}>
              {stages[i]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Submission
        <select
          value={artwork ? s.artworkSubtype : s.proofSubtype}
          onChange={(e) =>
            change(
              artwork
                ? {
                    artworkSubtype: e.target
                      .value as Settings['artworkSubtype'],
                  }
                : { proofSubtype: e.target.value as Settings['proofSubtype'] },
            )
          }
        >
          <option>New</option>
          <option>{artwork ? 'Modify' : 'Revision'}</option>
        </select>
      </label>
      <label>
        Supplier
        <input
          list="bt-printers"
          placeholder="Unassigned"
          value={s.supplier}
          onChange={(e) => change({ supplier: e.target.value })}
        />
      </label>
      <label>
        Priority
        <select
          value={s.priority}
          onChange={(e) => {
            const priority = e.target.value as Settings['priority']
            const from = s.historical
              ? Date.parse((s.reviewAt || s.receivedAt) + '+03:00')
              : Date.now()
            change({
              priority,
              ...(Number.isFinite(from)
                ? {
                    deadlineAt: dateInput(
                      from + prioritySlaHours(priority) * 3600000,
                    ),
                  }
                : {}),
            })
          }}
        >
          <option>Normal</option>
          <option>High</option>
          <option>Urgent</option>
        </select>
      </label>
      <label>
        Timing · Qatar
        <select
          value={s.historical ? 'Historical' : 'Live'}
          onChange={(e) =>
            change({ historical: e.target.value === 'Historical' })
          }
        >
          <option>Live</option>
          <option>Historical</option>
        </select>
      </label>
      <label>
        Received
        <input
          type="datetime-local"
          step="1"
          value={s.receivedAt}
          onChange={(e) => change({ receivedAt: e.target.value })}
        />
      </label>
      {s.historical && (
        <label>
          Review requested
          <input
            type="datetime-local"
            step="1"
            value={s.reviewAt || s.receivedAt}
            onChange={(e) => change({ reviewAt: e.target.value })}
          />
        </label>
      )}
      <label>
        Deadline
        <input
          type="datetime-local"
          step="1"
          value={s.deadlineAt}
          onChange={(e) => change({ deadlineAt: e.target.value })}
        />
      </label>
      <label>
        Instructions
        <input
          value={s.remarks}
          onChange={(e) => change({ remarks: e.target.value })}
        />
      </label>
      <div className="bt-span">
        <small>Review departments</small>
        <div className="bt-actions">
          {REVIEWABLE_DEPTS.map((d) => (
            <button
              type="button"
              key={d}
              aria-pressed={s.selectedDepts.includes(d)}
              onClick={() =>
                change({
                  selectedDepts: s.selectedDepts.includes(d)
                    ? s.selectedDepts.filter((x) => x !== d)
                    : [...s.selectedDepts, d],
                })
              }
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <details className="bt-span">
        <summary>Assign reviewers</summary>
        <div className="bt-controls">
          {[
            ...new Set([
              ...s.selectedDepts,
              ...(artwork ? ['Design' as const] : []),
            ]),
          ].map((d) => (
            <label key={d}>
              {d}
              <input
                value={s.approvers[d]?.userName || ''}
                onChange={(e) =>
                  change({
                    approvers: {
                      ...s.approvers,
                      [d]: { userName: e.target.value },
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  )
}

export function BatchPanel({
  b,
  dir,
  files,
  projects,
  review,
  change,
  move,
  busy,
  error,
}: {
  b: Batch
  dir: Directory
  files: File[]
  projects: Project[]
  review: boolean
  change: (b: Batch) => void
  move: (s: number) => void
  busy: boolean
  error: string
}) {
  const [open, setOpen] = useState('')
  const [query, search] = useState('')
  const [accepted, accept] = useState(false)
  useEffect(() => accept(false), [b, files])
  const [all, setAll] = useState(false)
  const check = inspectBatch(b, dir, projects, files)
  function edit(id: string) {
    setOpen(id)
    search('')
  }
  function patch(r: Entry, d: Partial<Entry>) {
    change({
      ...b,
      rows: b.rows.map((x) => (x.id === r.id ? { ...x, ...d } : x)),
    })
  }
  function add(row: Entry) {
    edit(row.id)
    change({ ...b, rows: [...b.rows, row] })
  }
  const count = b.rows.length,
    overrides = b.rows.some((r) => Object.keys(r.override).length)
  const linked = files.length - check.unused.size
  return (
    <div className="bt">
      <div className="bt-scroll">
        {review && (
          <p className="bt-note">
            Review the suggested matches. Expand any row to adjust its settings
            before launch.
          </p>
        )}
        <datalist id="bt-printers">
          {dir.suppliers.map((s) => (
            <option key={s.id} value={s.name} />
          ))}
        </datalist>
        <section className="bt-hero">
          <div>
            <small>
              <Layers size={15} /> {review ? 'FINAL REVIEW' : 'MULTI-SKU'} ·{' '}
              {b.source}
            </small>
            <h2>{review ? 'Review batch' : 'Batch workspace'}</h2>
            <span>{b.id}</span>
          </div>
          <div className="bt-stats">
            {[
              [count, 'Products'],
              [
                new Set(
                  check.rows.map((x) => key(x.s.supplier)).filter(Boolean),
                ).size,
                'Suppliers',
              ],
              [b.rows.filter((r) => !r.sku && r.title).length, 'Pending codes'],
              [linked + '/' + files.length, 'Files mapped'],
            ].map(([v, k]) => (
              <div key={k}>
                <b>{v}</b>
                <span>{k}</span>
              </div>
            ))}
          </div>
        </section>
        {!review && (
          <details className="bt-box">
            <summary>
              Shared settings{' '}
              <span>
                {stages[types.indexOf(b.shared.workflowType)]} ·{' '}
                {b.shared.supplier || 'No supplier'} · {b.shared.priority} ·{' '}
                {b.shared.selectedDepts.length} departments
              </span>
            </summary>
            <Controls
              s={b.shared}
              change={(v) => change({ ...b, shared: { ...b.shared, ...v } })}
            />
            <div className="bt-actions">
              <small>
                Changes apply to all SKUs except individual overrides.
              </small>
              {overrides && (
                <button
                  type="button"
                  onClick={() => {
                    if (!all) {
                      setAll(true)
                      return
                    }
                    change({
                      ...b,
                      rows: b.rows.map((r) => ({ ...r, override: {} })),
                    })
                    setAll(false)
                  }}
                >
                  {all ? 'Confirm replacing overrides' : 'Apply to all'}
                </button>
              )}
            </div>
          </details>
        )}
        <div className="bt-title">
          <h3>
            {review ? 'Independent workflows' : 'Product register'} · {count}
          </h3>
          {!review && (
            <div className="bt-actions">
              <button type="button" onClick={() => change(suggest(b, files))}>
                Match files
              </button>
              <button
                className="bt-add"
                type="button"
                disabled={count >= 25}
                onClick={() => add(entry())}
              >
                <Plus size={15} />
                Add another SKU
              </button>
            </div>
          )}
        </div>
        {check.unused.size > 0 && (
          <div className="bt-note">
            Unassigned ·{' '}
            {files
              .filter((f) => check.unused.has(fileKey(f)))
              .map((f) => f.name)
              .join(', ')}
            . Assign each file or remove it in Capture.
          </div>
        )}
        {new Set(files.map(fileKey)).size !== files.length && (
          <p className="bt-note">Remove duplicate files in Capture.</p>
        )}
        {count > 25 && (
          <p className="bt-note">
            Split this request into batches of up to 25.
          </p>
        )}
        {check.rows.map(({ r, s, issue, conflict, version }, i) => {
          const expanded = open === r.id
          const match = dir.products
            .filter((p) =>
              key(
                [p.title, productLabel(p), p.brand, p.pack].join(' '),
              ).includes(key(query)),
            )
            .slice(0, 5)
          return (
            <section className="bt-row" key={r.id} data-expanded={expanded}>
              <button
                type="button"
                className="bt-line"
                aria-expanded={expanded}
                onClick={() => edit(expanded ? '' : r.id)}
              >
                <span className="bt-num">{String(i + 1).padStart(2, '0')}</span>
                <span>
                  <strong>{r.title || 'Select a product'}</strong>
                  <small>
                    {r.sku ||
                      (r.mode === 'pending' || r.productId
                        ? 'Code pending'
                        : 'Choose SKU')}{' '}
                    · {r.company} {r.pack}
                  </small>
                </span>
                <span>
                  {s.supplier || 'Unassigned'}
                  <small>
                    {stages[types.indexOf(s.workflowType)]} {version} ·{' '}
                    {s.priority}
                  </small>
                </span>
                <span>
                  <Paperclip size={13} />{' '}
                  {r.files.length
                    ? files.find((f) => fileKey(f) === r.files[0])?.name ||
                      'Missing file'
                    : r.link
                      ? 'Proof link'
                      : r.design
                        ? 'Design first'
                        : 'No file'}
                  {r.files.length > 1 ? ' +' + (r.files.length - 1) : ''}
                  <small>
                    {s.selectedDepts.length} departments
                    {Object.keys(r.override).length ? ' · Custom' : ''}
                  </small>
                </span>
                <span className={issue.length ? 'bt-warn' : 'bt-ok'}>
                  {issue[0] || (
                    <>
                      <CheckCircle2 size={14} /> Ready
                    </>
                  )}
                </span>
                <ChevronDown size={16} />
              </button>
              {review && (
                <div className="bt-summary">
                  {s.selectedDepts.join(' · ')} — Due{' '}
                  {s.deadlineAt.replace('T', ' ')} Qatar{' '}
                  {r.files
                    .map((k) => files.find((f) => fileKey(f) === k)?.name)
                    .join(' · ')}{' '}
                  {r.link}
                </div>
              )}
              {expanded && (
                <div className="bt-editor">
                  <div className="bt-actions">
                    {(['existing', 'new', 'pending'] as const).map(
                      (mode, j) => (
                        <button
                          type="button"
                          key={mode}
                          aria-pressed={r.mode === mode}
                          onClick={() => {
                            if (mode !== r.mode)
                              patch(r, {
                                mode,
                                sku: '',
                                productId: undefined,
                                confirm: undefined,
                              })
                          }}
                        >
                          {['Existing', 'New code', 'Code pending'][j]}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      disabled={count >= 25}
                      onClick={() =>
                        add({
                          ...r,
                          id: crypto.randomUUID(),
                          files: [],
                          link: '',
                          confirm: undefined,
                        })
                      }
                    >
                      <Copy size={14} />
                      Duplicate
                    </button>
                    <button
                      type="button"
                      disabled={count <= 2}
                      onClick={() =>
                        change({ ...b, rows: b.rows.filter((x) => x !== r) })
                      }
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  </div>
                  {r.mode === 'existing' ? (
                    <>
                      <input
                        aria-label="Library search"
                        placeholder="Search item code, brand or product"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                      {(query || !r.title) &&
                        match.map((p) => (
                          <button
                            type="button"
                            className="bt-choice"
                            key={p.id}
                            onClick={() => {
                              patch(r, {
                                ...entry(p),
                                id: r.id,
                                files: r.files,
                                link: r.link,
                                override: r.override,
                                design: r.design,
                                confirm: undefined,
                              })
                              search('')
                            }}
                          >
                            {productLabel(p)} · {p.title} · {p.pack}
                          </button>
                        ))}
                    </>
                  ) : (
                    <div className="bt-controls">
                      {(
                        [
                          'sku',
                          'title',
                          'company',
                          'brand',
                          'pack',
                          'variant',
                          'packaging',
                          'subcategory',
                          'category',
                        ] as const
                      ).map((k, j) =>
                        k === 'sku' && r.mode === 'pending' ? null : (
                          <label key={k}>
                            {
                              [
                                'Item code',
                                'Product description',
                                'Company',
                                'Brand',
                                'Pack size',
                                'Variant',
                                'Packaging',
                                'Subcategory',
                                'Category',
                              ][j]
                            }
                            <input
                              value={r[k]}
                              onChange={(e) =>
                                patch(r, { [k]: e.target.value })
                              }
                            />
                          </label>
                        ),
                      )}
                    </div>
                  )}
                  <div className="bt-controls">
                    <label>
                      Proof link
                      <input
                        placeholder="https://"
                        value={r.link}
                        onChange={(e) =>
                          patch(r, { link: e.target.value, design: false })
                        }
                      />
                    </label>
                    <label>
                      Version
                      <input
                        value={r.version ?? version}
                        onChange={(e) => patch(r, { version: e.target.value })}
                      />
                    </label>
                  </div>
                  {r.files.some(
                    (k) => !files.some((f) => fileKey(f) === k),
                  ) && (
                    <button
                      type="button"
                      onClick={() =>
                        patch(r, {
                          files: r.files.filter((k) =>
                            files.some((f) => fileKey(f) === k),
                          ),
                        })
                      }
                    >
                      Clear missing file assignments
                    </button>
                  )}
                  <div className="bt-actions">
                    {files.map((f, n) => (
                      <button
                        type="button"
                        key={n}
                        aria-pressed={r.files.includes(fileKey(f))}
                        onClick={() => {
                          const k = fileKey(f)
                          const mapped = r.files.includes(k)
                          change({
                            ...b,
                            rows: b.rows.map((o) =>
                              o === r && !mapped
                                ? {
                                    ...o,
                                    files: [...o.files, k],
                                    design: false,
                                  }
                                : {
                                    ...o,
                                    files: o.files.filter((x) => x !== k),
                                  },
                            ),
                          })
                        }}
                      >
                        {f.name}{' '}
                        {b.rows.findIndex((o) =>
                          o.files.includes(fileKey(f)),
                        ) >= 0
                          ? '· SKU ' +
                            (1 +
                              b.rows.findIndex((o) =>
                                o.files.includes(fileKey(f)),
                              ))
                          : ''}
                      </button>
                    ))}
                    {s.workflowType === 'artwork' &&
                      !r.files.length &&
                      !r.link && (
                        <button
                          type="button"
                          aria-pressed={r.design}
                          onClick={() => patch(r, { design: !r.design })}
                        >
                          Request Design first
                        </button>
                      )}
                  </div>
                  {conflict && (
                    <label>
                      <input
                        type="checkbox"
                        checked={r.confirm === conflict.id}
                        onChange={(e) =>
                          patch(r, {
                            confirm: e.target.checked ? conflict.id : undefined,
                          })
                        }
                      />{' '}
                      Start independently of {conflict.workflow?.referenceCode}
                    </label>
                  )}
                  <details>
                    <summary>Individual settings</summary>
                    <Controls
                      s={s}
                      change={(v) =>
                        patch(r, { override: { ...r.override, ...v } })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => patch(r, { override: {} })}
                    >
                      Restore shared settings
                    </button>
                  </details>
                  <div className="bt-actions">
                    <small className="bt-warn">{issue.join(' · ')}</small>
                    <button type="button" onClick={() => edit('')}>
                      Done
                    </button>
                  </div>
                </div>
              )}
            </section>
          )
        })}
      </div>
      <div className="bt-bottom">
        {error && (
          <p role="alert" className="bt-warn">
            {error}
          </p>
        )}
        <button type="button" onClick={() => move(review ? 1 : 0)}>
          ← Back
        </button>
        {review ? (
          <label>
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => accept(e.target.checked)}
            />{' '}
            I verified each SKU, proof and review route.
          </label>
        ) : (
          <span>
            {count - check.issues} of {count} ready · Changes are independent
            after launch
          </span>
        )}
        {review ? (
          <button
            key="launch"
            className="bt-primary"
            type="submit"
            disabled={busy || !check.ready || !accepted}
          >
            {busy ? 'Launching…' : 'Launch ' + count + ' workflows'}
          </button>
        ) : (
          <button
            key="review"
            type="button"
            className="bt-primary"
            disabled={!check.ready}
            onClick={() => move(2)}
          >
            Review batch →
          </button>
        )}
      </div>
    </div>
  )
}
