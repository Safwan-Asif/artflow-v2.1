import { useState } from 'react'
import { Panel, Blank, signals, colors, type Pick } from './AnalyticsCharts'
import { groups, departmentsOf, pct, duration, type Row } from './analytics.ts'
import { ageBuckets, supplierPoints, rejectionData } from './chartMetrics.ts'

type Props = { rows: Row[]; show: Pick }
export function Aging({ rows, show }: Props) {
  const bins = ageBuckets(rows)
  const shades = [signals[0], '#bdea64', signals[1], signals[2]]
  const labels = ['0–2 days', '3–6 days', '7–9 days', '10+ days']
  return (
    <Panel
      title="Workflow aging"
      span={6}
      tools={<small>{rows.length} open</small>}
    >
      {!rows.length ? (
        <Blank />
      ) : (
        <div className="ax-list">
          <div className="ax-stack ax-age">
            {bins.map(
              (rs, i) =>
                rs.length > 0 && (
                  <button
                    key={i}
                    style={{ flex: rs.length, background: shades[i] }}
                    title={labels[i] + ' · ' + rs.length}
                    onClick={() => show(labels[i], rs)}
                  />
                ),
            )}
          </div>
          {bins.map((rs, i) => (
            <button
              className="ax-row"
              key={i}
              disabled={!rs.length}
              onClick={() => show(labels[i], rs)}
            >
              {labels[i]}
              <span className="ax-stack">
                <i
                  style={{
                    width: pct(rs.length, rows.length),
                    background: shades[i],
                  }}
                />
              </span>
              <b>{rs.length}</b>
              <small>{pct(rs.length, rows.length)}</small>
            </button>
          ))}
        </div>
      )}
    </Panel>
  )
}

