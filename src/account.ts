import type { Owner, Role } from './domain.ts'

export const APP_VERSION = '2.4.0'

export const THEME_OPTIONS = ['Light', 'Dark', 'System'] as const
export type ThemePref = (typeof THEME_OPTIONS)[number]

export const DATE_FORMATS = ['DD MMM YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'] as const
export type DateFormatPref = (typeof DATE_FORMATS)[number]

export const DENSITY_OPTIONS = ['comfortable', 'compact'] as const
export type DensityPref = (typeof DENSITY_OPTIONS)[number]

export const LANDING_PAGES = [
  { path: '/', label: 'Home' },
  { path: '/activity', label: 'Activity' },
  { path: '/analytics', label: 'Analytics' },
  { path: '/library', label: 'Products' },
  { path: '/suppliers', label: 'Suppliers' },
] as const
export type LandingPage = (typeof LANDING_PAGES)[number]['path']

export type SettingsSection =
  | 'profile'
  | 'appearance'
  | 'notifications'
  | 'workspace'
  | 'integrations'
  | 'security'
  | 'about'

export type NotificationPrefs = {
  approvals: boolean
  overdueTasks: boolean
  rejections: boolean
  emailAlerts: boolean
}

export type WorkspacePrefs = {
  landingPage: LandingPage
  dateFormat: DateFormatPref
  density: DensityPref
}

export type AccountPreferences = {
  displayName: string
  avatar: string | null
  theme: ThemePref
  reducedMotion: boolean
  notifications: NotificationPrefs
  workspace: WorkspacePrefs
}

export type AccountIdentity = {
  id: string
  role: Role
  name: string
  email: string
  designation: string
  company: string
  demo: boolean
  authProvider: 'demo' | 'basic' | 'pin'
}

export type IntegrationEntry = {
  id: 'googleSheets' | 'fileStorage' | 'email'
  name: string
  status: 'connected' | 'not_connected' | 'unavailable'
  label: string
  detail: string
}

export type AccountPayload = {
  identity: AccountIdentity
  preferences: AccountPreferences
  integrations: IntegrationEntry[]
  version: string
  updatedAt: number | null
}

export type SyncStatus = {
  state: 'unknown' | 'syncing' | 'synced' | 'error'
  lastSuccessAt?: number
  error?: string
}

export const PRIVILEGED_KEYS = [
  'id',
  'role',
  'permissions',
  'isAdmin',
  'email',
  'designation',
  'company',
  'demo',
  'authProvider',
] as const

export const MAX_AVATAR_BYTES = 250_000

export function defaultPreferencesFor(identity: {
  name: string
  role: Role
}): AccountPreferences {
  return {
    displayName: identity.name,
    avatar: null,
    theme: 'Dark',
    reducedMotion: false,
    notifications: {
      approvals: true,
      overdueTasks: true,
      rejections: true,
      emailAlerts: false,
    },
    workspace: {
      landingPage: '/',
      dateFormat: 'DD MMM YYYY',
      density: 'comfortable',
    },
  }
}

export function isValidAvatarDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([\w+/=]+)$/.exec(value)
  if (!m) return false
  const approxBytes = Math.floor((m[2].length * 3) / 4)
  return approxBytes > 0 && approxBytes <= MAX_AVATAR_BYTES
}

export function hasPrivilegedKey(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  for (const key of PRIVILEGED_KEYS) {
    if (key in raw) return key
  }
  return null
}

