import { requireValid, type Command, type Project } from '../src/domain.ts'
import {
  officialCode,
  key,
  type Product,
  type RecordData,
} from '../src/libraryData.ts'
import { activeMatch, sameProduct, shortId } from '../src/productMatch.ts'

type ProductStore = {
  registrations: () => RecordData[] | Promise<RecordData[]>
  listProjects: () => Project[] | Promise<Project[]>
  register: (r: RecordData) => unknown
  saveProject: (p: Project) => unknown
  assignCode: (id: string, code: string) => unknown
}
export async function bindProduct(tx: ProductStore, p: Project, c: Command) {
  const w = p.workflow
  if (!w || p.category !== 'Labels') return
  const products = (await tx.registrations()).filter(
    (r) => r.kind === 'product',
  )
  const byCode = p.sku
    ? products.find((r) => key(r.sku) === key(p.sku))
    : undefined
  let product = c.productId
    ? products.find((r) => r.productId === c.productId)
    : byCode
  if (c.productId)
    requireValid(
      product && key(product.sku) === key(p.sku),
      'Product changed. Select it again from the Library.',
    )
  if (c.fields.productMode === 'new')
    requireValid(
      !product,
      'Item code already registered. Select the existing product.',
    )
  if (!product) {
    requireValid(
      p.sku || c.fields.productMode === 'pending',
      'Select Item code pending or enter an item code.',
    )
    if (p.sku)
      requireValid(
        officialCode(p.sku),
        'Enter an official item code or choose Code pending.',
      )
    if (!p.sku)
      requireValid(
        p.company && p.brand && w.packSize,
        'Enter company, brand and pack size for the pending product.',
      )
    const fresh: Product = {
      kind: 'product',
      productId: crypto.randomUUID(),
      sku: p.sku,
      title: p.title,
      company: p.company,
      brand: p.brand,
      status: 'Active',
      supplier: '',
      pack: w.packSize || '',
      variant: c.fields.variant?.trim().slice(0, 100) || '',
      category: w.productCategory || '',
      subcategory: w.subcategory || '',
      packaging: w.packaging || '',
    }
    const duplicate = products.find((r) => sameProduct(fresh, r))
    requireValid(
      !duplicate,
      'Matching product already exists. Select it in the Library or distinguish the variant and packaging.',
    )
    await tx.register(fresh)
    product = fresh
  }
  p.productId = product.productId
  p.sku = product.sku
  const active = activeMatch(
    await tx.listProjects(),
    product,
    p.supplier,
    w.workflowType,
  )
  if (active)
    requireValid(
      c.fields.confirmActive === active.id,
      'An active workflow already exists for this product, supplier and stage. Review it before continuing.',
    )
  if (!p.sku)
    p.log.push({
      label: 'Item code pending · ' + shortId(product.productId!),
      at: p.registered,
      recorded: Date.now(),
      operator: w.initiator || 'Marketing',
    })
}
export async function assignProduct(
  tx: ProductStore,
  id: string,
  raw: string,
  operator: string,
) {
  const sku = typeof raw === 'string' ? raw.trim() : ''
  requireValid(officialCode(sku), 'Enter a valid official item code.')
  const products = (await tx.registrations()).filter(
    (r) => r.kind === 'product',
  )
  const product = products.find((r) => r.productId === id)
  requireValid(
    id && product && !product.sku,
    'Unknown product or code already assigned.',
  )
  requireValid(
    !products.some((r) => key(r.sku) === key(sku)),
    'Item code already registered to another product.',
  )
  await tx.assignCode(id, sku)
  const at = Date.now()
  const linked = (await tx.listProjects()).filter((p) => p.productId === id)
  for (const p of linked) {
    p.sku = sku
    p.log.push({
      label: 'Item code assigned · ' + sku,
      at,
      recorded: at,
      operator,
    })
    await tx.saveProject(p)
  }
  return { sku, updated: linked.length }
}
