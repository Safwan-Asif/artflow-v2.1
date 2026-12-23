import {
  day,
  displayVersion,
  hour,
  isInternalDesignName,
  requireValid,
  type Gate,
  type Project,
  type Proof,
  type WorkflowType,
} from './domain.ts'

export const stages = ['Artwork', 'Digital Proof', 'Cromalin', 'Cylinder Proof']
export const types: WorkflowType[] = [
  'artwork',
  'digital_proof',
  'cromalin',
  'cylinder_proof',
]
export const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
export const productId = (company: string, sku: string) => 'sku:' + key(sku)
export type Product = {
  productId?: string
  kind: 'product'
  variant?: string
  segment?: string
  promo?: string
  status?: string
  company: string
  sku: string
  brand: string
  title: string
  category: string
  subcategory: string
  pack: string
  packaging: string
  supplier: string
}
export type Supplier = {
  kind: 'supplier'
  supplierId?: string
  status?: string
  name: string
  contact: string
  email: string
  phone: string
}
export type RecordData = Product | Supplier
export function officialCode(value:string) {
  return !!value.trim() && value.length<=80 && !/[\u0000-\u001f]/.test(value) && !/^(?:pending|item[ -]?code pending|tbd|n\/?a|unknown|to be assigned|-+)$/i.test(value.trim())
}
export const recordId = (r: RecordData) =>
  r.kind === 'product' ? r.productId || productId(r.company, r.sku) : 'supplier:' + key(r.name)
export type Submission = {
  p: Project
  item: number
  stage: number
  at: number
  status: string
  approved?: number
  number: number
}
export type Journey = {
  supplier: string
  component: string
  history: Submission[]
}
export type MasterArtworkVersion = {
  submission: Submission
  versionNumber: number
  localIndex: number
  at: number
  status: string
  fileId?: string
  signed?: number
  gates: Gate[]
}
export type MasterArtworkNode = {
  submissions: Submission[]
  primary?: Submission
  versions: MasterArtworkVersion[]
  latestVersion: number
  latestSignedVersion: number
  intendedSupplier?: string
  status: string
}
export type SupplierBranch = {
  supplier: string
  component: string
  stages: [Submission | undefined, Submission | undefined, Submission | undefined]
  history: Submission[]
  sharedArtwork?: {
    projectId: string
    version: number
    fileId?: string
    sharedAt?: number
    submission?: Submission
  }
  outdated: boolean
  status: string
}
export type ProductRow = Product & {
  id: string
  journeys: Journey[]
  master?: MasterArtworkNode
  branches: SupplierBranch[]
  last: number
}
export type SupplierRow = Supplier & {
  id: string
  products: ProductRow[]
  projects: Project[]
  last: number
}

function projectStatus(p: Project, itemIdx: number) {
  const v = p.items[itemIdx]?.versions.at(-1)
  const rejected = v?.gates.some((g) => g.status === 'Rejected')
  const approved = p.signed || p.closed
  return {
    v,
    approved,
    status:
      p.state ||
      (approved
        ? 'Approved'
        : rejected
          ? 'Declined'
          : !v
            ? 'Awaiting upload'
            : v.gates.some((g) => g.status === 'Pending')
              ? 'In review'
              : 'Sign-off'),
  }
}

