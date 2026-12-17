// In-memory examples for the explicitly labelled development sandbox only.
import {
  day,
  hour,
  departments,
  type Project,
  type Owner,
  type Category,
  type Gate,
} from '../src/domain.ts'
export function examples(now: number) {
  const names: [Category, string, string, Owner[]][] = [
    ['Labels', 'Sunflower Oil 1.8 L', 'Front label', []],
    ['Branding', 'Delivery fleet refresh', 'Vehicle wrap', ['Design']],
    [
      'Labels',
      'Corn Oil 750 ml',
      'Bottle sleeve',
      ['Quality', 'Arabic', 'Production'],
    ],
    ['POSM', 'Retail display stand', 'Header panel', ['Supplier']],
    ['Labels', 'Canola Oil 5 L', 'Carton', ['Marketing']],
    ['Branding', 'Corporate stationery', 'Letterhead', []],
    ['Labels', 'Blended Oil 3 L', 'Back label', ['Supplier']],
    ['POSM', 'Aisle end display', 'Shelf strip', ['Design', 'Production']],
    ['Misc', 'Product specification sheet', 'Insert', ['Arabic', 'Quality']],
    [
      'Branding',
      'Warehouse signage',
      'Exterior graphics',
      ['Design', 'Production'],
    ],
    ['Labels', 'Olive Oil 500 ml', 'Label', ['Quality', 'Arabic']],
    ['POSM', 'Seasonal campaign', 'Wobbler', ['Marketing']],
    [
      'Labels',
      'Vegetable Oil 2 L',
      'Sleeve',
      ['Arabic', 'Production', 'Quality'],
    ],
    ['Misc', 'Trade show invitation', 'Invitation', ['Design']],
    ['Branding', 'Brand manual', 'Guidelines', ['Marketing']],
    ['Labels', 'Frying Oil 10 L', 'Tin', ['Quality', 'Design']],
    ['POSM', 'In-store banners', 'Banner', ['Supplier']],
    ['Labels', 'Sunflower Oil 900 ml', 'Bottle', ['Quality', 'Production']],
    ['Labels', 'Corn Oil 1.8 L', 'Carton', ['Quality', 'Arabic']],
    ['Branding', 'Building wayfinding', 'Signage', ['Design', 'Arabic']],
    ['Labels', 'Oil assortment', 'Case', ['Marketing']],
    ['POSM', 'Checkout display', 'Counter unit', ['Production', 'Design']],
    ['Labels', 'Olive Oil 1 L', 'Label', ['Quality', 'Arabic']],
    ['Misc', 'Dealer invitation', 'Card', ['Marketing']],
  ]
  return Array.from({ length: names.length + 124 }, (_, i) => {
    const [category, title, name, owners] = names[i % names.length]
    const closed =
      i < names.length
        ? undefined
        : now - ((i - names.length) * 0.5 + 0.05) * day
    const registered = closed
      ? closed -
        (2.6 +
          Math.sin(i / 2) * 1.2 +
          Math.cos(i / 4) * 0.9 +
          (i > 84 ? 1 : 0)) *
          day
      : now - ((i % 9) + 2) * day
    const start = closed ? registered + hour : now - ((i % 7) + 1) * 5 * hour
    const due = start + 24 * hour
    const operator = 'Demo Marketing'
    const p: Project = {
      id: 'DEMO-' + (100 + i),
      category,
      title,
      company: 'Demo company',
      brand: 'Sample range',
      sku: 'EX-' + i,
      supplier: 'Example supplier',
      urgent: i % 6 === 2,
      registered,
      received: registered - 6 * hour,
      deadline: registered + 10 * day,
      closed,
      items: [{ name, versions: [] }],
      log: [
        {
          at: registered,
          recorded: registered,
          label: 'Project registered',
          operator,
        },
      ],
    }
    if (owners.length || closed) {
      const rejected = !closed && owners.includes('Supplier')
      const gates: Gate[] = departments.slice(0, 4).map((owner) => {
        const pending = !closed && owners.includes(owner)
        return {
          owner,
          status: pending
            ? 'Pending'
            : rejected && owner === 'Quality'
              ? 'Rejected'
              : 'Approved',
          start,
          due,
          end: pending ? undefined : start + hour,
          reviewer: pending ? undefined : 'Demo reviewer',
          operator: pending ? undefined : operator,
        }
      })
      p.items[0].versions.push({
        sample: 'current',
        type: i % 3 ? 'Digital proof' : 'Artwork',
        at: start,
        gates,
        correction: rejected
          ? {
              owner: 'Supplier',
              status: 'Pending',
              start: start + 2 * hour,
              due,
            }
          : undefined,
      })
      p.log.push({
        at: start,
        recorded: start,
        label: 'Review requested',
        operator,
      })
      for (const g of gates)
        if (g.end)
          p.log.push({
            label: g.owner + ' ' + g.status.toLowerCase(),
            at: g.end,
            recorded: g.end,
            operator,
          })
      if (rejected)
        p.log.push({
          label: 'Correction requested · Supplier',
          at: start + 2 * hour,
          recorded: start + 2 * hour,
          operator,
        })
    }
    if (closed) {
      p.signed = closed - hour
      p.communicated = closed - hour / 2
      p.log.push({
        at: closed,
        recorded: closed,
        label: 'Ticket closed',
        operator,
      })
    }
    return p
  })
}
