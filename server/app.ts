import {
  catalog,
  recordId,
  sampleLibrary,
  validateRecord,
  type RecordData,
} from '../src/libraryData.ts'
import express from 'express'
import { mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import {
  apply,
  mediaTypes,
  current,
  requireValid,
  type User,
  type Command,
  type Project,
} from '../src/domain.ts'
import { examples } from './examples.ts'
import {
  APP_VERSION,
  defaultPreferencesFor,
  hasPrivilegedKey,
  validateAndMergePreferences,
  type AccountIdentity,
  type AccountPreferences,
  type IntegrationEntry,
} from '../src/account.ts'

export type AppOptions = {
  dev?: boolean
  demo?: boolean
  empty?: boolean
  dbPath?: string
}

type StoredPrefs = {
  preferences: AccountPreferences
  updatedAt: number
}

type Store = {
  kind: 'sqlite' | 'memory'
  registrations: () => RecordData[]
  register: (r: RecordData) => void
  listProjects: () => Project[]
  getProject: (id: string) => Project | undefined
  saveProject: (p: Project) => void
  getFile: (id: string) => { mime: string; content: Buffer } | undefined
  saveFile: (id: string, mime: string, content: Buffer) => void
  getAccountPrefs: (accountId: string) => StoredPrefs | undefined
  saveAccountPrefs: (
    accountId: string,
    prefs: AccountPreferences,
  ) => StoredPrefs
  transaction: <T>(fn: () => T) => T
}

async function openStore(dbPath: string): Promise<Store> {
  try {
    const { DatabaseSync } = await import('node:sqlite')
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    const db = new DatabaseSync(dbPath)
    db.exec(
      'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, mime TEXT, content BLOB); CREATE TABLE IF NOT EXISTS account_prefs(id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at INTEGER NOT NULL)',
    )
    db.exec(
      'CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY, body TEXT NOT NULL)',
    )
    const listRecords = db.prepare('SELECT body FROM library ORDER BY rowid')
    const insertRecord = db.prepare('INSERT INTO library VALUES (?,?)')
    const saveStmt = db.prepare('INSERT OR REPLACE INTO projects VALUES (?,?)')
    const listStmt = db.prepare('SELECT body FROM projects ORDER BY rowid DESC')
    const getStmt = db.prepare('SELECT body FROM projects WHERE id=?')
    const fileGetStmt = db.prepare('SELECT mime, content FROM files WHERE id=?')
    const fileSaveStmt = db.prepare('INSERT OR REPLACE INTO files VALUES (?,?,?)')
    const prefGetStmt = db.prepare(
      'SELECT body, updated_at FROM account_prefs WHERE id=?',
    )
    const prefSaveStmt = db.prepare(
      'INSERT OR REPLACE INTO account_prefs VALUES (?,?,?)',
    )
    return {
      kind: 'sqlite',
      registrations: () => listRecords.all().map(row => JSON.parse(String(row.body))),
      register: r => { insertRecord.run(recordId(r), JSON.stringify(r)) },
      listProjects: () =>
        listStmt.all().map((r) => JSON.parse(String(r.body)) as Project),
      getProject: (id) => {
        const row = getStmt.get(id)
        return row ? (JSON.parse(String(row.body)) as Project) : undefined
      },
      saveProject: (p) => {
        saveStmt.run(p.id, JSON.stringify(p))
      },
      getFile: (id) => {
        const row = fileGetStmt.get(id)
        if (!row) return undefined
        return {
          mime: String(row.mime),
          content: Buffer.from(row.content as Uint8Array),
        }
      },
      saveFile: (id, mime, content) => {
        fileSaveStmt.run(id, mime, content)
      },
      getAccountPrefs: (accountId) => {
        const row = prefGetStmt.get(accountId)
        if (!row) return undefined
        return {
          preferences: JSON.parse(String(row.body)) as AccountPreferences,
          updatedAt: Number(row.updated_at),
        }
      },
      saveAccountPrefs: (accountId, prefs) => {
        const updatedAt = Date.now()
        prefSaveStmt.run(accountId, JSON.stringify(prefs), updatedAt)
        return { preferences: prefs, updatedAt }
      },
      transaction: (fn) => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const out = fn()
          db.exec('COMMIT')
          return out
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      },
    }
  } catch {
    const library:RecordData[]=[]
    const projects = new Map<string, Project>()
    const files = new Map<string, { mime: string; content: Buffer }>()
    const prefsMap = new Map<string, StoredPrefs>()
    return {
      kind: 'memory',
      registrations: () => library,
      register: (r) => {
        library.push(r)
      },
      listProjects: () => [...projects.values()].reverse(),
      getProject: (id) => projects.get(id),
      saveProject: (p) => {
        projects.delete(p.id)
        projects.set(p.id, p)
      },
      getFile: (id) => files.get(id),
      saveFile: (id, mime, content) => {
        files.set(id, { mime, content })
      },
      getAccountPrefs: (accountId) => prefsMap.get(accountId),
      saveAccountPrefs: (accountId, prefs) => {
        const entry = { preferences: prefs, updatedAt: Date.now() }
        prefsMap.set(accountId, entry)
        return entry
      },
      transaction: (fn) => fn(),
    }
  }
}