export function catalog(records: RecordData[], projects: Project[]) {
  const codes = new Map<string,string>()
  const products = new Map<string, ProductRow>(),
    suppliers = new Map<string, SupplierRow>()
  const artworkSubs = new Map<string, Submission[]>()

  function supplier(name: string) {
    const clean = name.trim()
    if (!clean || isInternalDesignName(clean)) return undefined
    const id = key(clean)
    if (!suppliers.has(id))
      suppliers.set(id, {
        id,
        kind: 'supplier',
        name: clean,
        contact: '',
        email: '',
        phone: '',
        products: [],
        projects: [],
        last: 0,
      })
    return suppliers.get(id)!
  }
  function product(data: Product) {
    const id = data.productId || (data.sku && codes.get(key(data.sku))) || recordId(data)
    if(data.sku)codes.set(key(data.sku),id)
    if (!products.has(id))
      products.set(id, { ...data, id, journeys: [], branches: [], last: 0 })
    return products.get(id)!
  }
  function journey(row: ProductRow, name: string, component: string) {
    const clean = isInternalDesignName(name) ? '' : name.trim()
    if (clean) {
      const s = supplier(clean)
      if (s && !s.products.includes(row)) s.products.push(row)
    }
    let j = row.journeys.find((j) => key(j.supplier) === key(clean))
    if (!j) {
      j = { supplier: clean, component: row.packaging || component, history: [] }
      row.journeys.push(j)
    }
    return j
  }

  for (const r of records) {
    if (r.kind === 'supplier') {
      const s = supplier(r.name)
      if (s) Object.assign(s, r)
    } else {
      const cleanSup = isInternalDesignName(r.supplier) ? '' : r.supplier || ''
      const pr = product({ ...r, supplier: cleanSup })
      if (cleanSup) {
        const s = supplier(cleanSup)
        if (s && !s.products.includes(pr)) s.products.push(pr)
      }
    }
  }

  for (const p of [...projects].sort((a, b) => b.registered - a.registered)) {
    const rawName = (p.supplier || '').trim()
    const name = isInternalDesignName(rawName) ? '' : rawName
    const s = name ? supplier(name) : undefined
    if (s) {
      s.projects.push(p)
      s.last = Math.max(
        s.last,
        p.registered,
        ...p.items.map((i) => i.versions.at(-1)?.at || 0),
      )
    }
    if (!p.sku.trim() && !p.productId) continue
    const w = p.workflow
    const row = product({
      kind: 'product',
      productId: p.productId,
      sku: p.sku,
      company: p.company,
      brand: p.brand,
      title: p.title,
      category: w?.productCategory || p.category,
      subcategory: w?.subcategory || '',
      pack: w?.packSize || '',
      packaging: w?.packaging || '',
      supplier: name,
    })

    const itemList = p.items.length ? p.items : [{ name: w?.packaging || 'Master artwork', versions: [] }]
    itemList.forEach((item, index) => {
      const { v, approved, status } = projectStatus(p, index)
      const type = v?.type.toLowerCase() || ''
      const stage = type.includes('cylinder')
        ? 3
        : type.includes('cromalin')
          ? 2
          : type.includes('digital')
            ? 1
            : type.includes('artwork')
              ? 0
              : w
                ? Math.max(0, types.indexOf(w.workflowType))
                : 0
      const number = displayVersion(p, Math.max(1, item.versions.length))
      const sub: Submission = {
        p,
        item: index,
        stage,
        number,
        approved,
        status,
        at: v?.at || p.received || p.registered,
      }
      if (stage === 0) {
        const list = artworkSubs.get(row.id) || []
        list.push(sub)
        artworkSubs.set(row.id, list)
      }
      if (name || stage > 0) {
        journey(row, name, item.name).history.push(sub)
      }
      row.last = Math.max(row.last, approved || 0)
    })
  }

  for (const row of products.values()) {
    const cleanRowSup = isInternalDesignName(row.supplier)
      ? ''
      : (row.supplier || '').trim()
    if (
      cleanRowSup &&
      !row.journeys.some((j) => key(j.supplier) === key(cleanRowSup))
    )
      journey(row, cleanRowSup, '')

    const rawArtworks = (artworkSubs.get(row.id) || []).slice().sort((a, b) => b.at - a.at)
    // Link signed artworks into journeys referenced via sharedFrom or previousId (preserving existing compatibility)
    const signedArtworks = rawArtworks.filter((h) => h.approved)
    for (const j of row.journeys) {
      const parents = new Set(
        j.history
          .flatMap((h) => [h.p.workflow?.sharedFrom?.artworkId, h.p.workflow?.previousId])
          .filter(Boolean),
      )
      for (const artwork of signedArtworks) {
        if (parents.has(artwork.p.id) && !j.history.includes(artwork)) j.history.push(artwork)
      }
    }
    for (const j of row.journeys) j.history.sort((a, b) => b.at - a.at)
    row.journeys.sort(
      (a, b) => (b.history[0]?.at || 0) - (a.history[0]?.at || 0),
    )

    // Build unified centralized Master Artwork node (New Artwork + Modify Artwork combined cleanly)
    if (rawArtworks.length > 0) {
      const allVersions: MasterArtworkVersion[] = []
      const seenSubKey = new Set<string>()
      // Deduplicate by project+item when multiple supplier copies existed in legacy sample fixtures
      const uniqueArtSubs: Submission[] = []
      const seenProjectItem = new Set<string>()
      for (const sub of rawArtworks) {
        const dedupKey = `${sub.p.id}:${sub.item}`
        if (seenProjectItem.has(dedupKey)) continue
        seenProjectItem.add(dedupKey)
        uniqueArtSubs.push(sub)
      }
      for (const sub of uniqueArtSubs) {
        const it = sub.p.items[sub.item]
        const versions = it?.versions || []
        if (!versions.length) {
          const vk = `${sub.p.id}:${sub.item}:0`
          if (!seenSubKey.has(vk)) {
            seenSubKey.add(vk)
            allVersions.push({
              submission: sub,
              versionNumber: displayVersion(sub.p, 1),
              localIndex: 0,
              at: sub.at,
              status: sub.status,
              fileId: sub.p.workflow?.attachmentId,
              signed: sub.approved,
              gates: [],
            })
          }
          continue
        }
        versions.forEach((ver, localIndex) => {
          const vk = `${sub.p.id}:${sub.item}:${localIndex}`
          if (seenSubKey.has(vk)) return
          seenSubKey.add(vk)
          const verNum = displayVersion(sub.p, localIndex + 1)
          const isLatest = localIndex === versions.length - 1
          const verApproved =
            ver.gates.length > 0 && ver.gates.every((g) => g.status === 'Approved')
          const verDeclined = ver.gates.some((g) => g.status === 'Rejected')
          const verStatus = isLatest
            ? sub.status
            : verDeclined
              ? 'Declined'
              : verApproved
                ? 'Approved'
                : 'Closed'
          allVersions.push({
            submission: sub,
            versionNumber: verNum,
            localIndex,
            at: ver.at,
            status: verStatus,
            fileId: ver.file || sub.p.workflow?.attachmentId,
            signed: isLatest ? sub.approved : verApproved ? Math.max(...ver.gates.map((g) => g.end || ver.at)) : undefined,
            gates: ver.gates,
          })
        })
      }
      allVersions.sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber)
      // Prefer centralized internal/primary artwork (no supplier or Modify/signed artwork)
      const primary =
        uniqueArtSubs.find((a) => !a.p.supplier.trim()) ||
        uniqueArtSubs[0]
      const intendedSupplier = uniqueArtSubs
        .map((a) => a.p.workflow?.intendedSupplier)
        .find(Boolean)
      const latestVersion = Math.max(1, ...allVersions.map((v) => v.versionNumber))
      const latestSignedVersion = Math.max(
        0,
        ...allVersions.filter((v) => !!v.signed).map((v) => v.versionNumber),
      )
      row.master = {
        submissions: uniqueArtSubs,
        primary,
        versions: allVersions,
        latestVersion,
        latestSignedVersion,
        intendedSupplier,
        status: primary?.status || allVersions[0]?.status || 'Pending',
      }
    }

    // Build independent printing-supplier branches connected under the Master Artwork node
    const branches: SupplierBranch[] = []
    for (const j of row.journeys) {
      if (!j.supplier) continue
      const proofSubs = j.history.filter((h) => h.stage > 0)
      const s1 = proofSubs.find((h) => h.stage === 1)
      const s2 = proofSubs.find((h) => h.stage === 2)
      const s3 = proofSubs.find((h) => h.stage === 3)
      // Resolve pinned Master Artwork share reference
      const refSub = proofSubs.find((h) => h.p.workflow?.sharedFrom || h.p.workflow?.previousId)
      const sf = refSub?.p.workflow?.sharedFrom
      const prevId = sf?.artworkId || refSub?.p.workflow?.previousId
      const artMatch =
        (prevId
          ? row.master?.submissions.find((a) => a.p.id === prevId)
          : undefined) ||
        j.history.find((h) => h.stage === 0) ||
        row.master?.primary
      const pinnedVer =
        sf?.artworkVersion ??
        artMatch?.p.workflow?.nextStages?.find((n) => key(n.supplier) === key(j.supplier))
          ?.artworkVersion ??
        artMatch?.number
      const pinnedFileId =
        sf?.artworkFileId ??
        artMatch?.p.workflow?.nextStages?.find((n) => key(n.supplier) === key(j.supplier))
          ?.artworkFileId ??
        artMatch?.p.items[artMatch.item]?.versions.at(-1)?.file ??
        artMatch?.p.workflow?.attachmentId
      const sharedArtwork =
        artMatch && pinnedVer
          ? {
              projectId: artMatch.p.id,
              version: pinnedVer,
              fileId: pinnedFileId,
              sharedAt: sf?.sharedAt || refSub?.p.received || artMatch.approved,
              submission: artMatch,
            }
          : undefined
      const openSub = proofSubs.find((h) => !h.p.closed && !h.p.state)
      const allProofsDone =
        Boolean(s1?.approved) && Boolean(s2?.approved) && Boolean(s3?.approved)
      const branchStatus =
        openSub?.status ||
        (allProofsDone
          ? 'Production active'
          : proofSubs[0]?.status || 'Allocated')
      const outdated = Boolean(
        sharedArtwork &&
          row.master &&
          row.master.latestSignedVersion > sharedArtwork.version,
      )
      branches.push({
        supplier: j.supplier,
        component: j.component,
        stages: [s1, s2, s3],
        history: proofSubs,
        sharedArtwork,
        outdated,
        status: branchStatus,
      })
    }
    row.branches = branches
  }

  return {
    products: [...products.values()],
    suppliers: [...suppliers.values()],
  }
}

