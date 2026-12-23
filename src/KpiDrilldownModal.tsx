import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  ChevronRight,
  Search,
  X,
  AlertTriangle,
  Clock3,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ArrowUpDown,
} from 'lucide-react'
import type { Project } from './domain'
import { Artwork } from './ProofViewer'
import {
  buildKpiRows,
  filterAndSortKpiRows,
  summarizeKpiRows,
  type KpiHealth,
  type KpiSort,
} from './overlayData'

type PeriodTab = 'selected' | 'previous'

const HEALTH_ICON = {
  Overdue: AlertTriangle,
  'Due soon': Clock3,
  'On track': Clock3,
  Approved: CheckCircle2,
  Declined: XCircle,
} as const

const SORT_LABELS: Record<KpiSort, string> = {
  urgent: 'Most urgent',
  newest: 'Newest',
  brand: 'Brand',
}
const SORT_ORDER: KpiSort[] = ['urgent', 'newest', 'brand']

export function KpiDrilldownModal({
  title,
  rows,
  previous,
  now,
  openProject,
  close,
}: {
  title: string
  rows: Project[]
  previous: Project[]
  now: number
  openProject: (p: Project, full?: boolean) => void
  close: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const hasPrevious = previous.length > 0
  const [period, setPeriod] = useState<PeriodTab>('selected')
  const [healthFilter, setHealthFilter] = useState<'All' | KpiHealth>('All')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<KpiSort>('urgent')
  const [activeIndex, setActiveIndex] = useState(0)

  const currentItems = useMemo(
    () => buildKpiRows(period === 'previous' ? previous : rows, now),
    [period, rows, previous, now],
  )

  const stats = useMemo(() => summarizeKpiRows(currentItems), [currentItems])

  const healthTabs = useMemo(() => {
    const tabs: Array<{ key: 'All' | KpiHealth; label: string; count: number }> = [
      { key: 'All', label: 'All', count: stats.total },
    ]
    if (stats.overdue > 0) tabs.push({ key: 'Overdue', label: 'Overdue', count: stats.overdue })
    if (stats.declined > 0) tabs.push({ key: 'Declined', label: 'Revisions', count: stats.declined })
    if (stats.dueSoon > 0) tabs.push({ key: 'Due soon', label: 'Due soon', count: stats.dueSoon })
    if (stats.onTrack > 0) tabs.push({ key: 'On track', label: 'On track', count: stats.onTrack })
    if (stats.approved > 0) tabs.push({ key: 'Approved', label: 'Approved', count: stats.approved })
    return tabs
  }, [stats])

  useEffect(() => {
    if (
      healthFilter !== 'All' &&
      !healthTabs.some((t) => t.key === healthFilter)
    ) {
      setHealthFilter('All')
    }
  }, [healthTabs, healthFilter])

  const visible = useMemo(
    () => filterAndSortKpiRows(currentItems, { health: healthFilter, query, sort }),
    [currentItems, healthFilter, query, sort],
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [period, healthFilter, query, sort])

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (!d.open) d.showModal()
    return () => {
      if (d.open) d.close()
    }
  }, [])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-kpi-idx="${activeIndex}"]`,
    )
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const summaryParts = useMemo(() => {
    const parts: string[] = [
      `${stats.total} ${stats.total === 1 ? 'workflow' : 'workflows'}`,
    ]
    if (stats.overdue > 0) parts.push(`${stats.overdue} overdue`)
    if (stats.declined > 0) parts.push(`${stats.declined} revisions`)
    if (stats.dueSoon > 0) parts.push(`${stats.dueSoon} due soon`)
    if (stats.approved > 0 && stats.overdue === 0 && stats.declined === 0) {
      parts.push(`${stats.approved} approved`)
    } else if (stats.onTrack > 0 && parts.length < 3) {
      parts.push(`${stats.onTrack} on track`)
    }
    return parts
  }, [stats])

  const hasActiveFilters = healthFilter !== 'All' || query.trim().length > 0

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      if (!visible.length) return
      e.preventDefault()
      setActiveIndex((prev) => Math.min(visible.length - 1, prev + 1))
    } else if (e.key === 'ArrowUp') {
      if (!visible.length) return
      e.preventDefault()
      setActiveIndex((prev) => Math.max(0, prev - 1))
    } else if (e.key === 'Enter') {
      const target = e.target as HTMLElement
      if (target.tagName === 'BUTTON' && !target.dataset.kpiIdx) return
      const chosen = visible[activeIndex]
      if (chosen) {
        e.preventDefault()
        openProject(chosen.project, true)
      }
    }
  }

  function cycleSort() {
    const idx = SORT_ORDER.indexOf(sort)
    setSort(SORT_ORDER[(idx + 1) % SORT_ORDER.length])
  }

  return (
    <dialog
      ref={dialogRef}
      className="ov-kpi-dialog"
      aria-label={title}
      onKeyDown={handleKeyDown}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="ov-kpi-shell">
        <header className="ov-kpi-header">
          <div className="ov-kpi-head-copy">
            <h2>{title}</h2>
            <p className="ov-kpi-summary">
              {summaryParts.map((part, i) => (
                <span key={part}>
                  {i > 0 && (
                    <span className="ov-sep" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {part}
                </span>
              ))}
            </p>
          </div>
          <button
            type="button"
            className="ov-icon-btn"
            aria-label="Close"
            onClick={close}
          >
            <X size={18} />
          </button>
        </header>

        {hasPrevious && (
          <div className="ov-kpi-period-row">
            <div className="ov-segmented" role="tablist" aria-label="Time period">
              {(
                [
                  ['selected', 'Selected period', rows.length],
                  ['previous', 'Previous period', previous.length],
                ] as const
              ).map(([key, label, count]) => {
                const active = period === key
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="ov-seg-btn"
                    onClick={() => setPeriod(key)}
                  >
                    {active && (
                      <motion.span
                        layoutId="kpi-period-pill"
                        className="ov-seg-active"
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      />
                    )}
                    <span className="ov-seg-label">
                      {label} <em className="ov-seg-count">{count}</em>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="ov-kpi-controls">
          <label className="ov-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search title, SKU, brand, or supplier"
              aria-label="Filter KPI results"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="ov-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="ov-sort-btn"
            onClick={cycleSort}
            title="Change sort order"
            aria-label={`Sort by ${SORT_LABELS[sort]}. Click to change.`}
          >
            <ArrowUpDown size={14} />
            <span>{SORT_LABELS[sort]}</span>
          </button>
        </div>

        {healthTabs.length > 2 && (
          <div className="ov-kpi-filter-row">
            <div
              className="ov-segmented is-compact"
              role="tablist"
              aria-label="Filter by status"
            >
              {healthTabs.map((tab) => {
                const active = healthFilter === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="ov-seg-btn"
                    onClick={() => setHealthFilter(tab.key)}
                  >
                    {active && (
                      <motion.span
                        layoutId="kpi-health-pill"
                        className="ov-seg-active"
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      />
                    )}
                    <span className="ov-seg-label">
                      {tab.label} <em className="ov-seg-count">{tab.count}</em>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div ref={listRef} className="ov-kpi-body">
          {visible.length > 0 ? (
            <div className="ov-inset-group" role="list">
              {visible.map((item, idx) => {
                const p = item.project
                const latestProof = p.items[0]?.versions.at(-1)
                const StatusIcon = HEALTH_ICON[item.health]
                const isFocused = idx === activeIndex
                const metaParts = [
                  p.sku || '',
                  p.brand || '',
                  item.workflowLabel,
                ].filter(Boolean)

                return (
                  <button
                    key={p.id}
                    type="button"
                    role="listitem"
                    data-kpi-idx={idx}
                    className={`ov-kpi-row${isFocused ? ' is-focused' : ''}`}
                    data-health={item.health}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => openProject(p, true)}
                  >
                    <div className="ov-kpi-thumb" aria-hidden="true">
                      <Artwork
                        project={p}
                        proof={latestProof}
                        zoomable={false}
                      />
                    </div>

                    <div className="ov-kpi-main">
                      {metaParts.length > 0 && (
                        <div className="ov-kpi-kicker">
                          {metaParts.map((m, mi) => (
                            <span key={mi}>
                              {mi > 0 && (
                                <span className="ov-sep" aria-hidden="true">
                                  ·
                                </span>
                              )}
                              {m}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="ov-kpi-title">{p.title}</div>

                      <div className="ov-kpi-sub">
                        {item.gateDots.length > 0 && (
                          <span
                            className="ov-gate-dots"
                            aria-label={item.gateDots
                              .map((g) => `${g.owner}: ${g.status}`)
                              .join(', ')}
                          >
                            {item.gateDots.map((g) => (
                              <span
                                key={g.owner}
                                className="ov-gate-dot"
                                data-status={g.status}
                                title={`${g.owner}: ${g.status}`}
                              />
                            ))}
                          </span>
                        )}
                        <span className="ov-kpi-sub-text">
                          {item.pendingOwner
                            ? `${item.stageLabel} · ${item.pendingOwner}`
                            : item.stageLabel}
                        </span>
                      </div>
                    </div>

                    <div className="ov-kpi-right">
                      <span
                        className="ov-status-text"
                        data-health={item.health}
                      >
                        <StatusIcon size={13} aria-hidden="true" />
                        {item.statusLabel}
                      </span>
                      <span className="ov-kpi-due">{item.dueLabel}</span>
                    </div>

                    <ChevronRight
                      size={16}
                      className="ov-chevron"
                      aria-hidden="true"
                    />
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="ov-empty">
              <div className="ov-empty-icon">
                <Search size={20} />
              </div>
              <strong>
                {currentItems.length === 0
                  ? 'No workflows in this period'
                  : 'No matching workflows'}
              </strong>
              <p>
                {currentItems.length === 0
                  ? 'Try switching periods or check back after new activity.'
                  : 'Adjust your search term or status filter to see more results.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="ov-ghost-btn"
                  onClick={() => {
                    setHealthFilter('All')
                    setQuery('')
                  }}
                >
                  <RotateCcw size={14} /> Reset filters
                </button>
              )}
            </div>
          )}
        </div>

        <footer className="ov-kpi-footer">
          <span className="ov-kbd-hint">
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
            <span className="ov-sep" aria-hidden="true">
              ·
            </span>
            <kbd>Enter</kbd> open
            <span className="ov-sep" aria-hidden="true">
              ·
            </span>
            <kbd>Esc</kbd> close
          </span>
          <span className="ov-kpi-count">
            Showing {visible.length} of {currentItems.length}
          </span>
        </footer>
      </div>
    </dialog>
  )
}
