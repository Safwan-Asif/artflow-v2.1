import { key, type RecordData } from '../src/libraryData.ts'
import { pgRecords, type Sql } from './postgres.ts'

export const headers = [
  'Itemcode|SKU Desc|SKU Size|Category|Sub Category|Variant|Segment|Brand/Sub-brand|Promo/ Regular SKU|Company|Packaging Type|SKU Status|Created At|Updated At'.split(
    '|',
  ),
  'Supplier ID|Supplier Name|Status|Created At|Updated At'.split('|'),
]
export const tabs = ['PRODUCT_MASTER', 'SUPPLIER_MASTER']
export type Change = {
  tab: number
  row?: number
  column: number
  values: string[]
}
const fields = (r: RecordData) =>
  r.kind === 'product'
    ? [
        r.sku,
        r.title,
        r.pack,
        r.category,
        r.subcategory,
        r.variant || '',
        r.segment || '',
        r.brand,
        r.promo || '',
        r.company,
        r.packaging,
        r.status || 'Active',
      ]
    : [r.supplierId || '', r.name, r.status || 'Active']
const identity = (r: RecordData) =>
  r.kind === 'product' ? key(r.sku) : key(r.name)

export async function syncMaster(
  q: Sql,
  sheets: string[][][],
  write?: (ops: Change[]) => Promise<void>,
) {
  const additions: RecordData[] = [],
    changes: Change[] = []
  const done: { tab: number; id: string }[] = []
  const stamp = new Date().toISOString()
  for (const [tab, table] of ['products', 'suppliers'].entries()) {
    const rows = sheets[tab]
    if (!headers[tab].every((v, i) => rows?.[0]?.[i] === v))
      throw Error('Wrong headers on ' + tabs[tab])
    const existing = new Map(
      (await q('select body,created_at,synced_at from artflow.' + table + (tab ? '' : ' where code is not null'))).map(
        (r) => [identity(r.body), r],
      ),
    )
    const seen = new Set<string>()
    const supplierIds = new Map(
      [...existing].map(([id, r]) => [key(r.body.supplierId || ''), id]),
    )
    for (let i = 1; i < rows.length; i++) {
      const v = headers[tab].map((_, j) => String(rows[i][j] ?? '').trim())
      if (!v.some(Boolean)) continue
      const where = tabs[tab] + ' row ' + (i + 1)
      if (!v[1] || (!tab && !v[0]))
        throw Error(
          where + ' needs ' + (tab ? 'Supplier Name' : 'Itemcode and SKU Desc'),
        )
      const id = key(v[tab])
      if (seen.has(id)) throw Error(where + ' duplicates an earlier entry')
      seen.add(id)
      const prior = existing.get(id)
      const status = v[tab ? 2 : 11] || 'Active'
      if (
        !['Active', 'Inactive', ...(tab ? [] : ['Discontinued'])].includes(
          status,
        )
      )
        throw Error(where + ' has invalid status')
      if (!tab && v[8] && !['regular', 'promo'].includes(key(v[8])))
        throw Error(where + ' has invalid Promo/ Regular SKU')
      const r: RecordData = tab
        ? {
            kind: 'supplier',
            supplierId:
              v[0] || prior?.body.supplierId || 'SUP-' + crypto.randomUUID(),
            name: v[1],
            status,
            contact: '',
            email: '',
            phone: '',
          }
        : {
            kind: 'product',
            sku: v[0],
            title: v[1],
            pack: v[2],
            category: v[3],
            subcategory: v[4],
            variant: v[5],
            segment: v[6],
            brand: v[7],
            promo: v[8],
            company: v[9],
            packaging: v[10],
            status,
            supplier: '',
          }
      if (r.kind === 'supplier') {
        const sid = key(r.supplierId!)
        if (supplierIds.has(sid) && supplierIds.get(sid) !== id)
          throw Error(where + ' has a conflicting supplier ID')
        supplierIds.set(sid, id)
        if (!v[0])
          changes.push({ tab, row: i, column: 0, values: [r.supplierId!] })
      }
      if (prior) {
        const old = fields(prior.body)
        if (fields(r).some((f, j) => key(f) !== key(old[j])))
          throw Error(
            where + ' differs from the database. Review before syncing.',
          )
      } else additions.push(r)
      const n = tab ? 3 : 12
      if (!v[n] || !v[n + 1])
        changes.push({
          tab,
          row: i,
          column: n,
          values: [v[n] || stamp, v[n + 1] || stamp],
        })
      if (!prior?.synced_at) done.push({ tab, id })
    }
    for (const [id, row] of existing) {
      if (seen.has(id) || row.synced_at) continue
      const time = new Date(row.created_at).toISOString()
      changes.push({
        tab,
        column: 0,
        values: [...fields(row.body), time, time],
      })
      done.push({ tab, id })
    }
  }
  if (write) {
    for (const r of additions) await pgRecords(q).register(r)
    if (changes.length) await write(changes)
    for (const tab of [0, 1]) {
      const ids = done.filter((d) => d.tab === tab).map((d) => d.id)
      if (ids.length)
        await q(
          'update artflow.' +
            (tab
              ? 'suppliers set synced_at=now() where name_key'
              : 'products set synced_at=now() where code') +
            ' = any($1::text[])',
          [ids],
        )
    }
  }
  return {
    imports: additions.length,
    exports: changes.filter((c) => c.row === undefined).length,
    metadataUpdates: changes.filter((c) => c.row !== undefined).length,
  }
}
