import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import {
  House,
  Activity,
  ChartNoAxesColumn,
  Package,
  Factory,
  Layers,
  Check,
  Plus,
  PanelLeftClose,
  ArrowRight,
  Clock3,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react'
import type { Project } from './domain'
import { duration } from './metrics'
import { activityRow } from './activityData'
import './sidebar.css'

export type InspectHandler = (
  p: Project,
  full?: boolean,
  item?: number,
  version?: number,
) => void

type SidebarRailProps = {
  route: string
  isLibrary: boolean
  marketing: boolean
  logo: boolean
  projects: Project[]
  now: number
  pinned: boolean
  onTogglePin: () => void
  onNavigate: (path: string) => void
  onInspect: InspectHandler
  accountMenuOpen: boolean
  renderAccount: (collapsed: boolean) => ReactNode
  onExpandedChange?: (open: boolean) => void
}

const navItems = [
  ['/', 'Home', House],
  ['/activity', 'Activity', Activity],
  ['/analytics', 'Analytics', ChartNoAxesColumn],
  ['/library', 'Products', Package],
  ['/suppliers', 'Suppliers', Factory],
] as const

function isDesktop(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(min-width: 761px)').matches
  )
}

function useIsMobileViewport(): boolean {
  const [mobile, setMobile] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 760px)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const sync = () => setMobile(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return mobile
}

const COMPANY_LOGO = '/assets/aistudio/logo_6c4a89c9.png'
const COMPANY_LOGO_DARK = '/assets/aistudio/logo_qfi_white_text.png'
const COMPANY_MARK = '/assets/aistudio/logo_qfi_mark.png'

