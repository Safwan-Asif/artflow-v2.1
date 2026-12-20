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
