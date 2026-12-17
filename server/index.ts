import { createServer } from 'node:http'
import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync } from 'node:fs'
import { timingSafeEqual } from 'node:crypto'
import {
  apply,
  current,
  requireValid,
  type User,
  type Command,
  type Project,
} from '../src/domain.ts'

const dev = process.argv.includes('--dev')
const demo = dev
const path = process.env.ARTFLOW_DB || 'data/artflow.sqlite'
if (!demo && !process.env.ADMIN_PASSWORD && !process.env.MARKETING_PASSWORD)
  throw Error(
    'Configure ADMIN_PASSWORD or MARKETING_PASSWORD before starting the operational server.',
  )
if (!demo) mkdirSync('data', { recursive: true })
const db = new DatabaseSync(demo ? ':memory:' : path)
db.exec(
  'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, mime TEXT, content BLOB)',
)
const save = db.prepare('INSERT OR REPLACE INTO projects VALUES (?,?)')
if (demo && !process.argv.includes('--empty')) {
  for (const p of (await import('./examples.ts')).examples(Date.now()))
    save.run(p.id, JSON.stringify(p))
}
const app = express()
app.disable('x-powered-by')
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (
    req.method !== 'GET' &&
    (req.get('X-Artflow') !== '1' || req.get('sec-fetch-site') === 'cross-site')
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
  const projects = db
    .prepare('SELECT body FROM projects ORDER BY rowid DESC')
    .all()
    .map((r) => JSON.parse(String(r.body)))
  res.json({
    user: res.locals.user,
    projects,
    logo: existsSync((dev ? 'public' : 'dist') + '/qfi.png'),
    now: Date.now(),
  })
})
app.get('/api/files/:id', (req, res) => {
  const file = db.prepare('SELECT * FROM files WHERE id=?').get(req.params.id)
  if (!file) return res.sendStatus(404)
  res
    .set('X-Content-Type-Options', 'nosniff')
    .set('Content-Security-Policy', 'sandbox')
    .type(String(file.mime))
    .send(Buffer.from(file.content as Uint8Array))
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
  db.prepare('INSERT INTO files VALUES (?,?,?)').run(id, match[1], bytes)
}
app.post('/api/projects', express.json({ limit: '12mb' }), (req, res) => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const c: Command = req.body
    const row =
      c.id && db.prepare('SELECT body FROM projects WHERE id=?').get(c.id)
    const p: Project = apply(
      row ? JSON.parse(String(row.body)) : undefined,
      c,
      res.locals.user.name,
    )
    if ((c.kind === 'upload' || c.kind === 'create') && c.file) {
      const id =
        c.kind === 'upload'
          ? current(p.items[c.item!])?.file
          : p.workflow?.attachmentId
      if (!id) throw new Error('Attachment requires a workflow or proof')
      storeFile(id, c.file)
      if (c.thumb) storeFile(id + '-thumb', c.thumb, true)
    }
    save.run(p.id, JSON.stringify(p))
    db.exec('COMMIT')
    res.json(p)
  } catch (e) {
    db.exec('ROLLBACK')
    res
      .status(400)
      .json({ error: e instanceof Error ? e.message : 'Unable to save' })
  }
})
app.use('/api', (_req, res) => res.sendStatus(404))
const httpServer = createServer(app)
if (dev) {
  const vite = await import('vite')
  const server = await vite.createServer({
    server: {
      middlewareMode: true,
      hmr: { server: httpServer },
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/data/**',
          '**/*.sqlite*',
          '**/server/**',
        ],
      },
    },
  })
  app.use(server.middlewares)
} else {
  app.use(express.static('dist'))
  app.get(['/', '/activity', '/analytics', '/master'], (_req, res) =>
    res.sendFile('index.html', { root: 'dist' }),
  )
}
httpServer.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || '0.0.0.0',
  () =>
    console.log(
      'ARTFLOW listening',
      demo ? '· Demo mode' : '· Authentication required',
    ),
)