function useIsLightTheme(): boolean {
  const [light, setLight] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.dataset.theme === 'light',
  )
  useEffect(() => {
    const root = document.documentElement
    const sync = () => setLight(root.dataset.theme === 'light')
    sync()
    const obs = new MutationObserver(sync)
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return light
}

function BrandFull({ logo: _logo }: { logo: boolean }) {
  const light = useIsLightTheme()
  return (
    <div className="brand sb-brand-full">
      <img
        src={light ? COMPANY_LOGO : COMPANY_LOGO_DARK}
        alt="Qatar Foods Industries"
        decoding="sync"
        fetchPriority="high"
      />
    </div>
  )
}

export function SidebarRail({
  route,
  isLibrary,
  marketing,
  logo,
  projects,
  now,
  pinned,
  onTogglePin,
  onNavigate,
  onInspect,
  accountMenuOpen,
  renderAccount,
  onExpandedChange,
}: SidebarRailProps) {
  const asideRef = useRef<HTMLElement>(null)
  const activityRef = useRef<HTMLAnchorElement>(null)
  const flyoutRef = useRef<HTMLDivElement>(null)
  const libraryBtnRef = useRef<HTMLButtonElement>(null)
  const libraryMenuRef = useRef<HTMLDivElement>(null)
  const flyoutOpenTimer = useRef<number | undefined>(undefined)
  const flyoutCloseTimer = useRef<number | undefined>(undefined)
  const flyoutItemTimer = useRef<number | undefined>(undefined)

  const [urgentOpen, setUrgentOpen] = useState(false)
  const [libraryMenuOpen, setLibraryMenuOpen] = useState(false)
  const [flyoutPos, setFlyoutPos] = useState<{ left: number; top: number }>({
    left: 78,
    top: 120,
  })
  const [libraryMenuPos, setLibraryMenuPos] = useState<{
    right: number
    bottom: number
  }>({
    right: 10,
    bottom: 70,
  })

  const mobile = useIsMobileViewport()
  const expanded = pinned

  useEffect(() => {
    onExpandedChange?.(expanded)
  }, [expanded, onExpandedChange])

  useEffect(() => {
    if (!mobile || !marketing) setLibraryMenuOpen(false)
  }, [mobile, marketing])

  // Compute live urgency radar & top 3 previews using existing activityRow()
  const { pendingCount, overdueCount, urgentTop } = useMemo(() => {
    const active = projects
      .map(activityRow)
      .filter((r) => r.active && r.pending.length > 0)
    const overdue = active.filter((r) => r.due < now)
    const sorted = [...active].sort((a, b) => {
      const aOver = a.due < now ? 0 : 1
      const bOver = b.due < now ? 0 : 1
      if (aOver !== bOver) return aOver - bOver
      return a.due - b.due
    })
    return {
      pendingCount: active.length,
      overdueCount: overdue.length,
      urgentTop: sorted.slice(0, 3),
    }
  }, [projects, now])

  function clearFlyoutTimers() {
    window.clearTimeout(flyoutOpenTimer.current)
    window.clearTimeout(flyoutCloseTimer.current)
    window.clearTimeout(flyoutItemTimer.current)
  }

  useEffect(() => {
    return () => {
      clearFlyoutTimers()
    }
  }, [])

  // Escape closes Urgent Preview flyout without altering fixed sidebar state
  useEffect(() => {
    if (!urgentOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !accountMenuOpen) {
        setUrgentOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [urgentOpen, accountMenuOpen])

  // Close mobile Library popup on outside click or Escape, and keep anchored
  useEffect(() => {
    if (!libraryMenuOpen) return
    const updatePos = () => {
      const btn = libraryBtnRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      setLibraryMenuPos({
        right: Math.max(10, Math.round(window.innerWidth - rect.right)),
        bottom: Math.max(66, Math.round(window.innerHeight - rect.top + 10)),
      })
    }
    updatePos()
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target
      if (
        target instanceof Node &&
        !libraryMenuRef.current?.contains(target) &&
        !libraryBtnRef.current?.contains(target)
      ) {
        setLibraryMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLibraryMenuOpen(false)
    }
    window.addEventListener('resize', updatePos)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', updatePos)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [libraryMenuOpen])

  function updateFlyoutPos() {
    const link = activityRef.current
    const rail = asideRef.current
    if (!link || !rail) return
    const lr = link.getBoundingClientRect()
    const rr = rail.getBoundingClientRect()
    const vh = window.innerHeight
    const estH = 264
    const left = Math.round(rr.right + 10)
    const top = Math.max(12, Math.min(lr.top - 8, vh - estH - 12))
    setFlyoutPos({ left, top })
  }

  useEffect(() => {
    if (!urgentOpen) return
    updateFlyoutPos()
    const id = window.setTimeout(updateFlyoutPos, 230)
    const onResize = () => updateFlyoutPos()
    window.addEventListener('resize', onResize)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('resize', onResize)
    }
  }, [urgentOpen, expanded])

  function handleRailClick(e: ReactMouseEvent<HTMLElement>) {
    if (!isDesktop()) return
    const target = e.target as HTMLElement
    // Ignore clicks on navigation links, controls, or open menus; tapping anywhere else on the sidebar slides it
    if (target.closest('a, button, input, select, [role="menu"]')) return
    setUrgentOpen(false)
    onTogglePin()
  }

  function handleActivityEnter() {
    if (!isDesktop()) return
    clearFlyoutTimers()
    flyoutOpenTimer.current = window.setTimeout(() => {
      updateFlyoutPos()
      setUrgentOpen(true)
    }, 120)
  }

  function handleActivityLeave() {
    if (!isDesktop()) return
    clearFlyoutTimers()
    flyoutCloseTimer.current = window.setTimeout(() => {
      setUrgentOpen(false)
    }, 180)
  }

  function handleLinkClick(e: ReactMouseEvent<HTMLAnchorElement>, path: string) {
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      e.button === 0
    ) {
      e.preventDefault()
      setUrgentOpen(false)
      setLibraryMenuOpen(false)
      onNavigate(path)
    }
  }

  const renderNavLink = (item: (typeof navItems)[number]) => {
    const [path, label, Icon] = item
    const isActivity = path === '/activity'
    const isLibraryItem = path === '/library' || path === '/suppliers'
    const isSelected = path === '/library' ? isLibrary && route !== '/suppliers' : route === path
    const showActivePill = isSelected && !(mobile && marketing && isLibraryItem)

    return (
      <a
        key={path}
        ref={isActivity ? activityRef : undefined}
        href={path}
        onClick={(e) => handleLinkClick(e, path)}
        onMouseEnter={isActivity ? handleActivityEnter : undefined}
        onMouseLeave={isActivity ? handleActivityLeave : undefined}
        onFocus={isActivity && isDesktop() ? handleActivityEnter : undefined}
        onBlur={isActivity && isDesktop() ? handleActivityLeave : undefined}
        aria-label={
          isActivity && pendingCount > 0
            ? `${label} (${pendingCount} pending${overdueCount ? `, ${overdueCount} overdue` : ''})`
            : label
        }
        title={label}
        className={
          'sb-link ' +
          (isSelected ? 'selected ' : '') +
          (isActivity ? 'sb-link-activity ' : '') +
          (isLibraryItem ? 'sb-desktop-library-link' : '')
        }
        data-order={
          path === '/'
            ? 1
            : path === '/activity'
              ? 2
              : path === '/analytics'
                ? 4
                : path === '/library'
                  ? 5
                  : 6
        }
      >
        {showActivePill && (
          <motion.i
            className="sb-active-pill"
            layoutId="sb-active-pill"
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
          />
        )}
        <span className="sb-icon-wrap">
          <Icon className="sb-icon" />
          {isActivity && pendingCount > 0 && !expanded && (
            <em
              className={'sb-dot-count ' + (overdueCount > 0 ? 'overdue' : '')}
              aria-hidden="true"
            >
              {overdueCount > 0 ? overdueCount : pendingCount}
            </em>
          )}
        </span>
        <span className="sb-label">{label}</span>
        {isActivity && pendingCount > 0 && (
          <em
            className={'sb-count ' + (overdueCount > 0 ? 'overdue' : '')}
            aria-hidden="true"
          >
            {overdueCount > 0 ? `${overdueCount} overdue` : pendingCount}
          </em>
        )}
      </a>
    )
  }

  return (
    <>
      <aside
        ref={asideRef}
        className={
          'sb-rail ' +
          (expanded ? 'is-open is-pinned ' : '') +
          (marketing ? 'is-marketing ' : '')
        }
        onClick={handleRailClick}
        aria-label="Sidebar navigation"
      >
        <div className="sb-top">
          <div className="sb-brand-slot">
            {expanded ? (
              <BrandFull logo={logo} />
            ) : (
              <button
                type="button"
                className="sb-compact-trigger"
                aria-label="Go to home"
                title="Go to home"
                onClick={(e) => {
                  e.stopPropagation()
                  setUrgentOpen(false)
                  setLibraryMenuOpen(false)
                  onNavigate('/')
                }}
              >
                <img
                  src={COMPANY_MARK}
                  alt="Qatar Foods Industries"
                  className="sb-mark-img"
                  decoding="sync"
                  fetchPriority="high"
                />
              </button>
            )}
          </div>
          {expanded && (
            <button
              type="button"
              className="sb-pin-btn"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              onClick={(e) => {
                e.stopPropagation()
                onTogglePin()
              }}
            >
              <PanelLeftClose size={15} />
            </button>
          )}
        </div>

        <nav className="sb-nav" aria-label="Primary navigation">
          {renderNavLink(navItems[0])}
          {renderNavLink(navItems[1])}

          <a
            href="/new"
            className={
              'nav-create sb-create ' +
              (route === '/new' ? 'selected ' : '') +
              (!marketing ? 'sb-hide-desktop' : '')
            }
            aria-label="New Project"
            title="New Project (N)"
            onClick={(e) => handleLinkClick(e, '/new')}
          >
            <i className="nav-create-badge sb-create-badge">
              <Plus size={18} />
            </i>
            <span className="sb-label">New Project</span>
          </a>

          {renderNavLink(navItems[2])}
          <div className="sb-library"><span>Library</span></div>
          {renderNavLink(navItems[3])}
          {renderNavLink(navItems[4])}

          <button
            ref={libraryBtnRef}
            type="button"
            className={
              'sb-link sb-mobile-library ' +
              (isLibrary ? 'selected ' : '') +
              (libraryMenuOpen ? 'is-menu-open' : '')
            }
            aria-label="Library"
            title="Library"
            aria-haspopup="menu"
            aria-expanded={libraryMenuOpen}
            onClick={() => setLibraryMenuOpen((open) => !open)}
          >
            {mobile && marketing && isLibrary && (
              <motion.i
                className="sb-active-pill"
                layoutId="sb-active-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
              />
            )}
            <span className="sb-icon-wrap">
              <Layers className="sb-icon" />
            </span>
          </button>
        </nav>

        <footer className="sb-foot">{renderAccount(!expanded)}</footer>
      </aside>

      {libraryMenuOpen &&
        mobile &&
        marketing &&
        createPortal(
          <div
            ref={libraryMenuRef}
            className="sb-lib-menu"
            style={{
              right: libraryMenuPos.right,
              bottom: libraryMenuPos.bottom,
            }}
            role="menu"
            aria-label="Choose library"
          >
            <div className="sb-lib-menu-head">Library</div>
            <button
              type="button"
              role="menuitem"
              className={
                'sb-lib-option ' +
                (isLibrary && route !== '/suppliers' ? 'selected' : '')
              }
              onClick={() => {
                setLibraryMenuOpen(false)
                onNavigate('/library')
              }}
            >
              <span className="sb-lib-option-icon">
                <Package size={17} />
              </span>
              <span className="sb-lib-option-text">
                <strong>Products</strong>
                <small>Product catalog &amp; specs</small>
              </span>
              {isLibrary && route !== '/suppliers' && (
                <Check size={15} className="sb-lib-option-check" />
              )}
            </button>
            <button
              type="button"
              role="menuitem"
              className={
                'sb-lib-option ' + (route === '/suppliers' ? 'selected' : '')
              }
              onClick={() => {
                setLibraryMenuOpen(false)
                onNavigate('/suppliers')
              }}
            >
              <span className="sb-lib-option-icon">
                <Factory size={17} />
              </span>
              <span className="sb-lib-option-text">
                <strong>Suppliers</strong>
                <small>Vendor directory &amp; timelines</small>
              </span>
              {route === '/suppliers' && (
                <Check size={15} className="sb-lib-option-check" />
              )}
            </button>
          </div>,
          document.body,
        )}

      {urgentOpen &&
        createPortal(
          <div
            ref={flyoutRef}
            className="sb-urgent-flyout"
            style={{ left: flyoutPos.left, top: flyoutPos.top }}
            role="region"
            aria-label="Urgent reviews preview"
            onMouseEnter={() => {
              clearFlyoutTimers()
            }}
            onMouseLeave={() => {
              handleActivityLeave()
            }}
          >
            <div className="sb-flyout-head">
              <strong>Urgent reviews</strong>
              <span className={overdueCount > 0 ? 'overdue' : ''}>
                {overdueCount > 0
                  ? `${overdueCount} overdue`
                  : pendingCount > 0
                    ? `${pendingCount} awaiting`
                    : 'Clear'}
              </span>
            </div>

            {urgentTop.length === 0 ? (
              <div className="sb-flyout-empty">
                <CheckCircle2 size={18} />
                <span>All caught up · No pending reviews</span>
              </div>
            ) : (
              <div className="sb-flyout-list">
                {urgentTop.map((row) => {
                  const first = row.pending[0]
                  const isOver = row.due < now
                  const delta = Math.abs(row.due - now)
                  const openRow = (full: boolean) => {
                    setUrgentOpen(false)
                    const itemIdx = first?.item
                      ? row.p.items.indexOf(first.item)
                      : -1
                    const verIdx =
                      first?.item && first.item.versions.length > 0
                        ? first.item.versions.length - 1
                        : undefined
                    onInspect(
                      row.p,
                      full,
                      itemIdx >= 0 ? itemIdx : undefined,
                      verIdx,
                    )
                  }
                  return (
                    <button
                      key={row.p.id}
                      type="button"
                      className={'sb-flyout-item ' + (isOver ? 'overdue' : '')}
                      onClick={(e) => {
                        window.clearTimeout(flyoutItemTimer.current)
                        if (
                          e.detail === 0 ||
                          matchMedia('(pointer: coarse)').matches
                        ) {
                          openRow(e.shiftKey)
                        } else if (e.detail === 1) {
                          flyoutItemTimer.current = window.setTimeout(
                            () => openRow(false),
                            210,
                          )
                        }
                      }}
                      onDoubleClick={() => {
                        window.clearTimeout(flyoutItemTimer.current)
                        openRow(true)
                      }}
                    >
                      <div className="sb-flyout-item-top">
                        <strong title={row.p.title}>{row.p.title}</strong>
                        <span className="sb-flyout-time">
                          {isOver ? (
                            <AlertCircle size={12} />
                          ) : (
                            <Clock3 size={12} />
                          )}
                          {isOver
                            ? `${duration(delta)} late`
                            : `${duration(delta)} left`}
                        </span>
                      </div>
                      <small>
                        {[
                          first?.gate.owner
                            ? `Awaiting ${first.gate.owner}`
                            : row.status,
                          row.p.brand,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </button>
                  )
                })}
              </div>
            )}

            <button
              type="button"
              className="sb-flyout-foot"
              onClick={() => {
                setUrgentOpen(false)
                onNavigate('/activity')
              }}
            >
              <span>View all Activity</span>
              <ArrowRight size={14} />
            </button>
          </div>,
          document.body,
        )}
    </>
  )
}