export function Decisions({
  depts,
  show,
}: {
  depts: ReturnType<typeof departmentsOf>
  show: Pick
}) {
  const data = depts.filter((d) => d.reviews.length)
  return (
    <Panel
      title="Decisions"
      span={6}
      tools={
        <small>
          <span style={{ color: signals[0] }}>Approved</span> /{' '}
          <span style={{ color: signals[2] }}>Rejected</span>
        </small>
      }
    >
      {!data.length ? (
        <Blank />
      ) : (
        <div className="ax-list">
          {data.map((d) => (
            <div key={d.name} className="ax-row">
              {d.name}
              <div className="ax-stack">
                {(['Approved', 'Rejected'] as const).map((status, i) => {
                  const count = i
                    ? d.rejects.length
                    : d.reviews.length - d.rejects.length
                  const label = d.name + ' · ' + status + ' · ' + count
                  return (
                    count > 0 && (
                      <button
                        key={status}
                        title={label}
                        style={{ flex: count, background: signals[i * 2] }}
                        onClick={() =>
                          show(
                            label,
                            d.list.filter((r) =>
                              r.reviews.some(
                                (g) =>
                                  g.owner === d.name && g.status === status,
                              ),
                            ),
                          )
                        }
                      />
                    )
                  )
                })}
              </div>
              <b>
                {d.reviews.length - d.rejects.length} / {d.rejects.length}
              </b>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

export function Suppliers({ rows, show }: Props) {
  const all = supplierPoints(rows)
  const dots = all.filter(
    (p) => p.time !== undefined && p.rate !== '—' && p.volume,
  )
  const names = groups(rows, 'supplier').map(([name]) => name)
  const tint = (name: string) => colors[names.indexOf(name) % colors.length]
  const [active, setActive] = useState('')
  const selected = dots.find((p) => p.name === active)
  const max = Math.max(1, ...dots.map((p) => p.time!))
  const size = Math.max(1, ...dots.map((p) => p.volume))
  const actions = (p: (typeof dots)[number]) => ({
    onMouseEnter: () => setActive(p.name),
    onMouseLeave: () => setActive(''),
    onFocus: () => setActive(p.name),
    onBlur: () => setActive(''),
    title: [
      p.name,
      p.rate,
      duration(p.time, 'h'),
      p.volume + ' proof versions',
    ].join(' · '),
    onClick: () => show(p.name, p.list),
  })
  return (
    <Panel
      title="Supplier performance"
      tools={<small>Bubble size · Proof versions</small>}
    >
      {!dots.length ? (
        <div className="an-blank">
          Needs completed corrections and signed reviews for the same supplier
        </div>
      ) : (
        <div className="ax-scatter">
          <div className="ax-caption">
            {selected ? actions(selected).title : 'First-pass approval'}
            <small>
              {dots.length} of {all.length} plotted
            </small>
          </div>
          <div className="ax-plot">
            {[0, 25, 50, 75, 100].map((v) => (
              <small key={v} style={{ bottom: v + '%' }}>
                {v}%
              </small>
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <span key={v} style={{ left: v * 100 + '%' }}>
                {duration(max * v, 'h')}
              </span>
            ))}
            {dots.map((p) => (
              <button
                key={p.name}
                {...actions(p)}
                aria-label={actions(p).title}
                className={
                  selected === p ? 'ax-lit' : selected ? 'ax-muted' : ''
                }
                style={{
                  left: (100 * p.time!) / max + '%',
                  bottom: p.rate,
                  color: tint(p.name),
                }}
              >
                <i style={{ width: 18 * Math.sqrt(p.volume / size) }} />
              </button>
            ))}
          </div>
          <small>Average correction time</small>
          <div className="ax-legend">
            {dots.map((p) => (
              <button
                key={p.name}
                {...actions(p)}
                className={selected === p ? 'ax-lit' : ''}
              >
                <i style={{ background: tint(p.name) }} />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}

export function Rejections({ rows, owner, show }: Props & { owner?: string }) {
  const { causes, matrix, columns } = rejectionData(rows, owner)
  const total = causes.reduce((a, b) => a + b.events.length, 0)
  const peak = Math.max(
    1,
    ...Array.from(matrix.values()).flatMap((m) =>
      Array.from(m.values(), (rs) => rs.length),
    ),
  )
  const cumulative = causes.map((_, i) =>
    causes.slice(0, i + 1).reduce((n, c) => n + c.events.length, 0),
  )
  const pick = (name: string, rs: Row[]) =>
    show(name + ' · ' + rs.length + ' rejections', [...new Set(rs)])
  return (
    <>
      <Panel
        span={6}
        title="Rejection causes"
        tools={<small>Comments · Cumulative %</small>}
      >
        {!total ? (
          <Blank />
        ) : (
          <div className="ax-pareto">
            {causes.map(({ label, events }, i) => (
              <button
                key={i}
                title={label + ' · ' + events.length}
                onClick={() => pick(label, events)}
              >
                <i
                  style={{
                    height:
                      (85 * events.length) / causes[0].events.length + '%',
                    background: colors[i],
                  }}
                />
                <b>{events.length}</b>
                <small>{label}</small>
                <span style={{ bottom: pct(cumulative[i], total) }}>
                  {pct(cumulative[i], total)}
                </span>
              </button>
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                points={cumulative
                  .map((n, i) =>
                    [
                      ((i + 0.5) * 100) / causes.length,
                      100 - (n * 100) / total,
                    ].join(','),
                  )
                  .join(' ')}
              />
            </svg>
          </div>
        )}
      </Panel>
      <Panel span={6} title="Rejections by proof">
        {!total ? (
          <Blank />
        ) : (
          <div
            className="ax-heat"
            style={{
              gridTemplateColumns:
                'var(--ax-owner,85px) repeat(' +
                columns.length +
                ', minmax(var(--ax-cell,57px),1fr))',
            }}
          >
            <span />
            {columns.map((c) => (
              <span key={c}>{c}</span>
            ))}
            {Array.from(matrix, ([name, cells]) => [
              <strong key={name}>{name}</strong>,
              ...columns.map((c) => {
                const rs = cells.get(c) || []
                return (
                  <button
                    key={name + c}
                    disabled={!rs.length}
                    title={name + ' · ' + c + ' · ' + rs.length}
                    style={{
                      background:
                        'rgba(57,218,159,' +
                        (0.08 + (0.79 * rs.length) / peak) +
                        ')',
                      color: rs.length / peak > 0.55 ? '#031c14' : undefined,
                    }}
                    onClick={() => pick(name + ' · ' + c, rs)}
                  >
                    {rs.length}
                  </button>
                )
              }),
            ])}
          </div>
        )}
      </Panel>
    </>
  )
}
