import { databaseUri, startupError } from './startup.ts'
import { X509Certificate } from 'node:crypto'
import tls from 'node:tls'
import { Pool } from 'pg'
import { key, type RecordData } from '../src/libraryData.ts'
import { isInternalDesignName, type Project } from '../src/domain.ts'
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
      const [row] = await q(
        'insert into artflow.products(product_id,code,body) values($1,$2,$3)' +
          (existing ? ' on conflict(code) do nothing' : '') +
          ' returning product_id',
        [
          r.productId || crypto.randomUUID(),
          key(r.sku) || null,
          JSON.stringify(r),
        ],
      )
      const id =
        row?.product_id ??
        (
          await q('select product_id from artflow.products where code=$1', [
            key(r.sku),
          ])
        )[0].product_id
      if (r.supplier) await allocate(id, r.supplier)
      return id as string
    }
  }
  async function allocate(id: string, name: string) {
    await q(
      'insert into artflow.allocations(product_id,name_key) values($1,$2) on conflict do nothing',
      [id, key(name)],
    )
  }
  const readProjects =
    "select body || jsonb_strip_nulls(jsonb_build_object('productId',product_id)) as body from artflow.projects"
  return {
    register,
    async assignCode(id: string, sku: string) {
      const rows = await q(
        "update artflow.products set code=$2, body=jsonb_set(body,'{sku}',to_jsonb($3::text)), synced_at=null where product_id=$1 and code is null returning product_id",
        [id, key(sku), sku],
      )
      if (!rows.length)
        throw Error('Product already assigned or missing. Refresh the Library.')
    },
    async drafts() {
      return q(
        'select id,title,updated_at from artflow.workflow_drafts order by updated_at desc',
      )
    },
    async draft(id: string) {
      return (
        await q('select body from artflow.workflow_drafts where id=$1', [id])
      )[0]?.body
    },
    async saveDraft(id: string, title: string, body: unknown) {
      await q(
        'insert into artflow.workflow_drafts(id,title,body) values($1,$2,$3)',
        [id, title, JSON.stringify(body)],
      )
    },
    async removeDraft(id: string) {
      await q('delete from artflow.workflow_drafts where id=$1', [id])
    },
    registrations: async () =>
      (
        await q(
          "select body || jsonb_build_object('productId',product_id) as body from artflow.products union all select body from artflow.suppliers",
        )
      ).map((r) => r.body as RecordData),
    listProjects: async () =>
      (await q(readProjects + ' order by updated_at desc')).map(
        (r) => r.body as Project,
      ),
    getProject: async (id: string) =>
      (await q(readProjects + ' where id=$1 for update', [id]))[0]?.body as
        Project | undefined,
    async saveProject(p: Project) {
      const w = p.workflow
      const externalSupplier =
        p.supplier && !isInternalDesignName(p.supplier) ? p.supplier.trim() : ''
      if (externalSupplier)
        await register(
          {
            kind: 'supplier',
            name: externalSupplier,
            contact: '',
            email: '',
            phone: '',
          },
          true,
        )
      if (p.productId) {
        if (externalSupplier) await allocate(p.productId, externalSupplier)
      } else if (p.sku)
        p.productId = await register(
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
            supplier: externalSupplier,
          },
          true,
        )
      await q(
        'insert into artflow.projects(id,product_id,name_key,body) values($1,$2,$3,$4) on conflict(id) do update set body=excluded.body,updated_at=now()',
        [p.id, p.productId || null, externalSupplier ? key(externalSupplier) : null, JSON.stringify(p)],
      )
      if (w?.sharedFrom?.artworkId && externalSupplier) {
        const [{ exists }] = await q(
          "select to_regclass('artflow.artwork_shares') is not null as exists",
        )
        if (exists) {
          await q(
            `insert into artflow.artwork_shares(
              id, product_id, artwork_project_id, artwork_version, supplier_key, proof_project_id, artwork_file_id, shared_at
            ) values($1,$2,$3,$4,$5,$6,$7,$8)
            on conflict(proof_project_id) do update set
              artwork_project_id=excluded.artwork_project_id,
              artwork_version=excluded.artwork_version,
              artwork_file_id=excluded.artwork_file_id,
              shared_at=excluded.shared_at`,
            [
              `${p.id}:v${w.sharedFrom.artworkVersion}`,
              p.productId || null,
              w.sharedFrom.artworkId,
              w.sharedFrom.artworkVersion,
              key(externalSupplier),
              p.id,
              w.sharedFrom.artworkFileId || null,
              w.sharedFrom.sharedAt || p.received || p.registered,
            ],
          )
        }
      }
    },
    async deleteProject(id: string) {
      await q('delete from artflow.history where project_id=$1', [id])
      await q('delete from artflow.projects where id=$1', [id])
    },
    async saveFile(id: string, mime: string, content: Buffer) {
      await q('insert into artflow.files values($1,$2,$3)', [id, mime, content])
    },
    async deleteFile(id: string) {
      await q('delete from artflow.files where id=$1', [id])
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
    await db.query('select product_id from artflow.products limit 0')
  } catch (err) {
    await db.close()
    if ((err as { code?: string }).code === '42703')
      throw startupError('DB_PHASE1')
    throw err
  }
  return {
    ...pgRecords(db.query),
    kind: 'postgres' as const,
    transaction: <T>(fn: (tx: ReturnType<typeof pgRecords>) => Promise<T>) =>
      db.transaction(async (q) => {
        // Serialize launches, assignments and revisions across serverless instances.
        await q('select pg_advisory_xact_lock(49071182)')
        return fn(pgRecords(q))
      }),
  }
}
