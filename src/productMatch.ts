import { key, type Product } from './libraryData.ts'
import type { Project, WorkflowType } from './domain.ts'

export const shortId = (id: string) => 'PRD-' + id.slice(0, 8).toUpperCase()
export const productLabel = (p: { sku: string; productId?: string }) =>
  p.sku || (p.productId ? 'Pending · ' + shortId(p.productId) : '')
const normal = (s: string) => key(s).replace(/[^\p{L}\p{N}]/gu, '')
export type Description = Pick<
  Product,
  'title' | 'company' | 'brand' | 'pack' | 'variant' | 'packaging'
>
export function sameProduct(a: Description, b: Description) {
  return (
    !!normal(a.title) &&
    normal(a.title) === normal(b.title) &&
    (['company', 'brand', 'pack', 'variant', 'packaging'] as const).every(
      (field) => normal(a[field] || '') === normal(b[field] || ''),
    )
  )
}
export function candidates<T extends Product>(
  input: Description,
  products: T[],
) {
  const words = key(input.title)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1)
  return products
    .map((product) => {
      const sameTitle =
        !!input.title && normal(input.title) === normal(product.title)
      const hits = words.filter((w) => key(product.title).includes(w)).length
      const rank =
        (sameTitle ? 20 : 0) +
        hits * 2 +
        (['brand', 'pack', 'company', 'variant'] as const).reduce(
          (n, k) =>
            n +
            (input[k] && normal(input[k]!) === normal(product[k] || '')
              ? 2
              : 0),
          0,
        )
      return { product, rank }
    })
    .filter((r) => r.rank >= 5)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 3)
    .map((r) => r.product)
}
export function activeMatch(
  projects: Project[],
  product: Pick<Product, 'sku' | 'productId'>,
  supplier: string,
  type: WorkflowType,
) {
  return projects.find(
    (p) =>
      !p.closed &&
      p.state !== 'Cancelled' &&
      p.workflow?.workflowType === type &&
      key(p.supplier) === key(supplier) &&
      ((product.productId && product.productId === p.productId) ||
        (product.sku && key(p.sku) === key(product.sku))),
  )
}

export function sameStageProduct(
  p: Project,
  product: Pick<Product, 'sku' | 'productId'>,
  supplier: string,
  type: WorkflowType,
) {
  const wfType = p.workflow?.workflowType
  if (wfType !== type) return false
  const sameProd =
    (product.productId && p.productId && product.productId === p.productId) ||
    (!!product.sku && !!p.sku && key(p.sku) === key(product.sku))
  if (!sameProd) return false
  if (type === 'artwork') return true
  return key(p.supplier) === key(supplier)
}

export type WorkflowLifecycleStatus =
  | 'in_review'
  | 'approved'
  | 'declined'
  | 'inactive'

export function projectWorkflowStatus(p: Project): WorkflowLifecycleStatus {
  if (p.closed || p.state === 'Cancelled') return 'inactive'
  if (p.signed) return 'approved'
  const items = p.items || []
  const latestVersions = items
    .map((item) => item.versions?.at(-1))
    .filter((v): v is NonNullable<typeof v> => Boolean(v))
  const allGates = latestVersions.flatMap((v) => v.gates || [])
  if (allGates.some((g) => g.status === 'Rejected')) return 'declined'
  if (
    latestVersions.length > 0 &&
    latestVersions.every(
      (v) =>
        (v.gates?.length || 0) > 0 &&
        v.gates.every((g) => g.status === 'Approved'),
    )
  ) {
    return 'approved'
  }
  return 'in_review'
}

export function existingStageProjects(
  projects: Project[],
  product: Pick<Product, 'sku' | 'productId'>,
  supplier: string,
  type: WorkflowType,
) {
  return projects
    .filter(
      (p) =>
        p.state !== 'Cancelled' &&
        sameStageProduct(p, product, supplier, type),
    )
    .sort(
      (a, b) =>
        (b.workflow?.historical ? (b.received ?? b.registered) : b.registered) -
        (a.workflow?.historical ? (a.received ?? a.registered) : a.registered),
    )
}

export function inReviewMatch(
  projects: Project[],
  product: Pick<Product, 'sku' | 'productId'>,
  supplier: string,
  type: WorkflowType,
) {
  return existingStageProjects(projects, product, supplier, type).find(
    (p) => projectWorkflowStatus(p) === 'in_review',
  )
}

export function hasExistingStageHistory(
  projects: Project[],
  product: Pick<Product, 'sku' | 'productId'>,
  supplier: string,
  type: WorkflowType,
) {
  return existingStageProjects(projects, product, supplier, type).length > 0
}

