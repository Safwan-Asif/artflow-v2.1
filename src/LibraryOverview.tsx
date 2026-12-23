import type { RecordData } from './libraryData'
import './LibraryOverview.css'

function Distribution({ title, values }: { title: string; values: string[] }) {
  const counts = new Map<string, number>()
  for (const value of values) {
    const label = value?.trim() || 'Unspecified'
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return (
    <article>
      <h3>{title}</h3>
      {[...counts]
        .sort((a, b) => b[1] - a[1])
        .map(([label, n]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{n}</b>
            <div>
              <i style={{ width: (100 * n) / values.length + '%' }} />
            </div>
          </div>
        ))}
    </article>
  )
}

export function LibraryOverview({
  records,
  marketing,
  navigate,
}: {
  records: RecordData[]
  marketing: boolean
  navigate: (to: string) => void
}) {
  const products = records.filter((r) => r.kind === 'product')
  return (
    <section className="library-overview" aria-label="Product library overview">
      <header>
        <div>
          <h2>Product Library</h2>
          {products.length ? (
            <p>
              <strong>{products.length}</strong> SKUs ·{' '}
              {records.length - products.length} suppliers
            </p>
          ) : (
            <p>
              No products returned. Check the master import and database
              connection.
            </p>
          )}
        </div>
        <button onClick={() => navigate('/library')}>Open Products →</button>
        {marketing && (
          <button onClick={() => navigate('/new')}>+ New Project</button>
        )}
      </header>
      {!!products.length && (
        <>
          <Distribution
            title="SKUs by company"
            values={products.map((p) => p.company)}
          />
          <Distribution
            title="SKU status"
            values={products.map((p) => p.status || '')}
          />
          <Distribution
            title="SKUs by category"
            values={products.map((p) => p.category)}
          />
        </>
      )}
    </section>
  )
}
