import express from 'express'
import { mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import {
  apply,
  current,
  requireValid,
  type User,
  type Command,
  type Project,
} from '../src/domain.ts'
import { examples } from './examples.ts'

export type AppOptions = {
  dev?: boolean
  demo?: boolean
  empty?: boolean
  dbPath?: string
}

type Store = {
  kind: 'sqlite' | 'memory'
  listProjects: () => Project[]
  getProject: (id: string) => Project | undefined
  saveProject: (p: Project) => void
  getFile: (id: string) => { mime: string; content: Buffer } | undefined
  saveFile: (id: string, mime: string, content: Buffer) => void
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
      'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, mime TEXT, content BLOB)',
    )
    const saveStmt = db.prepare('INSERT OR REPLACE INTO projects VALUES (?,?)')
    const listStmt = db.prepare('SELECT body FROM projects ORDER BY rowid DESC')
    const getStmt = db.prepare('SELECT body FROM projects WHERE id=?')
    const fileGetStmt = db.prepare('SELECT mime, content FROM files WHERE id=?')
    const fileSaveStmt = db.prepare('INSERT OR REPLACE INTO files VALUES (?,?,?)')
    return {
      kind: 'sqlite',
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
    const projects = new Map<string, Project>()
    const files = new Map<string, { mime: string; content: Buffer }>()
    return {
      kind: 'memory',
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
    if (req.method !== 'GET' && role !== 'Marketing') return res.sendStatus(403)
    res.locals.user = {
      role,
      name: demo
        ? 'Demo ' + role
        : process.env[role.toUpperCase() + '_NAME'] || role,
      demo,
    } satisfies User
    next()
  })

  app.get('/api/projects', (_req, res) => {
    res.json({
      user: res.locals.user,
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
      /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([\w+/=]+)$/.exec(
        data,
      )
    requireValid(
      match && (!thumb || match[1] === 'image/jpeg'),
      'Invalid file type',
    )
    const bytes = Buffer.from(match[2], 'base64')
    requireValid(
      bytes.length > 0 && bytes.length <= (thumb ? 100000 : 8 * 1024 * 1024),
      'Invalid file size',
    )
    store.saveFile(id, match[1], bytes)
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
        const c: Command = req.body
        const existing = c.id ? store.getProject(c.id) : undefined
        const p: Project = apply(existing, c, res.locals.user.name)
        if ((c.kind === 'upload' || c.kind === 'create') && c.file) {
          const id =
            c.kind === 'upload'
              ? current(p.items[c.item!])?.file
              : p.workflow?.attachmentId
          if (!id) throw new Error('Attachment requires a workflow or proof')
          storeFile(id, c.file)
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
