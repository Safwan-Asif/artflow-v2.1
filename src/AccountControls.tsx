import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import {
  UserRound,
  Settings,
  Bell,
  Sun,
  Moon,
  RefreshCw,
  ChevronsUpDown,
  LogOut,
  X,
  Upload,
  Trash2,
  SlidersHorizontal,
  Plug,
  Shield,
  Info,
  AlertCircle,
  Check,
  Lock,
  ShieldCheck,
  Megaphone,
  Eye,
  EyeOff,
  ArrowRight,
} from 'lucide-react'
import type { Role } from './domain'
import {
  APP_VERSION,
  DATE_FORMATS,
  DENSITY_OPTIONS,
  HELP_ITEMS,
  KEYBOARD_SHORTCUTS,
  LANDING_PAGES,
  RELEASE_NOTES,
  THEME_OPTIONS,
  describeSync,
  initialsFor,
  type AccountIdentity,
  type AccountPreferences,
  type IntegrationEntry,
  type SettingsSection,
  type SyncStatus,
  type ThemePref,
} from './account'
import './account.css'

export async function encodeAvatarFile(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw Error('Choose a PNG, JPG, or WebP image.')
  }
  if (file.size > 4 * 1024 * 1024) {
    throw Error('Choose an image under 4 MB.')
  }
  const bmp = await createImageBitmap(file)
  const size = 160
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const scale = Math.max(size / bmp.width, size / bmp.height)
  const sw = bmp.width * scale
  const sh = bmp.height * scale
  ctx.drawImage(bmp, (size - sw) / 2, (size - sh) / 2, sw, sh)
  bmp.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

export function AvatarGlyph({
  name,
  avatar,
  size = 32,
}: {
  name: string
  avatar: string | null
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [avatar])
  const showImg = !!avatar && !failed
  return (
    <span
      className="acct-glyph"
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) }}
    >
      {showImg ? (
        <img
          src={avatar}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{initialsFor(name)}</span>
      )}
    </span>
  )
}