export async function createApp(options: AppOptions = {}) {
  const dev = options.dev ?? false
  const demo = options.demo ?? dev
  const empty = options.empty ?? false
  const defaultDbPath = process.env.VERCEL
    ? '/tmp/artflow.sqlite'
    : 'data/artflow.sqlite'
  const dbPath =
    options.dbPath ??
    (demo && !process.env.VERCEL
      ? ':memory:'
      : process.env.ARTFLOW_DB || defaultDbPath)

  if (
    !demo &&
    !process.env.ADMIN_PASSWORD &&
    !process.env.MARKETING_PASSWORD
  ) {
    throw Error(
      'Configure ADMIN_PASSWORD or MARKETING_PASSWORD before starting the operational server.',
    )
  }

  const store = await openStore(dbPath)
  if (demo && !empty && store.listProjects().length === 0) {
    for (const p of examples(Date.now())) {
      store.saveProject(p)
    }
  }

  const app = express()
  app.disable('x-powered-by')

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      req.method !== 'GET' &&
      (req.get('X-Artflow') !== '1' ||
        req.get('sec-fetch-site') === 'cross-site')
    )
      return res.sendStatus(403)
    const auth = Buffer.from(
      req.get('Authorization')?.split(' ')[1] ?? '',
      'base64',
    ).toString()
    const role = demo
      ? req.get('X-Demo-Role') === 'Marketing'
        ? 'Marketing'
        : 'Admin'
      : auth.startsWith('marketing:')
        ? 'Marketing'
        : 'Admin'
    const secret = process.env[role.toUpperCase() + '_PASSWORD']
    const expected = Buffer.from(role.toLowerCase() + ':' + secret)
    if (
      !demo &&
      (!secret ||
        expected.length !== Buffer.byteLength(auth) ||
        !timingSafeEqual(expected, Buffer.from(auth)))
    )
      return res.set('WWW-Authenticate', 'Basic realm="ARTFLOW"').sendStatus(401)
    const isPersonalMutation =
      (req.method === 'PUT' && req.path === '/account/preferences') ||
      (req.method === 'POST' && req.path === '/auth/signout')
    if (req.method !== 'GET' && !isPersonalMutation && role !== 'Marketing')
      return res.sendStatus(403)
    const baseName = demo
      ? role === 'Admin'
        ? 'Demo Admin'
        : 'Demo Marketing'
      : process.env[role.toUpperCase() + '_NAME'] || role
    const identity: AccountIdentity = {
      id: demo ? `demo:${role}` : `basic:${role.toLowerCase()}`,
      role,
      name: baseName,
      email:
        role === 'Admin'
          ? 'admin@qfi.qa'
          : 'marketing@qfi.qa',
      designation:
        role === 'Admin'
          ? 'Operations & Quality Oversight'
          : 'Brand & Packaging Coordinator',
      company: 'Qatar Foods Industries',
      demo,
      authProvider: demo ? 'demo' : 'basic',
    }
    res.locals.identity = identity
    res.locals.user = {
      role,
      name: baseName,
      demo,
    } satisfies User
    next()
  })

  function buildIntegrations(): IntegrationEntry[] {
    return [
      {
        id: 'googleSheets',
        name: 'Google Sheets',
        status: 'not_connected',
        label: 'Not connected',
        detail: 'Preferences are saved in local app storage until sheet sync is configured.',
      },
      {
        id: 'fileStorage',
        name: 'File storage',
        status: 'connected',
        label: store.kind === 'sqlite' ? 'SQLite active' : 'In-memory active',
        detail:
          store.kind === 'sqlite'
            ? 'Attachments and preferences are stored in the server database.'
            : 'Demo mode uses temporary in-memory storage that resets on restart.',
      },
      {
        id: 'email',
        name: 'Email alerts',
        status: 'not_connected',
        label: 'Not configured',
        detail: 'Alert preferences are saved per account. Outbound email delivery requires a mail provider.',
      },
    ]
  }

  const prefsBody = express.json({ limit: '512kb' })
  app.get('/api/account/preferences', (_req, res) => {
    const identity = res.locals.identity as AccountIdentity
    const stored = store.getAccountPrefs(identity.id)
    const preferences =
      stored?.preferences ?? defaultPreferencesFor(identity)
    res.json({
      identity,
      preferences,
      integrations: buildIntegrations(),
      version: APP_VERSION,
      updatedAt: stored?.updatedAt ?? null,
    })
  })

  app.put(
    '/api/account/preferences',
    (req, res, next) => {
      if (
        req.body &&
        typeof req.body === 'object' &&
        !Buffer.isBuffer(req.body)
      ) {
        return next()
      }
      return prefsBody(req, res, next)
    },
    (req, res) => {
      const identity = res.locals.identity as AccountIdentity
      const badKey = hasPrivilegedKey(req.body)
      if (badKey) {
        return res.status(403).json({
          error: `Cannot modify protected account field: ${badKey}`,
        })
      }
      const existing =
        store.getAccountPrefs(identity.id)?.preferences ??
        defaultPreferencesFor(identity)
      const merged = validateAndMergePreferences(req.body, existing)
      if (!merged.ok) {
        return res.status(400).json({ error: merged.error })
      }
      const saved = store.saveAccountPrefs(identity.id, merged.value)
      res.json({
        identity,
        preferences: saved.preferences,
        integrations: buildIntegrations(),
        version: APP_VERSION,
        updatedAt: saved.updatedAt,
      })
    },
  )

  app.post('/api/auth/signout', (_req, res) => {
    const identity = res.locals.identity as AccountIdentity
    res.json({ ok: true, authProvider: identity.authProvider })
  })

  app.get('/api/projects', (_req, res) => {
    res.json({
      user: res.locals.user,
      library: store.registrations(),
      libraryDemo: demo && !empty,
      projects: store.listProjects(),
      logo: existsSync('dist/qfi.png') || existsSync('public/qfi.png'),
      now: Date.now(),
    })
  })

  app.get('/api/files/:id', (req, res) => {
    const file = store.getFile(req.params.id)
    if (!file) return res.sendStatus(404)
    res
      .set('X-Content-Type-Options', 'nosniff')
      .set('Content-Security-Policy', 'sandbox')
      .type(file.mime)
      .send(file.content)
  })

  function storeFile(id: string, data: string, thumb = false) {
    const match =
      /^data:([a-z]+\/[a-z0-9]+);base64,([\w+/=]+)$/.exec(
        data,
      )
    requireValid(
      match && mediaTypes.includes(match[1]) && (!thumb || match[1] === 'image/jpeg'),
      'Invalid file type',
    )
    const bytes = Buffer.from(match[2], 'base64')
    requireValid(
      bytes.length > 0 && bytes.length <= (thumb ? 100000 : 8 * 1024 * 1024),
      'Invalid file size',
    )
    store.saveFile(id, match[1], bytes)
    return bytes.length
  }

  const jsonBody = express.json({ limit: '12mb' })
  app.post(
    '/api/projects',
    (req, res, next) => {
      if (
        req.body &&
        typeof req.body === 'object' &&
        !Buffer.isBuffer(req.body)
      ) {
        return next()
      }
      return jsonBody(req, res, next)
    },
    (req, res) => {
    try {
      const saved = store.transaction(() => {
        if (req.body?.kind === 'register') {
          const samples =
            demo && !empty
              ? sampleLibrary(Date.now())
              : { records: [], projects: [] }
          const directory = catalog(
            [...samples.records, ...store.registrations()],
            [...store.listProjects(), ...samples.projects],
          )
          const record = validateRecord(req.body.fields || {}, directory)
          store.register(record)
          return record
        }
        const c: Command = req.body
        const existing = c.id ? store.getProject(c.id) : undefined
        const p: Project = apply(existing, c, res.locals.user.name)
        if ((c.kind === 'upload' || c.kind === 'create') && c.file) {
          const id =
            c.kind === 'upload'
              ? current(p.items[c.item!])?.file
              : p.workflow?.attachmentId
          if (!id) throw new Error('Attachment requires a workflow or proof')
          let size = storeFile(id, c.file)
          if (c.kind === 'create') {
            p.workflow?.additionalAttachments?.forEach(({id}, i) => {
              size += storeFile(id, c.additionalFiles![i].data)
            })
            requireValid(size <= 8 * 1024 * 1024, 'Maximum total attachment size is 8 MB')
          }
          if (c.thumb) storeFile(id + '-thumb', c.thumb, true)
        }
        store.saveProject(p)
        return p
      })
      res.json(saved)
    } catch (e) {
      res
        .status(400)
        .json({ error: e instanceof Error ? e.message : 'Unable to save' })
    }
  })

  app.use('/api', (_req, res) => res.sendStatus(404))

  return { app, dev, demo, storeKind: store.kind }
}