export function validateRecord(
  input: Record<string, unknown>,
  directory: ReturnType<typeof catalog>,
): RecordData {
  const field = (k: string, required = true) => {
    const value =
      typeof input[k] === 'string' ? input[k].trim().replace(/\s+/g, ' ') : ''
    requireValid(!required || value, 'Please enter ' + k)
    requireValid(value.length <= 180, 'Please shorten ' + k)
    return value
  }
  if (input.kind === 'supplier') {
    const name = field('name'),
      email = field('email', false)
    requireValid(
      !isInternalDesignName(name),
      'Design · Nazir Abbas is an internal stage owner and cannot be registered as an external supplier.',
    )
    requireValid(
      !directory.suppliers.some((s) => s.id === key(name)),
      'This supplier already exists.',
    )
    requireValid(
      !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      'Enter a valid email address.',
    )
    return {
      kind: 'supplier',
      name,
      email,
      phone: field('phone', false),
      contact: field('contact', false),
    }
  }
  requireValid(input.kind === 'product', 'Unknown registration type')
  const company = field('company'),
    sku = field('sku'),
    supplier = field('supplier', false)
  requireValid(officialCode(sku),'Enter an official item code.')
  requireValid(
    !directory.products.some((p) => key(p.sku) === key(sku)),
    'This Itemcode already exists in the Library.',
  )
  requireValid(
    !supplier || (!isInternalDesignName(supplier) && directory.suppliers.some((s) => s.id === key(supplier))),
    'Choose a registered supplier.',
  )
  return {
    kind: 'product',
    company,
    sku,
    supplier,
    title: field('title'),
    brand: field('brand'),
    category: field('category'),
    subcategory: field('subcategory'),
    variant: field('variant', false),
    pack: field('pack'),
    packaging: field('packaging', false),
  }
}