export function validateAndMergePreferences(
  raw: unknown,
  current: AccountPreferences,
): { ok: true; value: AccountPreferences } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid preferences payload' }
  }
  const obj = raw as Record<string, unknown>
  const next: AccountPreferences = {
    displayName: current.displayName,
    avatar: current.avatar,
    theme: current.theme,
    reducedMotion: current.reducedMotion,
    notifications: { ...current.notifications },
    workspace: { ...current.workspace },
  }

  if ('displayName' in obj) {
    if (typeof obj.displayName !== 'string') {
      return { ok: false, error: 'Display name must be text' }
    }
    const clean = obj.displayName.trim().replace(/\s+/g, ' ')
    if (!clean || clean.length > 60) {
      return { ok: false, error: 'Display name must be 1–60 characters' }
    }
    next.displayName = clean
  }

  if ('avatar' in obj) {
    if (obj.avatar === null || obj.avatar === '') {
      next.avatar = null
    } else if (isValidAvatarDataUrl(obj.avatar)) {
      next.avatar = obj.avatar
    } else {
      return {
        ok: false,
        error: 'Avatar must be a PNG, JPG, or WebP image under 250 KB',
      }
    }
  }

  if ('theme' in obj) {
    if (THEME_OPTIONS.includes(obj.theme as ThemePref)) {
      next.theme = obj.theme as ThemePref
    } else {
      return { ok: false, error: 'Invalid theme preference' }
    }
  }

  if ('reducedMotion' in obj) {
    if (typeof obj.reducedMotion !== 'boolean') {
      return { ok: false, error: 'Reduced motion must be true or false' }
    }
    next.reducedMotion = obj.reducedMotion
  }

  if ('notifications' in obj) {
    if (
      !obj.notifications ||
      typeof obj.notifications !== 'object' ||
      Array.isArray(obj.notifications)
    ) {
      return { ok: false, error: 'Invalid notification preferences' }
    }
    const n = obj.notifications as Record<string, unknown>
    for (const k of [
      'approvals',
      'overdueTasks',
      'rejections',
      'emailAlerts',
    ] as const) {
      if (k in n) {
        if (typeof n[k] !== 'boolean') {
          return { ok: false, error: `Invalid value for ${k}` }
        }
        next.notifications[k] = n[k] as boolean
      }
    }
  }

  if ('workspace' in obj) {
    if (
      !obj.workspace ||
      typeof obj.workspace !== 'object' ||
      Array.isArray(obj.workspace)
    ) {
      return { ok: false, error: 'Invalid workspace preferences' }
    }
    const w = obj.workspace as Record<string, unknown>
    if ('landingPage' in w) {
      if (LANDING_PAGES.some((p) => p.path === w.landingPage)) {
        next.workspace.landingPage = w.landingPage as LandingPage
      } else {
        return { ok: false, error: 'Invalid landing page' }
      }
    }
    if ('dateFormat' in w) {
      if (DATE_FORMATS.includes(w.dateFormat as DateFormatPref)) {
        next.workspace.dateFormat = w.dateFormat as DateFormatPref
      } else {
        return { ok: false, error: 'Invalid date format' }
      }
    }
    if ('density' in w) {
      if (DENSITY_OPTIONS.includes(w.density as DensityPref)) {
        next.workspace.density = w.density as DensityPref
      } else {
        return { ok: false, error: 'Invalid display density' }
      }
    }
  }

  return { ok: true, value: next }
}

export function initialsFor(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return 'AF'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function describeSync(sync: SyncStatus): {
  tone: 'ok' | 'busy' | 'error' | 'unknown'
  label: string
  detail: string
} {
  const timeFmt = (ms: number) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Qatar',
      hour: '2-digit',
      minute: '2-digit',
    }).format(ms)

  if (sync.state === 'syncing') {
    return {
      tone: 'busy',
      label: 'Syncing…',
      detail: sync.lastSuccessAt
        ? `Last synced ${timeFmt(sync.lastSuccessAt)} AST`
        : 'Fetching latest projects',
    }
  }
  if (sync.state === 'error') {
    return {
      tone: 'error',
      label: 'Sync failed',
      detail: sync.lastSuccessAt
        ? `${sync.error || 'Could not reach server'} · Last ok ${timeFmt(sync.lastSuccessAt)} AST`
        : sync.error || 'No successful sync yet',
    }
  }
  if (sync.state === 'synced' && sync.lastSuccessAt) {
    return {
      tone: 'ok',
      label: 'Synced',
      detail: `Updated ${timeFmt(sync.lastSuccessAt)} AST`,
    }
  }
  return {
    tone: 'unknown',
    label: 'Sync unknown',
    detail: 'Waiting for first confirmed sync',
  }
}

export const KEYBOARD_SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['Ctrl / ⌘', 'K'], action: 'Open Spotlight search' },
  { keys: ['N'], action: 'Create a new project' },
  { keys: ['↑', '↓'], action: 'Move through search or menu items' },
  { keys: ['Enter'], action: 'Open selected project or menu item' },
  { keys: ['Esc'], action: 'Close popover, dialog, or inspector' },
  { keys: ['Tab'], action: 'Navigate interactive controls' },
]

export const RELEASE_NOTES: {
  version: string
  date: string
  items: string[]
}[] = [
  {
    version: '2.4.0',
    date: 'December 2026',
    items: [
      'Account menu popover with direct Light, Dark, and System theme switching.',
      'Unified 7-section Settings dialog with per-user persistence and unsaved edits guard.',
      'Live sync status indicator distinguishing failures from unknown state.',
      'Full-page /new workflow creator with filename and project-history smart defaults.',
      'Centered + quick-add button in mobile bottom navigation and Library tab.',
    ],
  },
  {
    version: '2.3.0',
    date: 'November 2026',
    items: [
      'Interactive Analytics workspace with brand, supplier, and SLA breakdowns.',
      'Spotlight search with word-prefix matching and relevance ranking.',
      'Living Sankey workflow visualization across review departments.',
    ],
  },
]

export const HELP_ITEMS: { title: string; body: string }[] = [
  {
    title: 'Creating & routing workflows',
    body: 'Use the + button to open the full-page workflow creator. Drop a PDF or image to auto-fill type, brand, pack size, version, and reviewer defaults from history.',
  },
  {
    title: 'Roles & permissions',
    body: 'Marketing accounts can create projects, upload revisions, and record approvals. Admin and Guest accounts have read-only access to business records while retaining personal display preferences.',
  },
  {
    title: 'Google Sheets & external sync',
    body: 'Personal preferences are stored locally in the app backend now and structured to connect with Google Sheets once credentials are configured.',
  },
]

export type { Owner }
