import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FilePlus2,
  Settings,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import type { Project } from './domain'
import {
  groupNotifications,
  relativeTime,
  type NotificationCategory,
  type NotificationFilter,
  type NotificationItem,
  type NotificationStack,
} from './overlayData'

const FILTER_TABS: ReadonlyArray<{
  key: NotificationFilter
  label: string
}> = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'action', label: 'Needs action' },
  { key: 'approvals', label: 'Approvals' },
]

function CategoryIcon({ category }: { category: NotificationCategory }) {
  const Icon =
    category === 'overdue'
      ? AlertTriangle
      : category === 'rejection'
        ? XCircle
        : category === 'approval' || category === 'signoff'
          ? CheckCircle2
          : category === 'submission'
            ? FilePlus2
            : Bell
  return (
    <span className="ov-notif-icon" data-cat={category} aria-hidden="true">
      <Icon size={16} />
    </span>
  )
}

export function NotificationDrawer({
  items,
  now,
  onInspect,
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onOpenSettings,
  close,
}: {
  items: NotificationItem[]
  now: number
  onInspect: (p: Project, full?: boolean, item?: number, version?: number) => void
  onMarkRead: (ids: string[]) => void
  onMarkAllRead: () => void
  onDismiss: (ids: string[]) => void
  onOpenSettings: () => void
  close: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState<NotificationFilter>('all')
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (!d.open) d.showModal()
    return () => {
      if (d.open) d.close()
    }
  }, [])

  const unreadTotal = useMemo(
    () => items.filter((n) => n.unread).length,
    [items],
  )

  const filtered = useMemo(() => {
    return items.filter((n) => {
      if (filter === 'unread') return n.unread
      if (filter === 'action') return n.needsAction || n.category === 'overdue'
      if (filter === 'approvals')
        return n.category === 'approval' || n.category === 'signoff'
      return true
    })
  }, [items, filter])

  const buckets = useMemo(() => groupNotifications(filtered, now), [filtered, now])

  function toggleStack(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function handleOpenItem(item: NotificationItem) {
    if (item.unread) onMarkRead([item.id])
    close()
    onInspect(item.project, true, item.item, item.version)
  }

  function renderSingleRow(
    item: NotificationItem,
    nested = false,
    stack?: NotificationStack,
  ) {
    const isStackHeader = Boolean(stack && stack.items.length > 1)
    const sku = item.project.sku || ''
    const meta = [
      sku,
      item.actor && item.actor !== 'Workspace' ? item.actor : '',
      relativeTime(item.at, now),
    ].filter(Boolean)

    return (
      <div
        key={nested ? item.id : undefined}
        className={`ov-notif-row${nested ? ' is-nested' : ''}${item.unread ? ' is-unread' : ''}`}
      >
        <button
          type="button"
          className="ov-notif-hit"
          onClick={() => handleOpenItem(item)}
        >
          {!nested && <CategoryIcon category={item.category} />}
          <div className="ov-notif-copy">
            {!nested && (
              <div className="ov-notif-product">
                <span className="ov-notif-prod-name">{item.project.title}</span>
                {item.unread && (
                  <span className="ov-unread-dot" aria-label="Unread" />
                )}
              </div>
            )}
            <div className="ov-notif-msg">
              {nested && item.unread && (
                <span className="ov-unread-dot is-inline" aria-label="Unread" />
              )}
              <span>{item.title}</span>
            </div>
            <div className="ov-notif-meta">
              {meta.map((m, i) => (
                <span key={i}>
                  {i > 0 && (
                    <span className="ov-sep" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {m}
                </span>
              ))}
            </div>
          </div>
        </button>

        {!isStackHeader && (
          <div className="ov-notif-row-actions">
            {item.unread && (
              <button
                type="button"
                className="ov-row-act"
                title="Mark as read"
                aria-label="Mark notification as read"
                onClick={() => onMarkRead([item.id])}
              >
                <Check size={14} />
              </button>
            )}
            <button
              type="button"
              className="ov-row-act"
              title="Dismiss"
              aria-label="Dismiss notification"
              onClick={() => onDismiss([item.id])}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <dialog
      ref={dialogRef}
      className="ov-notif-dialog"
      aria-label="Notifications"
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="ov-notif-shell">
        <div className="ov-sheet-handle" aria-hidden="true" />

        <header className="ov-notif-header">
          <div className="ov-notif-head-copy">
            <h2>Notifications</h2>
            <p>
              {unreadTotal > 0
                ? `${unreadTotal} unread`
                : 'All caught up'}
            </p>
          </div>
          <div className="ov-notif-head-actions">
            <button
              type="button"
              className="ov-text-action"
              disabled={unreadTotal === 0}
              onClick={onMarkAllRead}
              title="Mark all as read"
            >
              <CheckCheck size={15} />
              <span>Mark read</span>
            </button>
            <button
              type="button"
              className="ov-icon-btn"
              title="Notification preferences"
              aria-label="Notification preferences"
              onClick={() => {
                close()
                onOpenSettings()
              }}
            >
              <Settings size={17} />
            </button>
            <button
              type="button"
              className="ov-icon-btn"
              aria-label="Close notifications"
              onClick={close}
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="ov-notif-filter-row">
          <div
            className="ov-segmented is-full"
            role="tablist"
            aria-label="Filter notifications"
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="ov-seg-btn"
                  onClick={() => setFilter(tab.key)}
                >
                  {active && (
                    <motion.span
                      layoutId="notif-filter-pill"
                      className="ov-seg-active"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                  <span className="ov-seg-label">{tab.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="ov-notif-body">
          {buckets.length > 0 ? (
            buckets.map((bucket) => (
              <section
                key={bucket.name}
                className="ov-notif-bucket"
                aria-label={bucket.name}
              >
                <h3 className="ov-bucket-label">{bucket.name}</h3>
                <div className="ov-inset-group">
                  {bucket.stacks.map((stack) => {
                    if (stack.items.length === 1) {
                      return (
                        <div key={stack.key} className="ov-stack-wrap">
                          {renderSingleRow(stack.items[0])}
                        </div>
                      )
                    }

                    const expanded = expandedKeys.has(stack.key)
                    const latest = stack.items[0]
                    const stackIds = stack.items.map((i) => i.id)
                    const hasUnread = stack.unreadCount > 0

                    return (
                      <div
                        key={stack.key}
                        className={`ov-stack-wrap is-stack${expanded ? ' is-open' : ''}`}
                      >
                        <div
                          className={`ov-notif-row is-stack-head${hasUnread ? ' is-unread' : ''}`}
                        >
                          <button
                            type="button"
                            className="ov-notif-hit"
                            aria-expanded={expanded}
                            onClick={() => toggleStack(stack.key)}
                          >
                            <span className="ov-stack-icon-wrap" aria-hidden="true">
                              <CategoryIcon category={stack.topCategory} />
                              <span className="ov-stack-plate" />
                            </span>

                            <div className="ov-notif-copy">
                              <div className="ov-notif-product">
                                <span className="ov-notif-prod-name">
                                  {stack.project.title}
                                </span>
                                {hasUnread && (
                                  <span
                                    className="ov-unread-dot"
                                    aria-label={`${stack.unreadCount} unread`}
                                  />
                                )}
                              </div>
                              <div className="ov-notif-msg">{latest.title}</div>
                              <div className="ov-notif-meta">
                                <span>{stack.items.length} updates</span>
                                {stack.project.sku && (
                                  <>
                                    <span className="ov-sep" aria-hidden="true">
                                      ·
                                    </span>
                                    <span>{stack.project.sku}</span>
                                  </>
                                )}
                                <span className="ov-sep" aria-hidden="true">
                                  ·
                                </span>
                                <span>{relativeTime(stack.latestAt, now)}</span>
                              </div>
                            </div>

                            <ChevronDown
                              size={16}
                              className={`ov-stack-chev${expanded ? ' is-open' : ''}`}
                              aria-hidden="true"
                            />
                          </button>

                          <div className="ov-notif-row-actions">
                            {hasUnread && (
                              <button
                                type="button"
                                className="ov-row-act"
                                title="Mark stack as read"
                                aria-label={`Mark ${stack.items.length} updates as read`}
                                onClick={() => onMarkRead(stackIds)}
                              >
                                <Check size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="ov-row-act"
                              title="Dismiss stack"
                              aria-label={`Dismiss ${stack.items.length} updates`}
                              onClick={() => onDismiss(stackIds)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        <AnimatePresence initial={false}>
                          {expanded && (
                            <motion.div
                              className="ov-stack-children"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{
                                duration: 0.2,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                            >
                              {stack.items.map((child) =>
                                renderSingleRow(child, true),
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))
          ) : (
            <div className="ov-empty">
              <div className="ov-empty-icon is-ok">
                {filter === 'all' || filter === 'unread' ? (
                  <CheckCircle2 size={22} />
                ) : (
                  <Clock3 size={22} />
                )}
              </div>
              <strong>
                {filter === 'unread'
                  ? "You're all caught up"
                  : filter === 'action'
                    ? 'Nothing needs action'
                    : filter === 'approvals'
                      ? 'No approvals yet'
                      : 'No notifications yet'}
              </strong>
              <p>
                {filter === 'unread'
                  ? 'No unread workflow alerts right now.'
                  : filter === 'action'
                    ? 'Overdue reviews and revision requests will appear here.'
                    : 'Workflow updates from your projects will be grouped here by product.'}
              </p>
              {filter !== 'all' && (
                <button
                  type="button"
                  className="ov-ghost-btn"
                  onClick={() => setFilter('all')}
                >
                  Show all notifications
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}
