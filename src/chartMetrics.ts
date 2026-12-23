import {
  groups,
  unknown,
  hours,
  mean,
  firstPass,
  types,
  type Row,
} from './analytics.ts'

export function ageBuckets(rows: Row[]) {
  const bins: Row[][] = [[], [], [], []]
  for (const r of rows)
    if (r.active)
      bins[r.age < 3 ? 0 : r.age < 7 ? 1 : r.age < 10 ? 2 : 3].push(r)
  return bins
}

export function supplierPoints(rows: Row[]) {
  return groups(rows, 'supplier')
    .filter(([name]) => name !== unknown)
    .map(([name, list]) => {
      const time = mean(
        list.flatMap((r) =>
          r.fixes
            .filter((g) => g.owner === 'Supplier' && g.status !== 'Cancelled')
            .map(hours),
        ),
      )
      const rate = firstPass(list)
      const volume = list.reduce(
        (n, r) =>
          n + r.p.items.reduce((m, item) => m + item.versions.length, 0),
        0,
      )
      return { name, list, time, rate, volume }
    })
}

export function rejectionData(rows: Row[], owner?: string) {
  const reasons = new Map<string, { label: string; events: Row[] }>()
  const matrix = new Map<string, Map<string, Row[]>>()
  const columns = new Set<string>()
  for (const row of rows)
    for (const item of row.p.items)
      for (const proof of item.versions)
        for (const gate of proof.gates) {
          if (gate.status !== 'Rejected' || (owner && gate.owner !== owner))
            continue
          const label = gate.comment?.trim().replace(/\s+/g, ' ') || unknown
          const key = label.toLowerCase()
          if (!reasons.has(key)) reasons.set(key, { label, events: [] })
          reasons.get(key)!.events.push(row)
          const raw = proof.type.trim().toLowerCase().replace(/ /g, '_')
          const name = Object.hasOwn(types, raw)
            ? types[raw as keyof typeof types]
            : proof.type.trim() || unknown
          columns.add(name)
          if (!matrix.has(gate.owner)) matrix.set(gate.owner, new Map())
          const cells = matrix.get(gate.owner)!
          if (!cells.has(name)) cells.set(name, [])
          cells.get(name)!.push(row)
        }
  const ranked = [...reasons.values()].sort(
    (a, b) => b.events.length - a.events.length,
  )
  const causes =
    ranked.length > 6
      ? [
          ...ranked.slice(0, 5),
          {
            label: 'Other reasons',
            events: ranked.slice(5).flatMap((r) => r.events),
          },
        ]
      : ranked
  return { causes, matrix, columns: [...columns] }
}