function isResolvedDark(theme: ThemePref): boolean {
  if (theme === 'Dark') return true
  if (theme === 'Light') return false
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

type AvatarMenuProps = {
  identity: AccountIdentity
  prefs: AccountPreferences
  placement?: 'sidebar' | 'header'
  collapsed?: boolean
  onThemeChange: (next: ThemePref) => void
  onOpenSettings: (section: SettingsSection) => void
  onSignOut: () => void
  triggerRef: RefObject<HTMLButtonElement | null>
  onOpenChange?: (open: boolean) => void
  sync?: SyncStatus
  onRetrySync?: () => void
  onOpenInfo?: (kind: 'shortcuts' | 'help' | 'whatsnew') => void
}

export function AvatarMenu({
  identity,
  prefs,
  placement = 'header',
  collapsed = false,
  onThemeChange,
  onOpenSettings,
  onSignOut,
  triggerRef,
  onOpenChange,
}: AvatarMenuProps) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    onOpenChange?.(open)
  }, [open, onOpenChange])
  const [popPos, setPopPos] = useState<{
    left?: number
    right?: number
    top?: number
    bottom?: number
  }>({})
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const darkActive = isResolvedDark(prefs.theme)

  function updatePopoverPosition() {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const menuW = Math.min(264, vw - 24)
    if (placement === 'sidebar') {
      const left = Math.max(10, Math.min(rect.left, vw - menuW - 12))
      const bottom = Math.max(12, vh - rect.top + 10)
      setPopPos({ left, bottom })
    } else {
      const right = Math.max(12, vw - rect.right)
      const top = Math.min(rect.bottom + 8, vh - 220)
      setPopPos({ right, top })
    }
  }

  useEffect(() => {
    if (!open) return
    updatePopoverPosition()
    const handleResize = () => updatePopoverPosition()
    const handlePointer = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        !wrapRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('resize', handleResize)
    window.addEventListener('scroll', handleResize, true)
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey, true)
    requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLButtonElement>('[data-menu-item]')
        ?.focus()
    })
    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('scroll', handleResize, true)
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open, placement, collapsed, triggerRef])

  function handleMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[data-menu-item]') ||
        [],
    )
    if (!items.length) return
    e.preventDefault()
    const idx = items.indexOf(document.activeElement as HTMLButtonElement)
    let nextIdx = 0
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % items.length
    else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + items.length) % items.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = items.length - 1
    items[nextIdx]?.focus()
  }

  function closeAndOpen(cb: () => void) {
    setOpen(false)
    cb()
  }

  function toggleTheme() {
    onThemeChange(darkActive ? 'Light' : 'Dark')
  }

  const label = `${prefs.displayName} · ${identity.designation}`

  return (
    <div
      className={'acct-menu-wrap is-' + placement + (collapsed ? ' is-collapsed' : '')}
      ref={wrapRef}
    >
      {placement === 'sidebar' ? (
        <button
          ref={triggerRef}
          type="button"
          className={'acct-sidebar-card ' + (open ? 'open' : '')}
          aria-label={`Account menu (${prefs.displayName})`}
          aria-haspopup="menu"
          aria-expanded={open}
          title={label}
          onClick={() => setOpen((v) => !v)}
        >
          <AvatarGlyph
            name={prefs.displayName}
            avatar={prefs.avatar}
            size={collapsed ? 34 : 36}
          />
          <div className="acct-card-text">
            <strong>{prefs.displayName}</strong>
            <span>{identity.designation}</span>
          </div>
          <ChevronsUpDown size={15} className="acct-card-chev" />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className={'avatar acct-avatar-btn ' + (open ? 'open' : '')}
          aria-label={`Account menu (${prefs.displayName})`}
          aria-haspopup="menu"
          aria-expanded={open}
          title={label}
          onClick={() => setOpen((v) => !v)}
        >
          <AvatarGlyph name={prefs.displayName} avatar={prefs.avatar} size={32} />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={'acct-popover is-' + placement}
            style={popPos}
            role="menu"
            aria-label="Account menu"
            onKeyDown={handleMenuKeyDown}
          >
            <div className="acct-pop-head">
              <AvatarGlyph name={prefs.displayName} avatar={prefs.avatar} size={36} />
              <div className="acct-pop-id">
                <strong>{prefs.displayName}</strong>
                <small>
                  {identity.role} · {identity.company}
                </small>
              </div>
            </div>

            <div className="acct-pop-group">
              <button
                type="button"
                role="menuitem"
                data-menu-item
                onClick={() => closeAndOpen(() => onOpenSettings('profile'))}
              >
                <Settings size={16} />
                <span>Settings</span>
              </button>

              <div className="acct-pop-appearance-row">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-item
                  className="acct-pop-appearance-btn"
                  onClick={() => closeAndOpen(() => onOpenSettings('appearance'))}
                >
                  {darkActive ? <Moon size={16} /> : <Sun size={16} />}
                  <span>Appearance</span>
                </button>
                <button
                  type="button"
                  role="switch"
                  data-menu-item
                  aria-checked={darkActive}
                  aria-label={darkActive ? 'Switch to light mode' : 'Switch to dark mode'}
                  title={darkActive ? 'Dark mode (click for Light)' : 'Light mode (click for Dark)'}
                  className={'acct-theme-toggle ' + (darkActive ? 'on' : '')}
                  onClick={toggleTheme}
                >
                  <span className="acct-theme-toggle-label">
                    {darkActive ? 'Dark' : 'Light'}
                  </span>
                  <i className="acct-theme-toggle-track">
                    <b />
                  </i>
                </button>
              </div>
            </div>

            <div className="acct-pop-group acct-pop-signout">
              <button
                type="button"
                role="menuitem"
                data-menu-item
                className="danger"
                onClick={() => closeAndOpen(onSignOut)}
              >
                <LogOut size={16} />
                <span>Log out</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

const SECTION_ITEMS: {
  id: SettingsSection
  label: string
  Icon: typeof UserRound
}[] = [
  { id: 'profile', label: 'My Profile', Icon: UserRound },
  { id: 'appearance', label: 'Appearance', Icon: Sun },
  { id: 'notifications', label: 'Notifications', Icon: Bell },
  { id: 'workspace', label: 'Workspace', Icon: SlidersHorizontal },
  { id: 'integrations', label: 'Integrations', Icon: Plug },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'about', label: 'About', Icon: Info },
]

type SettingsDialogProps = {
  initialSection: SettingsSection
  identity: AccountIdentity
  prefs: AccountPreferences
  integrations: IntegrationEntry[]
  sync: SyncStatus
  onRetrySync: () => void
  onApplyImmediate: (partial: Partial<AccountPreferences>) => void
  onSavePreferences: (next: AccountPreferences) => Promise<void>
  onClose: () => void
  onSwitchDepartment?: () => void
}

export function SettingsDialog({
  initialSection,
  identity,
  prefs,
  integrations,
  sync,
  onRetrySync,
  onApplyImmediate,
  onSavePreferences,
  onClose,
  onSwitchDepartment,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [section, setSection] = useState<SettingsSection>(initialSection)
  const [draft, setDraft] = useState<AccountPreferences>(prefs)
  const [pendingAction, setPendingAction] = useState<
    { kind: 'close' } | { kind: 'section'; to: SettingsSection } | null
  >(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  // Keep live theme / reducedMotion in sync when changed from popover
  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      theme: prefs.theme,
      reducedMotion: prefs.reducedMotion,
    }))
  }, [prefs.theme, prefs.reducedMotion])

  useEffect(() => {
    const d = dialogRef.current!
    if (!d.open) d.showModal()
    return () => {
      if (d.open) d.close()
    }
  }, [])

  const isDirty = useMemo(() => {
    return (
      draft.displayName.trim() !== prefs.displayName ||
      draft.avatar !== prefs.avatar ||
      JSON.stringify(draft.notifications) !==
        JSON.stringify(prefs.notifications) ||
      JSON.stringify(draft.workspace) !== JSON.stringify(prefs.workspace)
    )
  }, [draft, prefs])

  function requestClose() {
    if (isDirty) {
      setPendingAction({ kind: 'close' })
      return
    }
    onClose()
  }

  function requestSection(to: SettingsSection) {
    if (to === section) return
    if (isDirty) {
      setPendingAction({ kind: 'section', to })
      return
    }
    setError('')
    setSavedMsg('')
    setSection(to)
  }

  function confirmDiscard() {
    const action = pendingAction
    setPendingAction(null)
    setError('')
    setSavedMsg('')
    setDraft(prefs)
    if (action?.kind === 'close') onClose()
    if (action?.kind === 'section') setSection(action.to)
  }

  async function handleAvatarPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    try {
      const encoded = await encodeAvatarFile(f)
      setDraft((prev) => ({ ...prev, avatar: encoded }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read photo')
    }
  }

  async function handleSave() {
    setError('')
    setSavedMsg('')
    const cleanName = draft.displayName.trim().replace(/\s+/g, ' ')
    if (!cleanName || cleanName.length > 60) {
      setError('Display name must be 1–60 characters.')
      return
    }
    setSaving(true)
    try {
      const payload: AccountPreferences = {
        ...draft,
        displayName: cleanName,
      }
      await onSavePreferences(payload)
      setDraft(payload)
      setSavedMsg('Saved')
      setTimeout(() => setSavedMsg(''), 2200)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings')
    } finally {
      setSaving(false)
    }
  }

  const syncInfo = describeSync(sync)

  return (
    <dialog
      ref={dialogRef}
      className="acct-settings-dialog"
      aria-label="Settings"
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        requestClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div className="acct-shell">
        <header className="acct-head">
          <h2>Settings</h2>
          <button
            type="button"
            className="acct-close"
            aria-label="Close settings"
            onClick={requestClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="acct-body">
          <nav className="acct-rail" aria-label="Settings sections">
            {SECTION_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={section === id ? 'page' : undefined}
                className={section === id ? 'active' : ''}
                onClick={() => requestSection(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="acct-pane">
            {section === 'profile' && (
              <section className="acct-sec">
                <h3>My Profile</h3>
                <p className="acct-desc">
                  Update your display name and photo. Identity fields and
                  permissions are managed by your administrator.
                </p>

                <div className="acct-profile-photo">
                  <AvatarGlyph
                    name={draft.displayName || identity.name}
                    avatar={draft.avatar}
                    size={64}
                  />
                  <div className="acct-photo-actions">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={handleAvatarPick}
                    />
                    <button
                      type="button"
                      className="acct-btn-secondary"
                      onClick={() => fileRef.current?.click()}
                    >
                      <Upload size={14} />
                      <span>Upload photo</span>
                    </button>
                    {draft.avatar && (
                      <button
                        type="button"
                        className="acct-btn-ghost"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, avatar: null }))
                        }
                      >
                        <Trash2 size={14} />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>

                <label className="acct-field">
                  <span>Display name</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={draft.displayName}
                    onChange={(e) => {
                      setError('')
                      setDraft((prev) => ({
                        ...prev,
                        displayName: e.target.value,
                      }))
                    }}
                  />
                </label>

                <dl className="acct-readonly-grid">
                  <div>
                    <dt>Email</dt>
                    <dd>{identity.email}</dd>
                  </div>
                  <div>
                    <dt>Designation</dt>
                    <dd>{identity.designation}</dd>
                  </div>
                  <div>
                    <dt>Company</dt>
                    <dd>{identity.company}</dd>
                  </div>
                  <div>
                    <dt>Role</dt>
                    <dd className="acct-role-lock">
                      <Lock size={12} />
                      <span>
                        {identity.role}
                        {identity.role === 'Marketing'
                          ? ' (operational)'
                          : ' (read-only data)'}
                      </span>
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {section === 'appearance' && (
              <section className="acct-sec">
                <h3>Appearance</h3>
                <p className="acct-desc">
                  Changes apply immediately and stay synced with the avatar menu.
                </p>

                <div className="acct-preview-grid">
                  {THEME_OPTIONS.map((t) => {
                    const active = prefs.theme === t
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={active}
                        className={'acct-theme-card ' + (active ? 'active' : '')}
                        onClick={() => onApplyImmediate({ theme: t })}
                      >
                        <div className={'acct-swatch swatch-' + t.toLowerCase()}>
                          <i />
                          <span />
                          <span />
                        </div>
                        <strong>{t}</strong>
                        <small>
                          {t === 'System'
                            ? 'Match OS'
                            : t === 'Dark'
                              ? 'Emerald night'
                              : 'Crisp botanical'}
                        </small>
                      </button>
                    )
                  })}
                </div>

                <label className="acct-toggle-row">
                  <div>
                    <strong>Reduced motion</strong>
                    <span>
                      Minimize interface transitions and slide animations.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.reducedMotion}
                    onChange={(e) =>
                      onApplyImmediate({ reducedMotion: e.target.checked })
                    }
                  />
                </label>
              </section>
            )}

            {section === 'notifications' && (
              <section className="acct-sec">
                <h3>Notifications</h3>
                <p className="acct-desc">
                  Choose which workflow events are highlighted for your account.
                  Header bell continues to show notification history.
                </p>

                {(
                  [
                    [
                      'approvals',
                      'Approvals',
                      'Notify when deliverables or proofs are approved.',
                    ],
                    [
                      'overdueTasks',
                      'Overdue tasks',
                      'Flag projects past their SLA deadline.',
                    ],
                    [
                      'rejections',
                      'Rejections & rework',
                      'Alert when a reviewer requests revisions.',
                    ],
                    [
                      'emailAlerts',
                      'Email alerts',
                      'Saved preference only — email delivery requires a connected mail provider.',
                    ],
                  ] as const
                ).map(([key, label, desc]) => (
                  <label key={key} className="acct-toggle-row">
                    <div>
                      <strong>{label}</strong>
                      <span>{desc}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.notifications[key]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          notifications: {
                            ...prev.notifications,
                            [key]: e.target.checked,
                          },
                        }))
                      }
                    />
                  </label>
                ))}
              </section>
            )}

            {section === 'workspace' && (
              <section className="acct-sec">
                <h3>Workspace</h3>
                <p className="acct-desc">
                  Personal defaults across sessions. Direct links and URL
                  filters always take priority.
                </p>

                <label className="acct-field">
                  <span>Personal landing page</span>
                  <select
                    value={draft.workspace.landingPage}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        workspace: {
                          ...prev.workspace,
                          landingPage: e.target.value as AccountPreferences['workspace']['landingPage'],
                        },
                      }))
                    }
                  >
                    {LANDING_PAGES.map((lp) => (
                      <option key={lp.path} value={lp.path}>
                        {lp.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="acct-field">
                  <span>Date format</span>
                  <select
                    value={draft.workspace.dateFormat}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        workspace: {
                          ...prev.workspace,
                          dateFormat: e.target.value as AccountPreferences['workspace']['dateFormat'],
                        },
                      }))
                    }
                  >
                    {DATE_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="acct-field">
                  <span>Display density</span>
                  <div className="acct-seg-2">
                    {DENSITY_OPTIONS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={draft.workspace.density === d}
                        className={draft.workspace.density === d ? 'active' : ''}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            workspace: { ...prev.workspace, density: d },
                          }))
                        }
                      >
                        {d === 'comfortable' ? 'Comfortable' : 'Compact'}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {section === 'integrations' && (
              <section className="acct-sec">
                <h3>Integrations</h3>
                <p className="acct-desc">
                  Read-only connection status. Credentials are managed securely
                  on the server and never exposed in the browser.
                </p>
                <div className="acct-list">
                  {integrations.map((int) => (
                    <div key={int.id} className="acct-list-row">
                      <div>
                        <strong>{int.name}</strong>
                        <span>{int.detail}</span>
                      </div>
                      <em className={'acct-status ' + int.status}>
                        {int.label}
                      </em>
                    </div>
                  ))}
                  <div className="acct-list-row">
                    <div>
                      <strong>Live data sync</strong>
                      <span>{syncInfo.detail}</span>
                    </div>
                    <button
                      type="button"
                      className="acct-btn-secondary"
                      onClick={onRetrySync}
                    >
                      <RefreshCw size={13} />
                      <span>{syncInfo.label}</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {section === 'security' && (
              <section className="acct-sec">
                <h3>Security</h3>
                <p className="acct-desc">
                  Authentication and session policy for your current environment.
                </p>
                <div className="acct-list">
                  <div className="acct-list-row">
                    <div>
                      <strong>Authentication provider</strong>
                    <span>
                      {identity.authProvider === 'pin'
                        ? `Signed in via 4-digit department PIN (${identity.role}).`
                        : identity.authProvider === 'demo'
                          ? 'Demo workspace session — switch department via PIN sign-in to preview Admin, Marketing, or Guest permissions.'
                          : 'Server-managed HTTP Basic authentication using environment-configured credentials.'}
                    </span>
                  </div>
                  <em className="acct-status connected">
                    {identity.authProvider === 'pin'
                      ? 'Department PIN'
                      : identity.authProvider === 'demo'
                        ? 'Demo mode'
                        : 'Basic Auth'}
                  </em>
                </div>
                <div className="acct-list-row">
                  <div>
                    <strong>Password &amp; active sessions</strong>
                    <span>
                      PINs and credentials are verified on the server.
                      Signing out revokes your active session token immediately.
                    </span>
                  </div>
                  <em className="acct-status not_connected">Server</em>
                </div>
              </div>

              {onSwitchDepartment && (
                <div className="acct-demo-switch">
                  <button
                    type="button"
                    className="acct-btn-secondary"
                    onClick={() => {
                      onClose()
                      onSwitchDepartment()
                    }}
                  >
                    Switch department
                  </button>
                </div>
              )}
              </section>
            )}

            {section === 'about' && (
              <section className="acct-sec">
                <h3>About ARTFLOW</h3>
                <p className="acct-desc">
                  Qatar Foods Industries packaging artwork and proof workflow
                  workspace · Version {APP_VERSION}.
                </p>

                <div className="acct-list">
                  <div className="acct-list-row">
                    <div>
                      <strong>Live data sync</strong>
                      <span>{syncInfo.detail}</span>
                    </div>
                    <button
                      type="button"
                      className="acct-btn-secondary"
                      disabled={sync.state === 'syncing'}
                      onClick={onRetrySync}
                    >
                      <RefreshCw
                        size={13}
                        className={sync.state === 'syncing' ? 'spin' : ''}
                      />
                      <span>{syncInfo.label}</span>
                    </button>
                  </div>
                </div>

                <div className="acct-about-sub">
                  <h4>Keyboard Shortcuts</h4>
                  <div className="acct-shortcuts">
                    {KEYBOARD_SHORTCUTS.map((s) => (
                      <div key={s.action} className="acct-shortcut-row">
                        <span>{s.action}</span>
                        <span className="acct-keys">
                          {s.keys.map((k) => (
                            <kbd key={k}>{k}</kbd>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="acct-about-sub">
                  <h4>Help & Support</h4>
                  {HELP_ITEMS.map((item) => (
                    <div key={item.title} className="acct-help-item">
                      <strong>{item.title}</strong>
                      <p>{item.body}</p>
                    </div>
                  ))}
                </div>

                <div className="acct-about-sub">
                  <h4>What&apos;s New</h4>
                  {RELEASE_NOTES.map((rel) => (
                    <div key={rel.version} className="acct-release">
                      <strong>
                        v{rel.version} · {rel.date}
                      </strong>
                      <ul>
                        {rel.items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <p className="acct-credits">
                  Built for ARTFLOW packaging operations · All times shown in
                  Asia/Qatar (AST).
                </p>
              </section>
            )}
          </div>
        </div>

        <footer className="acct-foot">
          {pendingAction ? (
            <div className="acct-unsaved-guard" role="alert">
              <span>You have unsaved changes.</span>
              <div className="acct-guard-btns">
                <button
                  type="button"
                  className="acct-btn-ghost"
                  onClick={() => setPendingAction(null)}
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  className="acct-btn-danger"
                  onClick={confirmDiscard}
                >
                  Discard changes
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="acct-foot-msg">
                {error && (
                  <span className="err">
                    <AlertCircle size={14} /> {error}
                  </span>
                )}
                {!error && savedMsg && (
                  <span className="ok">
                    <Check size={14} /> {savedMsg}
                  </span>
                )}
              </div>
              <div className="acct-foot-btns">
                <button
                  type="button"
                  className="acct-btn-ghost"
                  onClick={requestClose}
                >
                  Close
                </button>
                {(section === 'profile' ||
                  section === 'notifications' ||
                  section === 'workspace') && (
                  <button
                    type="button"
                    className="acct-btn-primary"
                    disabled={!isDirty || saving}
                    onClick={handleSave}
                  >
                    {saving ? 'Saving…' : 'Save changes'}
                  </button>
                )}
              </div>
            </>
          )}
        </footer>
      </div>
    </dialog>
  )
}

export function QuickInfoModal({
  kind,
  onClose,
}: {
  kind: 'shortcuts' | 'help' | 'whatsnew'
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => {
      if (d.open) d.close()
    }
  }, [])
  const title =
    kind === 'shortcuts'
      ? 'Keyboard Shortcuts'
      : kind === 'help'
        ? 'Help & Support'
        : `What's New · v${APP_VERSION}`
  return (
    <dialog
      ref={ref}
      className="acct-info-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="acct-info-head">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="acct-info-body">
        {kind === 'shortcuts' && (
          <div className="acct-shortcuts">
            {KEYBOARD_SHORTCUTS.map((s) => (
              <div key={s.action} className="acct-shortcut-row">
                <span>{s.action}</span>
                <span className="acct-keys">
                  {s.keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        )}
        {kind === 'help' &&
          HELP_ITEMS.map((item) => (
            <div key={item.title} className="acct-help-item">
              <strong>{item.title}</strong>
              <p>{item.body}</p>
            </div>
          ))}
        {kind === 'whatsnew' &&
          RELEASE_NOTES.map((rel) => (
            <div key={rel.version} className="acct-release">
              <strong>
                v{rel.version} · {rel.date}
              </strong>
              <ul>
                {rel.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
      </div>
    </dialog>
  )
}

const LOGIN_DEPARTMENTS: {
  id: Role
  label: string
  scope: string
  Icon: typeof ShieldCheck
}[] = [
  {
    id: 'Admin',
    label: 'Admin',
    scope: 'Oversight & analytics',
    Icon: ShieldCheck,
  },
  {
    id: 'Marketing',
    label: 'Marketing',
    scope: 'Create & approve',
    Icon: Megaphone,
  },
  {
    id: 'Guest',
    label: 'Guest',
    scope: 'Read-only preview',
    Icon: Eye,
  },
]

const LOGIN_LOGO_LIGHT = '/assets/aistudio/logo_6c4a89c9.png'
const LOGIN_LOGO_DARK = '/assets/aistudio/logo_qfi_white_text.png'

export function SignedOutScreen({
  demo,
  pinEnabled,
  theme,
  onThemeToggle,
  onPinLogin,
  onReconnectBasic,
}: {
  demo: boolean
  pinEnabled: boolean
  theme: 'dark' | 'light'
  onThemeToggle: (next: 'dark' | 'light') => void
  onPinLogin: (role: Role, pin: string) => Promise<void>
  onReconnectBasic?: () => void
}) {
  const [role, setRole] = useState<Role>('Marketing')
  const [digits, setDigits] = useState<string[]>(['', '', '', ''])
  const [showPin, setShowPin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shake, setShake] = useState(false)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const pin = digits.join('')
  const pinComplete = pin.length === 4

  useEffect(() => {
    inputRefs.current[0]?.focus()
  }, [])

  function triggerShake(msg: string) {
    setError(msg)
    setShake(true)
    setDigits(['', '', '', ''])
    requestAnimationFrame(() => inputRefs.current[0]?.focus())
    window.setTimeout(() => setShake(false), 420)
  }

  async function submitPin(targetRole: Role, fullPin: string) {
    if (busy || !/^\d{4}$/.test(fullPin)) return
    setBusy(true)
    setError('')
    try {
      await onPinLogin(targetRole, fullPin)
    } catch (err) {
      triggerShake(
        err instanceof Error ? err.message : 'Unable to verify department PIN.',
      )
    } finally {
      setBusy(false)
    }
  }

  function selectRole(next: Role) {
    if (busy) return
    setRole(next)
    setError('')
    setDigits(['', '', '', ''])
    requestAnimationFrame(() => inputRefs.current[0]?.focus())
  }

  function handleDigitChange(index: number, raw: string) {
    if (busy) return
    const clean = raw.replace(/\D/g, '')
    setError('')
    if (!clean) {
      setDigits((prev) => {
        const next = [...prev]
        next[index] = ''
        return next
      })
      return
    }
    if (clean.length > 1) {
      const sliced = clean.slice(0, 4).split('')
      const next = ['', '', '', ''].map((_, i) => sliced[i] || '')
      setDigits(next)
      const nextEmpty = next.findIndex((d) => !d)
      if (nextEmpty === -1) {
        inputRefs.current[3]?.focus()
        void submitPin(role, next.join(''))
      } else {
        inputRefs.current[nextEmpty]?.focus()
      }
      return
    }
    const next = [...digits]
    next[index] = clean
    setDigits(next)
    if (index < 3) {
      inputRefs.current[index + 1]?.focus()
    } else if (next.every(Boolean)) {
      void submitPin(role, next.join(''))
    }
  }

  function handleSlotKeyDown(
    index: number,
    e: ReactKeyboardEvent<HTMLInputElement>,
  ) {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits]
        next[index] = ''
        setDigits(next)
      } else if (index > 0) {
        const next = [...digits]
        next[index - 1] = ''
        setDigits(next)
        inputRefs.current[index - 1]?.focus()
      }
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus()
    } else if (e.key === 'ArrowRight' && index < 3) {
      inputRefs.current[index + 1]?.focus()
    } else if (e.key === 'Enter' && pinComplete) {
      e.preventDefault()
      void submitPin(role, pin)
    }
  }

  const isDark = theme === 'dark'

  return (
    <div className="login-stage">
      <div className="login-ambient" aria-hidden="true" />
      <header className="login-topbar">
        <button
          type="button"
          className="login-theme-btn"
          role="switch"
          aria-checked={isDark}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => onThemeToggle(isDark ? 'light' : 'dark')}
        >
          <span className={'login-theme-chip' + (!isDark ? ' active' : '')}>
            <Sun size={13} />
            <span>Light</span>
          </span>
          <span className={'login-theme-chip' + (isDark ? ' active' : '')}>
            <Moon size={13} />
            <span>Dark</span>
          </span>
        </button>
      </header>

      <main className="login-shell">
        <section className="login-brand-pane" aria-label="ARTFLOW overview">
          <div className="login-lockup">
            <img
              src={isDark ? LOGIN_LOGO_DARK : LOGIN_LOGO_LIGHT}
              alt="Qatar Foods Industries"
              className="login-qfi-logo"
              decoding="sync"
              fetchPriority="high"
            />
            <span className="login-lockup-divider" aria-hidden="true" />
            <span className="login-wordmark">ARTFLOW</span>
          </div>

          <h1 className="login-hero-title">
            Packaging governance, from brief to print proof.
          </h1>
          <p className="login-hero-sub">
            Centralized artwork coordination, parallel department approvals, and
            live SKU traceability across Qatar Foods Industries.
          </p>

          <ul className="login-pillars">
            <li>
              <strong>01 · Multi-department sign-off</strong>
              <span>
                Quality, Arabic, Production, and Procurement gates aligned in one
                thread.
              </span>
            </li>
            <li>
              <strong>02 · Smart intake &amp; extraction</strong>
              <span>
                Convert procurement emails, notes, or voice memos directly into
                structured proofs.
              </span>
            </li>
            <li>
              <strong>03 · Audit-ready SLA timeline</strong>
              <span>
                Every artwork version, supplier proof, and sign-off logged in
                Qatar time.
              </span>
            </li>
          </ul>
        </section>

        <section className="login-card" aria-label="Department sign in">
          <div className="login-card-head">
            <h2>Sign in</h2>
            <p>Select your department and enter your 4-digit PIN.</p>
          </div>

          {(pinEnabled || demo) && (
            <form
              className="login-form"
              onSubmit={(e) => {
                e.preventDefault()
                void submitPin(role, pin)
              }}
              noValidate
            >
              <div className="login-section">
                <span className="login-field-label" id="login-dept-label">
                  Department
                </span>
                <div
                  className="login-depts"
                  role="radiogroup"
                  aria-labelledby="login-dept-label"
                >
                  {LOGIN_DEPARTMENTS.map(({ id, label, scope, Icon }) => {
                    const active = role === id
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={'login-dept-card' + (active ? ' active' : '')}
                        onClick={() => selectRole(id)}
                      >
                        <Icon size={17} strokeWidth={1.85} />
                        <strong>{label}</strong>
                        <span>{scope}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="login-section">
                <div className="login-pin-head">
                  <label htmlFor="login-pin-0" className="login-field-label">
                    4-digit PIN
                  </label>
                  <button
                    type="button"
                    className="login-pin-reveal"
                    onClick={() => setShowPin((v) => !v)}
                  >
                    {showPin ? <EyeOff size={13} /> : <Eye size={13} />}
                    <span>{showPin ? 'Hide' : 'Show'}</span>
                  </button>
                </div>

                <div
                  className={'login-pin-slots' + (shake ? ' is-error' : '')}
                >
                  {digits.map((d, idx) => (
                    <input
                      key={idx}
                      id={`login-pin-${idx}`}
                      ref={(el) => {
                        inputRefs.current[idx] = el
                      }}
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      aria-label={`PIN digit ${idx + 1} of 4`}
                      maxLength={1}
                      value={d}
                      disabled={busy}
                      className={
                        'login-pin-slot' +
                        (d ? ' filled' : '') +
                        (error ? ' invalid' : '')
                      }
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleSlotKeyDown(idx, e)}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                  ))}
                </div>

                {error && (
                  <p className="login-error" role="alert">
                    <AlertCircle size={14} />
                    <span>{error}</span>
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="login-submit"
                disabled={!pinComplete || busy}
              >
                <span>{busy ? 'Verifying…' : `Enter as ${role}`}</span>
                <ArrowRight size={16} />
              </button>
            </form>
          )}

          {!pinEnabled && !demo && onReconnectBasic && (
            <div className="login-basic-fallback">
              <button
                type="button"
                className="login-submit"
                onClick={onReconnectBasic}
              >
                <span>Sign in with workspace credentials</span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

