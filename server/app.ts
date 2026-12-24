import {assignProduct,bindProduct} from './products.ts'
import { advance, linkSource } from '../src/progression.ts'
import {createDailyBrief} from './dailyBrief.ts'
import {startupError} from './startup.ts'
import {postgresStore, type pgRecords} from './postgres.ts'
import {
  catalog,
  recordId,
  sampleLibrary,
  validateRecord,
  type RecordData,
} from '../src/libraryData.ts'
import express from 'express'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import {
  apply,
  canDeleteProject,
  mediaTypes,
  current,
  projectFileIds,
  requireValid,
  type Role,
  type User,
  type Command,
  type Project,
  type Proof,
  type Gate,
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
import {
  collectKnownBrands,
  collectKnownCompanies,
  collectKnownSuppliers,
} from '../src/smartDefaults.ts'
import {
  extractWorkflowFromRequest,
  type CatalogHints,
} from './extractWorkflow.ts'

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

type Tx = Store | ReturnType<typeof pgRecords>
type Store = {
  kind: 'sqlite' | 'memory'
  registrations: () => RecordData[]
  register: (r: RecordData) => void
  assignCode:(id:string,sku:string)=>void
  drafts:()=>unknown[]
  draft:(id:string)=>unknown
  saveDraft:(id:string,title:string,body:unknown)=>void
  removeDraft:(id:string)=>void
  listProjects: () => Project[]
  getProject: (id: string) => Project | undefined
  saveProject: (p: Project) => void
  deleteProject: (id: string) => void
  getFile: (id: string) => { mime: string; content: Buffer } | undefined
  saveFile: (id: string, mime: string, content: Buffer) => void
  deleteFile: (id: string) => void
  getAccountPrefs: (accountId: string) => StoredPrefs | undefined
  saveAccountPrefs: (
    accountId: string,
    prefs: AccountPreferences,
  ) => StoredPrefs
  transaction: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>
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
    db.exec('create table if not exists workflow_drafts(id text primary key,title text,body text,updated_at text)')
    const listRecords = db.prepare('SELECT body FROM library ORDER BY rowid')
    const insertRecord = db.prepare('INSERT INTO library VALUES (?,?)')
    const saveStmt = db.prepare('INSERT OR REPLACE INTO projects VALUES (?,?)')
    const deleteProjectStmt = db.prepare('DELETE FROM projects WHERE id=?')
    const listStmt = db.prepare('SELECT body FROM projects ORDER BY rowid DESC')
    const getStmt = db.prepare('SELECT body FROM projects WHERE id=?')
    const fileGetStmt = db.prepare('SELECT mime, content FROM files WHERE id=?')
    const fileSaveStmt = db.prepare('INSERT OR REPLACE INTO files VALUES (?,?,?)')
    const fileDeleteStmt = db.prepare('DELETE FROM files WHERE id=?')
    const prefGetStmt = db.prepare(
      'SELECT body, updated_at FROM account_prefs WHERE id=?',
    )
    const prefSaveStmt = db.prepare(
      'INSERT OR REPLACE INTO account_prefs VALUES (?,?,?)',
    )
    return {
      kind: 'sqlite',
      drafts:()=>db.prepare('select id,title,updated_at from workflow_drafts order by updated_at desc').all(),
      draft:id=>JSON.parse(String(db.prepare('select body from workflow_drafts where id=?').get(id)?.body||'null')),
      saveDraft:(id,title,body)=>{db.prepare('insert into workflow_drafts values(?,?,?,?)').run(id,title,JSON.stringify(body),new Date().toISOString())},
      removeDraft:id=>{db.prepare('delete from workflow_drafts where id=?').run(id)},
      assignCode:(id,sku)=>{db.prepare("update library set body=json_set(body,'$.sku',?) where id=?").run(sku,id)},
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
      deleteProject: (id) => {
        deleteProjectStmt.run(id)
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
      deleteFile: (id) => {
        fileDeleteStmt.run(id)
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
      async transaction(fn) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const out = await fn(this as Store)
          db.exec('COMMIT')
          return out
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      },
    }
  } catch {
    const drafts=new Map<string,{id:string;title:string;body:unknown;updated_at:string}>()
    const library:RecordData[]=[]
    const projects = new Map<string, Project>()
    const files = new Map<string, { mime: string; content: Buffer }>()
    const prefsMap = new Map<string, StoredPrefs>()
    return {
      kind: 'memory',
      drafts:()=>[...drafts.values()].map(({body,...row})=>row),
      draft:id=>drafts.get(id)?.body,
      saveDraft:(id,title,body)=>{drafts.set(id,{id,title,body,updated_at:new Date().toISOString()})},
      removeDraft:id=>{drafts.delete(id)},
      assignCode:(id,sku)=>{for(const r of library)if(r.kind==='product'&&r.productId===id)r.sku=sku},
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
      deleteProject: (id) => {
        projects.delete(id)
      },
      getFile: (id) => files.get(id),
      saveFile: (id, mime, content) => {
        files.set(id, { mime, content })
      },
      deleteFile: (id) => {
        files.delete(id)
      },
      getAccountPrefs: (accountId) => prefsMap.get(accountId),
      saveAccountPrefs: (accountId, prefs) => {
        const entry = { preferences: prefs, updatedAt: Date.now() }
        prefsMap.set(accountId, entry)
        return entry
      },
      async transaction(fn) {
        const snapshot = structuredClone({library,projects,files,drafts})
        try { return await fn(this as Store) } catch (error) {
          library.splice(0,library.length,...snapshot.library)
          for(const k of ['projects','files','drafts'] as const){
            const target: Map<string,any> = {projects,files,drafts}[k]
            target.clear()
            for(const [id,value] of snapshot[k]) target.set(id,value)
          }
          throw error
        }
      },
    }
  }
}

export async function createApp(options: AppOptions = {}) {
  const dev = options.dev ?? false
  const demo = options.demo ?? dev
  const empty = options.empty ?? false
  const cleanEnv = (name: string): string => {
    const raw = process.env[name]
    if (!raw) return ''
    return raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim()
  }

  const defaultDbPath = process.env.VERCEL
    ? '/tmp/artflow.sqlite'
    : 'data/artflow.sqlite'
  const envDbPath = cleanEnv('ARTFLOW_DB')
  const dbPath =
    options.dbPath ??
    (demo && !process.env.VERCEL
      ? ':memory:'
      : process.env.VERCEL && (!envDbPath || !envDbPath.startsWith('/tmp/'))
        ? defaultDbPath
        : envDbPath || defaultDbPath)

  if (
    !demo &&
    !cleanEnv('ADMIN_PASSWORD') &&
    !cleanEnv('MARKETING_PASSWORD') && !cleanEnv('MARKETING_PIN') && !cleanEnv('ADMIN_PIN')
  ) {
    throw startupError('AUTH_CONFIG')
  }

  const url = !demo && !options.dbPath && cleanEnv('ARTFLOW_DATABASE_URL')
  if (url && process.env.VERCEL && cleanEnv('SESSION_SECRET').length < 32)
    throw startupError('SESSION_CONFIG')
  const store = url ? await postgresStore(url) : await openStore(dbPath)
  if (demo && !empty && (await store.listProjects()).length === 0) {
    for (const p of examples(Date.now())) {
      await store.saveProject(p)
    }
  }

  const app = express()
  app.disable('x-powered-by')

  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
  const SESSION_COOKIE_NAME = 'artflow_session'
  const PIN_ROLES: readonly Role[] = ['Admin', 'Marketing', 'Guest']
  const DEMO_PIN_HASHES: Record<Role, { salt: string; digestHex: string }> = {
    Admin: {
      salt: 'artflow-demo-salt-admin',
      digestHex:
        '83afa95f6e19d8c5af63d48d0fa92bb9be394994e79924a55f44083ef493d5f0',
    },
    Marketing: {
      salt: 'artflow-demo-salt-marketing',
      digestHex:
        '27ebc4a44701d2368e6a3080a6d4f4676b416c87cdfe1b13fcdcde84c775ad4c',
    },
    Guest: {
      salt: 'artflow-demo-salt-guest',
      digestHex:
        '5fc95a6fb31288a68df9f3106c2e409fdda48f64ddb920a03165fa5bb4a0b415',
    },
  }
  const sessionSecret = (() => {
    const envSecret = cleanEnv('SESSION_SECRET')
    if (envSecret) {
      return createHmac('sha256', 'artflow-env-secret')
        .update(envSecret)
        .digest()
    }
    const envSeedParts = [
      cleanEnv('ADMIN_PIN'),
      cleanEnv('MARKETING_PIN'),
      cleanEnv('GUEST_PIN'),
      cleanEnv('ADMIN_PASSWORD'),
      cleanEnv('MARKETING_PASSWORD'),
      cleanEnv('DEEPSEEK_API_KEY'),
      cleanEnv('VERCEL_PROJECT_ID'),
      cleanEnv('VERCEL_ORG_ID'),
      cleanEnv('VERCEL_PROJECT_PRODUCTION_URL'),
    ].filter(Boolean)
    if (process.env.VERCEL && envSeedParts.length > 0) {
      return createHmac('sha256', 'artflow-vercel-deployment-key')
        .update(envSeedParts.join('|'))
        .digest()
    }
    const keyDir =
      dbPath && dbPath !== ':memory:'
        ? dirname(dbPath)
        : join(tmpdir(), 'artflow-keys')
    const keyFile = join(keyDir, '.artflow-session.key')
    try {
      if (existsSync(keyFile)) {
        const existing = readFileSync(keyFile, 'utf8').trim()
        if (existing.length >= 32) {
          return Buffer.from(existing, 'hex')
        }
      }
      mkdirSync(keyDir, { recursive: true })
      const generated = randomBytes(32).toString('hex')
      writeFileSync(keyFile, generated, { mode: 0o600 })
      return Buffer.from(generated, 'hex')
    } catch {
      return randomBytes(32)
    }
  })()
  const revokedTokens = new Map<string, number>()
  const pinAttempts = new Map<string, { count: number; resetAt: number }>()

  function readCookie(req: express.Request, name: string): string | undefined {
    const raw = req.headers.cookie
    if (!raw) return undefined
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=')
      if (eq <= 0) continue
      if (part.slice(0, eq).trim() === name) {
        try {
          return decodeURIComponent(part.slice(eq + 1).trim())
        } catch {
          return undefined
        }
      }
    }
    return undefined
  }

  function isHttpsRequest(req: express.Request): boolean {
    const proto = (req.get('x-forwarded-proto') || '').split(',')[0].trim()
    return req.secure || proto === 'https'
  }

  function cookieAttributes(req: express.Request, maxAgeSec: number): string {
    const https = isHttpsRequest(req)
    const parts = [
      'Path=/',
      'HttpOnly',
      `Max-Age=${maxAgeSec}`,
      https ? 'SameSite=None' : 'SameSite=Lax',
    ]
    if (https) parts.push('Secure')
    return parts.join('; ')
  }

  function isPinEnabledForAnyRole(): boolean {
    if (demo) return true
    return Boolean(
      cleanEnv('ADMIN_PIN') ||
        cleanEnv('MARKETING_PIN') ||
        cleanEnv('GUEST_PIN'),
    )
  }

  function verifyRolePin(role: Role, pin: string): boolean {
    const envPin = cleanEnv(role.toUpperCase() + '_PIN')
    if (envPin) {
      const salt = `artflow-env-${role}`
      const a = scryptSync(pin, salt, 32)
      const b = scryptSync(envPin, salt, 32)
      return a.length === b.length && timingSafeEqual(a, b)
    }
    if (!demo) return false
    const entry = DEMO_PIN_HASHES[role]
    const actual = scryptSync(pin, entry.salt, 32)
    const expected = Buffer.from(entry.digestHex, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  function issueSessionToken(role: Role): {
    token: string
    jti: string
    expiresAt: number
  } {
    const jti = randomUUID()
    const expiresAt = Date.now() + SESSION_TTL_MS
    const payload = Buffer.from(
      JSON.stringify({ role, jti, exp: expiresAt }),
      'utf8',
    ).toString('base64url')
    const sig = createHmac('sha256', sessionSecret)
      .update(payload)
      .digest('base64url')
    return { token: `${payload}.${sig}`, jti, expiresAt }
  }

  function verifySessionToken(
    token: string,
  ): { role: Role; jti: string; exp: number } | null {
    const dot = token.indexOf('.')
    if (dot <= 0) return null
    const payload = token.slice(0, dot)
    const sig = token.slice(dot + 1)
    if (!payload || !sig) return null
    const expectedSig = createHmac('sha256', sessionSecret)
      .update(payload)
      .digest('base64url')
    const sigBuf = Buffer.from(sig, 'utf8')
    const expBuf = Buffer.from(expectedSig, 'utf8')
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return null
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as { role?: unknown; jti?: unknown; exp?: unknown }
      if (
        typeof parsed.role !== 'string' ||
        !PIN_ROLES.includes(parsed.role as Role) ||
        typeof parsed.jti !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null
      }
      const now = Date.now()
      if (parsed.exp <= now) return null
      for (const [oldJti, exp] of revokedTokens) {
        if (exp <= now) revokedTokens.delete(oldJti)
      }
      if (revokedTokens.has(parsed.jti)) return null
      return { role: parsed.role as Role, jti: parsed.jti, exp: parsed.exp }
    } catch {
      return null
    }
  }

  const makeJsonMiddleware =
    (middleware: express.RequestHandler): express.RequestHandler =>
    (req, res, next) => {
      if (typeof req.body === 'string') {
        try {
          req.body = req.body.trim() ? JSON.parse(req.body) : {}
          return next()
        } catch {
          return res.status(400).json({ error: 'Invalid JSON body.' })
        }
      }
      if (Buffer.isBuffer(req.body)) {
        try {
          const text = req.body.toString('utf8').trim()
          req.body = text ? JSON.parse(text) : {}
          return next()
        } catch {
          return res.status(400).json({ error: 'Invalid JSON body.' })
        }
      }
      if (req.body && typeof req.body === 'object') {
        return next()
      }
      return middleware(req, res, next)
    }

  const prefsBody = express.json({ limit: '512kb' })
  const parseSmallJson = makeJsonMiddleware(prefsBody)

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      req.method !== 'GET' &&
      (req.get('X-Artflow') !== '1' ||
        req.get('sec-fetch-site') === 'cross-site')
    )
      return res.sendStatus(403)

    if (
      (req.method === 'GET' && req.path === '/auth/mode') ||
      (req.method === 'POST' && req.path === '/auth/login')
    ) {
      return next()
    }

    const rawAuthHeader = req.get('Authorization') ?? ''
    const cookieToken = readCookie(req, SESSION_COOKIE_NAME)
    let role: Role = 'Admin'
    let authProvider: AccountIdentity['authProvider'] = demo ? 'demo' : 'basic'
    let verifiedJti: string | undefined
    let verifiedExp: number | undefined

    if (rawAuthHeader.startsWith('Bearer ')) {
      const session = verifySessionToken(rawAuthHeader.slice(7).trim())
      if (!session) return res.sendStatus(401)
      role = session.role
      authProvider = 'pin'
      verifiedJti = session.jti
      verifiedExp = session.exp
    } else if (cookieToken) {
      const session = verifySessionToken(cookieToken)
      if (session) {
        role = session.role
        authProvider = 'pin'
        verifiedJti = session.jti
        verifiedExp = session.exp
      } else if (demo && req.get('X-Demo-Role')) {
        const hdrRole = req.get('X-Demo-Role')
        role =
          hdrRole === 'Marketing'
            ? 'Marketing'
            : hdrRole === 'Guest'
              ? 'Guest'
              : 'Admin'
      } else {
        res.setHeader(
          'Set-Cookie',
          `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`,
        )
        return res.sendStatus(401)
      }
    } else if (demo) {
      const hdrRole = req.get('X-Demo-Role')
      role =
        hdrRole === 'Marketing'
          ? 'Marketing'
          : hdrRole === 'Guest'
            ? 'Guest'
            : 'Admin'
    } else {
      const auth = Buffer.from(
        rawAuthHeader.split(' ')[1] ?? '',
        'base64',
      ).toString()
      role = auth.startsWith('marketing:') ? 'Marketing' : 'Admin'
      const secret = process.env[role.toUpperCase() + '_PASSWORD']
      const expected = Buffer.from(role.toLowerCase() + ':' + secret)
      if (
        !secret ||
        expected.length !== Buffer.byteLength(auth) ||
        !timingSafeEqual(expected, Buffer.from(auth))
      ) {
        return res
          .set('WWW-Authenticate', 'Basic realm="ARTFLOW"')
          .sendStatus(401)
      }
    }

    if (store.kind === 'postgres' && role === 'Guest' && req.path.startsWith('/files/'))
      return res.sendStatus(403)
    const isPersonalMutation =
      (req.method === 'PUT' && req.path === '/account/preferences') ||
      (req.method === 'POST' && req.path === '/auth/signout')
    if (req.method !== 'GET' && !isPersonalMutation && role !== 'Marketing')
      return res.sendStatus(403)

    const baseName = demo
      ? role === 'Admin'
        ? 'Demo Admin'
        : role === 'Marketing'
          ? 'Demo Marketing'
          : 'Guest Viewer'
      : process.env[role.toUpperCase() + '_NAME'] ||
        (role === 'Guest' ? 'Guest Viewer' : role)

    const identity: AccountIdentity = {
      id: demo
        ? `demo:${role}`
        : authProvider === 'pin'
          ? `pin:${role.toLowerCase()}`
          : `basic:${role.toLowerCase()}`,
      role,
      name: baseName,
      email:
        role === 'Admin'
          ? 'admin@qfi.qa'
          : role === 'Marketing'
            ? 'marketing@qfi.qa'
            : 'guest@qfi.qa',
      designation:
        role === 'Admin'
          ? 'Operations & Quality Oversight'
          : role === 'Marketing'
            ? 'Brand & Packaging Coordinator'
            : 'Read-Only Workspace Access',
      company: 'Qatar Foods Industries',
      demo,
      authProvider,
    }
    res.locals.identity = identity
    res.locals.sessionJti = verifiedJti
    res.locals.sessionExp = verifiedExp
    res.locals.user = {
      role,
      name: baseName,
      demo,
    } satisfies User
    next()
  })

  app.get('/api/auth/mode', (req, res) => {
    const rawAuth = req.get('Authorization') ?? ''
    const bearer = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : ''
    const cookie = readCookie(req, SESSION_COOKIE_NAME)
    const token = bearer || cookie
    const session = token ? verifySessionToken(token) : null
    if (!session && cookie) {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`,
      )
    }
    res.json({
      demo,
      pinEnabled: isPinEnabledForAnyRole(),
      roles: ['Admin', 'Marketing', 'Guest'] satisfies Role[],
      authenticated: Boolean(session),
      role: session?.role ?? null,
    })
  })

  app.post('/api/auth/login', parseSmallJson, (req, res) => {
    if (!isPinEnabledForAnyRole()) {
      return res.status(403).json({
        error: 'PIN sign-in is disabled. Use HTTP Basic authentication.',
      })
    }
    const rawRole = req.body?.role
    const rawPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : ''
    if (
      typeof rawRole !== 'string' ||
      !PIN_ROLES.includes(rawRole as Role)
    ) {
      return res.status(400).json({ error: 'Select Admin, Marketing, or Guest.' })
    }
    if (!/^\d{4}$/.test(rawPin)) {
      return res.status(400).json({ error: 'Enter a valid 4-digit PIN.' })
    }

    const role = rawRole as Role
    const clientIp = req.ip || req.socket.remoteAddress || 'local'
    const attemptKey = `${clientIp}:${role}`
    const now = Date.now()
    const bucket = pinAttempts.get(attemptKey)
    if (bucket && bucket.resetAt > now && bucket.count >= 5) {
      const waitSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      return res.status(429).json({
        error: `Too many failed attempts. Try again in ${waitSec}s.`,
      })
    }
    if (bucket && bucket.resetAt <= now) {
      pinAttempts.delete(attemptKey)
    }

    if (!verifyRolePin(role, rawPin)) {
      const cur = pinAttempts.get(attemptKey)
      if (!cur || cur.resetAt <= now) {
        pinAttempts.set(attemptKey, { count: 1, resetAt: now + 60_000 })
      } else {
        cur.count += 1
      }
      return res
        .status(401)
        .json({ error: `Incorrect 4-digit PIN for ${role}.` })
    }

    pinAttempts.delete(attemptKey)
    const { token, expiresAt } = issueSessionToken(role)
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttributes(req, maxAgeSec)}`,
    )
    return res.json({ ok: true, token, role, expiresAt })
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
        label: store.kind === 'postgres' ? 'PostgreSQL active' : store.kind === 'sqlite' ? 'SQLite active' : 'In-memory active',
        detail:
          store.kind !== 'memory'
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

  app.get('/api/account/preferences', async (_req, res) => {
    const identity = res.locals.identity as AccountIdentity
    const stored = await store.getAccountPrefs(identity.id)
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
    parseSmallJson,
    async (req, res) => {
      const identity = res.locals.identity as AccountIdentity
      const badKey = hasPrivilegedKey(req.body)
      if (badKey) {
        return res.status(403).json({
          error: `Cannot modify protected account field: ${badKey}`,
        })
      }
      const existing =
        (await store.getAccountPrefs(identity.id))?.preferences ??
        defaultPreferencesFor(identity)
      const merged = validateAndMergePreferences(req.body, existing)
      if (!merged.ok) {
        return res.status(400).json({ error: merged.error })
      }
      const saved = await store.saveAccountPrefs(identity.id, merged.value)
      res.json({
        identity,
        preferences: saved.preferences,
        integrations: buildIntegrations(),
        version: APP_VERSION,
        updatedAt: saved.updatedAt,
      })
    },
  )

  app.post('/api/auth/signout', (req, res) => {
    const identity = res.locals.identity as AccountIdentity
    if (
      typeof res.locals.sessionJti === 'string' &&
      typeof res.locals.sessionExp === 'number'
    ) {
      revokedTokens.set(res.locals.sessionJti, res.locals.sessionExp)
    }
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`,
    )
    res.json({ ok: true, authProvider: identity.authProvider })
  })

  const dailyBrief = createDailyBrief()
  app.get('/api/daily-brief', async (req, res) => {
    if (res.locals.user.role !== 'Admin' || demo || req.get('X-Artflow') !== '1')
      return res.sendStatus(403)
    const projects = await store.listProjects()
    res.json(await dailyBrief(projects, Date.now()))
  })

  function isHttpsUrl(url?: string): boolean {
    if (!url) return false
    try {
      return new URL(url.trim()).protocol === 'https:'
    } catch {
      return false
    }
  }

  function isMasterArtworkStage(p: Project, v?: Proof): boolean {
    const type = v?.type?.toLowerCase() || ''
    if (
      type.includes('cylinder') ||
      type.includes('cromalin') ||
      type.includes('digital')
    ) {
      return false
    }
    if (type.includes('artwork')) return true
    return !p.workflow || p.workflow.workflowType === 'artwork'
  }

  function isApprovedMasterVersion(
    p: Project,
    versions: Proof[],
    verIndex: number,
  ): boolean {
    if (!versions.length) {
      return (
        isMasterArtworkStage(p, undefined) &&
        !p.state &&
        Boolean(p.signed || p.closed)
      )
    }
    const v = versions[verIndex]
    if (!v || !isMasterArtworkStage(p, v)) return false
    const isLatest = verIndex === versions.length - 1
    if (isLatest) {
      return !p.state && Boolean(p.signed || p.closed)
    }
    const rejected = v.gates.some((g) => g.status === 'Rejected')
    const gatesApproved =
      v.gates.length > 0 && v.gates.every((g) => g.status === 'Approved')
    return !rejected && gatesApproved
  }

  function isApprovedMasterFileForGuest(
    projects: Project[],
    fileId: string,
  ): boolean {
    if (!fileId) return false
    for (const p of projects) {
      const hasApprovedRoot = p.items.length
        ? p.items.some((item) => isApprovedMasterVersion(p, item.versions, 0))
        : isApprovedMasterVersion(p, [], 0)
      if (hasApprovedRoot && p.workflow?.attachmentId) {
        if (fileId === p.workflow.attachmentId) return true
        if (
          fileId === p.workflow.attachmentId + '-thumb' &&
          (!p.items.length || p.items.some((it) => Boolean(it.versions[0]?.thumbnail)))
        ) {
          return true
        }
      }
      for (const item of p.items) {
        for (let i = 0; i < item.versions.length; i++) {
          const v = item.versions[i]
          if (!v || !isApprovedMasterVersion(p, item.versions, i)) continue
          if (
            v.file &&
            (fileId === v.file || (Boolean(v.thumbnail) && fileId === v.file + '-thumb'))
          ) {
            return true
          }
        }
      }
    }
    return false
  }

  function sanitizeProjectForGuest(p: Project): Project {
    const cleanGate = (g: Gate): Gate => ({
      owner: g.owner,
      start: g.start,
      due: g.due,
      status: g.status,
      end: g.end,
    })
    const hasApprovedMasterRoot = p.items.length
      ? p.items.some((item) => isApprovedMasterVersion(p, item.versions, 0))
      : isApprovedMasterVersion(p, [], 0)
    return {
      ...p,
      items: p.items.map((item) => ({
        name: item.name,
        versions: item.versions.map((v, verIndex) => {
          const allowMasterMedia = isApprovedMasterVersion(p, item.versions, verIndex)
          return {
            sample: v.sample,
            type: v.type,
            at: v.at,
            ...(allowMasterMedia && v.file ? { file: v.file } : {}),
            ...(allowMasterMedia && v.image !== undefined ? { image: v.image } : {}),
            ...(allowMasterMedia && v.thumbnail !== undefined
              ? { thumbnail: v.thumbnail }
              : {}),
            gates: v.gates.map(cleanGate),
            correction: v.correction ? cleanGate(v.correction) : undefined,
          }
        }),
      })),
      log: p.log.map((entry) => ({
        label: entry.label.split(' · ')[0] || entry.label,
        at: entry.at,
        recorded: entry.recorded,
        operator: '',
        item: entry.item,
        version: entry.version,
      })),
      workflow: p.workflow
        ? {
            workflowType: p.workflow.workflowType,
            artworkSubtype: p.workflow.artworkSubtype,
            proofSubtype: p.workflow.proofSubtype,
            priority: p.workflow.priority,
            packSize: p.workflow.packSize,
            stageVersion: p.workflow.stageVersion,
            subcategory: p.workflow.subcategory,
            packaging: p.workflow.packaging,
            productCategory: p.workflow.productCategory,
            artworkChannel: p.workflow.artworkChannel,
            subStatus: p.workflow.subStatus,
            referenceCode: p.workflow.referenceCode,
            selectedReviewDepts: p.workflow.selectedReviewDepts,
            historical: p.workflow.historical,
            designFirst: p.workflow.designFirst,
            previousId: p.workflow.previousId,
            ...(hasApprovedMasterRoot && p.workflow.attachmentId
              ? { attachmentId: p.workflow.attachmentId }
              : {}),
            ...(hasApprovedMasterRoot && isHttpsUrl(p.workflow.attachmentLink)
              ? { attachmentLink: p.workflow.attachmentLink }
              : {}),
          }
        : undefined,
    }
  }

  app.get('/api/projects', async (_req, res) => {
    const isGuest = res.locals.user.role === 'Guest'
    if (store.kind === 'postgres' && isGuest) {
      return res.json({
        user: res.locals.user,
        library: [],
        libraryDemo: true,
        projects: examples(Date.now()).map(sanitizeProjectForGuest),
        logo: false,
        now: Date.now(),
      })
    }
    const rawProjects = await store.listProjects()
    res.json({
      user: res.locals.user,
      library: isGuest ? [] : await store.registrations(),
      temporaryStorage: Boolean(
        process.env.VERCEL && !demo && store.kind !== 'postgres',
      ),
      libraryDemo: demo && !empty,
      projects: isGuest ? rawProjects.map(sanitizeProjectForGuest) : rawProjects,
      logo: existsSync('dist/qfi.png') || existsSync('public/qfi.png'),
      now: Date.now(),
    })
  })

  app.get('/api/files/:id', async (req, res) => {
    if (res.locals.user.role === 'Guest') {
      const projects = await store.listProjects()
      if (!isApprovedMasterFileForGuest(projects, req.params.id)) {
        return res.sendStatus(403)
      }
    }
    const file = await store.getFile(req.params.id)
    if (!file) return res.sendStatus(404)
    res
      .set('X-Content-Type-Options', 'nosniff')
      .set('Content-Security-Policy', 'sandbox')
      .type(file.mime)
      .send(file.content)
  })

  async function storeFile(tx: Tx, id: string, data: string, thumb = false) {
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
      bytes.length > 0 && bytes.length <= (thumb ? 100000 : 5 * 1024 * 1024),
      'Invalid file size',
    )
    await tx.saveFile(id, match[1], bytes)
    return bytes.length
  }

  const jsonBody = express.json({ limit: '12mb' })
  const parseLargeJson = makeJsonMiddleware(jsonBody)
  app.use('/api/drafts',(req,res,next)=>res.locals.user.role==='Marketing'?next():res.sendStatus(403))
  app.get('/api/drafts',async(_req,res)=>res.json(await store.drafts()))
  app.get('/api/drafts/:id',async(req,res)=>{
    const row=await store.draft(req.params.id)
    if(!row)return res.sendStatus(404)
    res.json(row)
  })
  app.delete('/api/drafts/:id',async(req,res)=>{
    await store.removeDraft(req.params.id)
    res.sendStatus(204)
  })
  app.post('/api/drafts',parseLargeJson,async(req,res)=>{
    const {form,files}=req.body||{}
    if (!form || !['title','request','sku','brand','workflowType','company','supplier'].every(k=>typeof form[k]==='string') ||
        !Array.isArray(form.selectedDepts) || !Array.isArray(form.touched) ||
        !Array.isArray(files) || files.length>10 || files.some(f=>{
          if (!f || typeof f.name!=='string'||typeof f.data!=='string') return true
          const match=/^data:([a-z]+\/[a-z0-9]+);base64,([\w+/=]+)$/.exec(f.data)
          return !match || !mediaTypes.includes(match[1]) || Buffer.byteLength(match[2],'base64')>5*1024*1024
        }) || files.reduce((size,f)=>size+Buffer.byteLength(f.data.split(',')[1],'base64'),0)>8*1024*1024)
      return res.status(400).json({error:'Check draft fields and file sizes.'})
    const id=randomUUID()
    await store.saveDraft(id,((typeof req.body.title==='string'&&req.body.title)||form.title||form.sku||form.request||'Untitled').slice(0,120),{form,files})
    res.json({id})
  })
  app.delete('/api/projects/:id', async (req, res) => {
    if (res.locals.user.role !== 'Marketing') return res.sendStatus(403)
    const targetId = String(req.params.id || '').trim()
    if (!targetId || targetId.length > 128) {
      return res.status(400).json({ error: 'Invalid workflow identifier.' })
    }
    try {
      const outcome = await store.transaction(async (tx: Tx) => {
        const existing = await tx.getProject(targetId)
        if (!existing) return { status: 404 as const, error: 'Workflow not found.' }
        const allProjects = await tx.listProjects()
        const check = canDeleteProject(existing, allProjects)
        if (!check.ok) {
          return { status: 409 as const, error: check.reason || 'Workflow cannot be deleted.' }
        }
        const candidateFiles = projectFileIds(existing)
        await tx.deleteProject(existing.id)
        if (candidateFiles.length) {
          const retainedFiles = new Set<string>()
          for (const proj of allProjects) {
            if (proj.id === existing.id) continue
            for (const fId of projectFileIds(proj)) retainedFiles.add(fId)
          }
          for (const fId of candidateFiles) {
            if (!retainedFiles.has(fId)) await tx.deleteFile(fId)
          }
        }
        return { status: 200 as const, id: existing.id }
      })
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({ error: outcome.error })
      }
      return res.json({ ok: true, id: outcome.id })
    } catch (e) {
      if (store.kind === 'postgres' && e instanceof Error && 'code' in e) {
        return res
          .status(503)
          .json({ error: 'Database write failed. No changes were saved.' })
      }
      return res
        .status(400)
        .json({ error: e instanceof Error ? e.message : 'Unable to delete workflow' })
    }
  })
  app.post(
    '/api/projects',
    parseLargeJson,
    async (req, res) => {
    try {
      const saved = await store.transaction(async (tx: Tx) => {
        if(req.body?.kind==='assign-code')return assignProduct(tx,req.body.productId,req.body.sku,res.locals.user.name)
        if (req.body?.kind === 'register') {
          const samples =
            demo && !empty
              ? sampleLibrary(Date.now())
              : { records: [], projects: [] }
          const directory = catalog(
            [...samples.records, ...await tx.registrations()],
            [...await tx.listProjects(), ...samples.projects],
          )
          const record = validateRecord(req.body.fields || {}, directory)
          if(record.kind==='product')record.productId=randomUUID()
          await tx.register(record)
          return record
        }
        const envelope:Command = req.body
        const batch=envelope.batch
        if(!batch)return saveOne(envelope)
        requireValid(envelope.kind==='create'&&/^BAT-[A-F0-9]{16}$/.test(batch.id),'Invalid batch reference ID.')
        requireValid(Array.isArray(batch.rows)&&batch.rows.length>=2&&batch.rows.length<=25,'Select 2–25 SKUs for a batch.')
        const fingerprint=createHash('sha256').update(JSON.stringify(batch.rows)).digest('hex')
        const previous=(await tx.listProjects()).filter(p=>p.workflow?.batchId===batch.id)
        if(previous.length) {
          requireValid(previous.length===batch.rows.length&&previous.every(p=>p.workflow?.batchFingerprint===fingerprint),'This batch reference is already in use. Check Spotlight.')
          return previous[0]
        }
        if(envelope.draftId)requireValid(await tx.draft(envelope.draftId),'This draft has already been launched or deleted.')
        const ids=new Set<string>()
        const created:Project[]=[]
        for(const [i,row] of batch.rows.entries()){
          try {
            requireValid(row?.kind==='create'&&!row.id&&!row.draftId&&!row.batch&&row.fields?.category==='Labels'&&row.meta&&['artwork','digital_proof','cromalin','cylinder_proof'].includes(row.meta.workflowType||''),'Invalid SKU entry')
            requireValid(row.fields.brand?.trim()&&row.fields.title?.trim()&&row.meta.selectedReviewDepts?.length,'Complete the brand, title and review departments')
            requireValid(row.file||row.meta.attachmentLink||(row.meta.workflowType==='artwork'&&row.meta.designFirst),'Attach a proof or request Design first')
            row.meta.referenceCode='WF-'+batch.id.slice(4)+'-'+String(i+1).padStart(2,'0')
            const savedRow=await saveOne(row,batch.id)
            requireValid(savedRow.productId&&!ids.has(savedRow.productId),'Duplicate product')
            ids.add(savedRow.productId)
            created.push(savedRow)
          }catch(error){
            if(error instanceof Error&&'code' in error)throw error
            throw Error('SKU '+(i+1)+' · '+(error instanceof Error?error.message:'Invalid entry'))
          }
        }
        if(envelope.draftId)await tx.removeDraft(envelope.draftId)
        return created[0]

        async function saveOne(c:Command,batchId?:string){
        const existing = c.id ? await tx.getProject(c.id) : undefined
        if (c.kind === 'create' && c.id) requireValid(existing, 'Previous stage unavailable')
        const linked = c.kind === 'create' && c.id
          ? advance(existing!, c, res.locals.user.name)
          : undefined
        const p: Project = linked?.child ?? apply(existing, c, res.locals.user.name)
        if (c.kind === 'decision' && c.file) {
          const gate = current(p.items[c.item ?? 0])?.gates.find(g => g.owner === c.fields.owner)
          requireValid(gate?.evidence, 'Decision attachment missing')
          await storeFile(tx, gate.evidence.id, c.file)
        }
        if(c.kind==='create'&&!linked){
          if(c.draftId)requireValid(await tx.draft(c.draftId),'This draft has already been launched or deleted.')
          requireValid(!c.meta?.sharedFrom, 'Select the source artwork in the Library.')
          await bindProduct(tx,p,c)
          if (p.workflow?.previousId && p.workflow.workflowType === 'digital_proof') {
            const source = await tx.getProject(p.workflow.previousId)
            requireValid(source, 'Source workflow unavailable.')
            const updated = linkSource(p, source, c.fields.artworkVersion)
            if (updated) await tx.saveProject(updated)
          }
          if(batchId&&p.workflow){
            p.workflow.batchId=batchId
            p.workflow.batchFingerprint=fingerprint
            p.log.push({label:'Batch launched · '+batchId,at:p.registered,recorded:Date.now(),operator:res.locals.user.name})
          }
        }
        if ((c.kind === 'upload' || c.kind === 'create' || c.kind === 'revise') && c.file) {
          const id =
            c.kind === 'upload' || c.kind === 'revise'
              ? current(p.items[c.item ?? 0])?.file
              : p.workflow?.attachmentId
          if (!id) throw new Error('Attachment requires a workflow or proof')
          let size = await storeFile(tx, id, c.file)
          if (c.kind === 'create') {
            for (const [i, {id}] of (p.workflow?.additionalAttachments || []).entries()) {
              size += await storeFile(tx, id, c.additionalFiles![i].data)
            }
            requireValid(size <= 8 * 1024 * 1024, 'Maximum total attachment size is 8 MB')
          }
          if (c.thumb) await storeFile(tx, id + '-thumb', c.thumb, true)
        }
        if (linked) await tx.saveProject(linked.parent)
        await tx.saveProject(p)
        if(c.kind==='create'&&!linked&&c.draftId)await tx.removeDraft(c.draftId)
        return p
        }
      })
      res.json(saved)
    } catch (e) {
      if (store.kind === 'postgres' && e instanceof Error && 'code' in e) {
        if (e.code === '23505') return res.status(409).json({error:'Itemcode or supplier already exists.'})
        return res.status(503).json({error:'Database write failed. No changes were saved.'})
      }
      res
        .status(400)
        .json({ error: e instanceof Error ? e.message : 'Unable to save' })
    }
  })

  app.post(
    '/api/workflow/extract',
    parseSmallJson,
    async (req, res) => {
      const requestText =
        typeof req.body?.request === 'string' ? req.body.request.trim() : ''
      if (!requestText || requestText.length > 12000) {
        return res.status(400).json({
          error: !requestText
            ? 'Enter or record request details before extracting.'
            : 'Request text exceeds the 12,000 character limit.',
        })
      }

      const samples =
        demo && !empty
          ? sampleLibrary(Date.now())
          : { records: [], projects: [] }
      const projects = [...await store.listProjects(), ...samples.projects]
      const directory = catalog(
        [...samples.records, ...await store.registrations()],
        projects,
      )
      const hints: CatalogHints = {
        companies: [...new Set([...collectKnownCompanies(projects),...directory.products.map(p=>p.company).filter(Boolean)])],
        brands: [...new Set([...collectKnownBrands(projects),...directory.products.map(p=>p.brand).filter(Boolean)])],
        suppliers: [
          ...new Set([
            ...collectKnownSuppliers(projects),
            ...directory.suppliers.map((s) => s.name),
          ]),
        ],
        products: directory.products.filter(p=>p.sku).map((p) => ({
          sku: p.sku,
          title: p.title,
          brand: p.brand,
          company: p.company,
          pack: p.pack,
          category: p.category,
          packaging: p.packaging,
        })),
      }

      const result = await extractWorkflowFromRequest(requestText, hints)
      return res.json(result)
    },
  )

  app.use('/api', (_req, res) => res.sendStatus(404))

  return { app, dev, demo, storeKind: store.kind }
}