// Supplemental sandbox fixtures are used for Library and workflow matching in demo mode.
export function sampleLibrary(now: number) {
  const records: RecordData[] = [],
    projects: Project[] = []
  const names = [
    'Panda Printing',
    'EYG Printing',
    'Pearl Packaging',
    'Horizon Labels',
    'Atlas Press',
    'Orchid Flexo',
    'Crescent Print',
    'Falcon Packs',
    'Vista Graphics',
    'Palm Press',
    'Al Noor Packaging',
  ]
  names.forEach((name, i) =>
    records.push({
      kind: 'supplier',
      name,
      contact: [
        'Farooq Ali',
        'Maya Noor',
        'Nadia Khan',
        'Rami Said',
        'Salma Yusuf',
        'Amir Nasser',
        'Layla Khan',
        'Hana Aziz',
        'Jamal Faris',
        'Sana Said',
        'Omar Sami',
      ][i],
      email: 'proofs@' + key(name).replaceAll(' ', '') + '.example',
      phone: '+974 0000 ' + String(1100 + i),
    }),
  )
  const end = Math.floor(now / day) * day
  const groups = [
    ['QFI', 'Zain', 'Edible Oil', 'Corn Oil', '5L', 'Jerry Can'],
    ['QFI', 'Zain', 'Edible Oil', 'Sunflower Oil', '3L', 'Bottle'],
    ['QFI', 'Al Rai', 'Edible Oil', 'Palm Oil', '18L', 'Tin'],
    ['QFM', 'QFM', 'Flour', 'Pizza Flour', '50kg', 'Bag'],
    ['QBake', 'QBake', 'Bakery', 'Milk Bread', '400g', 'Wrapper'],
    ['Dandy', 'Dandy', 'Dairy', 'Fresh Milk', '1L', 'Carton'],
    ['QFI', 'Yara', 'Edible Oil', 'Palm Olein', '5L', 'Jerry Can'],
    ['QFM', 'Harvest', 'Grains', 'Oat Flakes', '500g', 'Pouch'],
    ['QBake', 'Daily', 'Bakery', 'Burger Buns', '6 pcs', 'Wrapper'],
    ['Dandy', 'Oasis', 'Juice', 'Orange Juice', '1L', 'Bottle'],
    ['QFI', 'Lulu', 'Edible Oil', 'Canola Oil', '2L', 'Bottle'],
    ['QFM', 'Baker', 'Flour', 'Cake Flour', '1kg', 'Bag'],
    ['Dandy', 'Meadow', 'Dairy', 'Yoghurt', '500g', 'Tub'],
    ['QBake', 'Rise', 'Bakery', 'Flatbread', '5 pcs', 'Wrapper'],
  ]
  for (let i = 0; i < 253; i++) {
    const [company, brand, category, subcategory, pack, packaging] =
      groups[i % groups.length]
    const sku = 'FGFCR' + String(i + 13).padStart(3, '0'),
      title =
        brand +
        ' ' +
        subcategory +
        ' ' +
        pack +
        ' × ' +
        (4 + Math.floor(i / groups.length)) +
        ' · ' +
        packaging
    records.push({
      kind: 'product',
      company,
      brand,
      category,
      subcategory,
      pack,
      packaging,
      sku,
      title,
      supplier: '',
    })
    for (let j = 0; j < (i % 3 === 0 ? 2 : 1); j++) {
      const supplier = names[(i + j) % names.length]
      const active = (j === 1 && i % 2 === 0) || i % 7 === 2
      const count = active ? 2 + (i % 3) : 4
      for (let k = 0; k < count; k++) {
        const open = active && k === count - 1
        const declined = open && i % 7 === 2
        const at = end - ((i % 90) + (count - 1 - k) * 5 + (j ? 1 : 2)) * day
        const n =
          i === 0
            ? [3, 2, 1, 1][k]
            : 1 + Number((i * 7 + k * 11 + j) % 41 < 2 + ((i + j) % 11))
        const versions: Proof[] = Array.from({ length: n }, (_, v) => {
          const start = at - (n - v - 1) * day
          const status =
            v < n - 1 || declined ? 'Rejected' : open ? 'Pending' : 'Approved'
          return {
            sample: 'current',
            type: stages[k],
            at: start,
            gates: [
              {
                owner: 'Quality',
                start,
                due: start + 2 * day,
                status,
                ...(status === 'Pending'
                  ? {}
                  : { reviewer: 'Maya Noor', end: start + hour }),
              },
            ],
          }
        })
        const registered = versions[0].at
        projects.push({
          id: 'DEMO-' + (10000 + i * 10 + j * 4 + k),
          category: 'Labels',
          company,
          brand,
          title,
          sku,
          supplier,
          registered,
          deadline: at + 2 * day,
          urgent: false,
          closed: open ? undefined : at + 3 * hour,
          signed: open ? undefined : at + 2 * hour,
          items: [{ name: packaging, versions }],
          log: versions.flatMap((v, index) => {
            const gate = v.gates[0]
            const entry = {
              at: v.at,
              recorded: v.at,
              item: 0,
              version: index + 1,
              operator: 'Demo Marketing',
              label: 'Review requested · Quality',
            }
            return gate.end
              ? [
                  entry,
                  {
                    ...entry,
                    at: gate.end,
                    recorded: gate.end,
                    label:
                      'Quality ' +
                      gate.status.toLowerCase() +
                      ' · Maya Noor' +
                      (gate.status === 'Rejected'
                        ? ' — Check print alignment'
                        : ''),
                  },
                ]
              : [entry]
          }),
        })
      }
    }
  }
  return { records, projects }
}

export type Start = { product: ProductRow; supplier: string; component: string }
export type Directory = ReturnType<typeof catalog>
export function directoryFor(
  records: RecordData[],
  projects: Project[],
  demo: boolean,
  now: number,
) {
  const samples = demo ? sampleLibrary(now) : { records: [], projects: [] }
  return catalog(
    [...samples.records, ...records],
    [...projects, ...samples.projects],
  )
}

// Keep the last signed artwork available while the next revision is reviewed.
export function approvedMaster(versions: MasterArtworkVersion[]) {
  return versions.reduce<MasterArtworkVersion | undefined>((best, v) =>
    v.status === 'Approved' && v.signed && (!best || v.signed > best.signed!)
      ? v : best, undefined)
}
