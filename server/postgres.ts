import { databaseUri, startupError } from './startup.ts'
import { X509Certificate } from 'node:crypto'
import tls from 'node:tls'
import { Pool } from 'pg'
import { key, type RecordData } from '../src/libraryData.ts'
import type { Project } from '../src/domain.ts'
import type { AccountPreferences } from '../src/account.ts'

export type Sql = (
  sql: string,
  params?: unknown[],
) => Promise<Record<string, any>[]>
// pg parses connectionString last. A URL sslmode would silently replace ssl.ca.
export function connectionOptions(
  input: string,
  ca = process.env.ARTFLOW_DATABASE_CA,
) {
  const connectionString = databaseUri(input)
  if (!ca?.trim()) return { connectionString }
  const url = new URL(connectionString)
  const pem = ca.trim().replace(/(?:\\r)?\\n/g, '\n')
  const blocks = pem.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
  )
  if (!blocks || blocks.join('').replace(/\s/g, '') !== pem.replace(/\s/g, ''))
    throw startupError('DB_CA_CONFIG')
  try {
    for (const block of blocks) {
      if (!new X509Certificate(block).ca) throw startupError('DB_CA_CONFIG')
    }
  } catch {
    throw startupError('DB_CA_CONFIG')
  }
  for (const param of [
    'ssl',
    'sslmode',
    'sslcert',
    'sslkey',
    'sslrootcert',
    'uselibpqcompat',
  ])
    url.searchParams.delete(param)
  const roots = tls.getCACertificates?.('default') ?? tls.rootCertificates
  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ca: [...roots, ...blocks] },
  }
}

export function database(url: string) {
  const pool = new Pool({
    ...connectionOptions(url),
    max: 3,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  })
  pool.on('error', () => console.error('ARTFLOW database connection lost'))
  const query: Sql = async (sql, args) => (await pool.query(sql, args)).rows
  async function transaction<T>(fn: (q: Sql) => Promise<T>) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      const result = await fn(
        async (sql, args) => (await client.query(sql, args)).rows,
      )
      await client.query('commit')
      return result
    } catch (err) {
      await client.query('rollback')
      throw err
    } finally {
      client.release()
    }
  }
  return { query, transaction, close: () => pool.end() }
}
export function pgRecords(q: Sql) {
  async function register(r: RecordData, existing = false) {
    if (r.kind === 'supplier') {
      const id = r.supplierId || 'SUP-' + crypto.randomUUID()
      await q(
        'insert into artflow.suppliers(name_key,supplier_id,body) values($1,$2,$3)' +
          (existing ? ' on conflict(name_key) do nothing' : ''),
        [key(r.name), id, JSON.stringify({ ...r, supplierId: id })],
      )
    } else {
      await q(
        'insert into artflow.products(code,body) values($1,$2)' +
          (existing ? ' on conflict(code) do nothing' : ''),
        [key(r.sku), JSON.stringify(r)],
      )
      if (r.supplier) await allocate(r.sku, r.supplier)
    }
  }
  async function allocate(sku: string, name: string) {
    await q(
      'insert into artflow.allocations values($1,$2) on conflict do nothing',
      [key(sku), key(name)],
    )
  }
  return {
    register,
    registrations: async () =>
      (
        await q(
          'select body from artflow.products union all select body from artflow.suppliers',
        )
      ).map((r) => r.body as RecordData),
    listProjects: async () =>
      (
        await q('select body from artflow.projects order by updated_at desc')
      ).map((r) => r.body as Project),
    getProject: async (id: string) =>
      (
        await q('select body from artflow.projects where id=$1 for update', [
          id,
        ])
      )[0]?.body as Project | undefined,
    async saveProject(p: Project) {
      const w = p.workflow
      if (p.supplier)
        await register(
          {
            kind: 'supplier',
            name: p.supplier,
            contact: '',
            email: '',
            phone: '',
          },
          true,
        )
      if (p.sku)
        await register(
          {
            kind: 'product',
            sku: p.sku,
            title: p.title,
            company: p.company,
            brand: p.brand,
            category: w?.productCategory || '',
            subcategory: w?.subcategory || '',
            pack: w?.packSize || '',
            packaging: w?.packaging || '',
            supplier: p.supplier,
          },
          true,
        )
      await q(
        'insert into artflow.projects(id,code,name_key,body) values($1,$2,$3,$4) on conflict(id) do update set body=excluded.body,updated_at=now()',
        [p.id, key(p.sku) || null, key(p.supplier) || null, JSON.stringify(p)],
      )
    },
    async saveFile(id: string, mime: string, content: Buffer) {
      await q('insert into artflow.files values($1,$2,$3)', [id, mime, content])
    },
    async getFile(id: string) {
      const row = (
        await q('select mime,content from artflow.files where id=$1', [id])
      )[0]
      return row
        ? { mime: String(row.mime), content: Buffer.from(row.content) }
        : undefined
    },
    async getAccountPrefs(id: string) {
      const r = (
        await q('select * from artflow.preferences where id=$1', [id])
      )[0]
      return r
        ? {
            preferences: r.preferences as AccountPreferences,
            updatedAt: Number(r.updated_at),
          }
        : undefined
    },
    async saveAccountPrefs(id: string, preferences: AccountPreferences) {
      const updatedAt = Date.now()
      await q(
        'insert into artflow.preferences values($1,$2,$3) on conflict(id) do update set preferences=excluded.preferences,updated_at=excluded.updated_at',
        [id, JSON.stringify(preferences), updatedAt],
      )
      return { preferences, updatedAt }
    },
  }
}
export async function postgresStore(url: string) {
  const db = database(url)
  try {
    await db.query('select code from artflow.products limit 0')
  } catch (err) {
    await db.close()
    throw err
  }
  return {
    ...pgRecords(db.query),
    kind: 'postgres' as const,
    transaction: <T>(fn: (tx: ReturnType<typeof pgRecords>) => Promise<T>) =>
      db.transaction((q) => fn(pgRecords(q))),
  }
}
