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
  const rejected = Boolean(v?.gates.some((g) => g.status === 'Rejected'))
  const approved = p.signed || (!rejected && p.closed ? p.closed : undefined)
  return {
    v,
    approved,
    status:
      p.state ||
      (p.signed
        ? 'Approved'
        : rejected
          ? 'Declined'
          : approved
            ? 'Approved'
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
      // Prefer centralized internal Master Artwork root (holding shares or non-Modify origin)
      const primary =
        uniqueArtSubs.find(
          (a) =>
            !a.p.supplier.trim() &&
            (Boolean(a.p.workflow?.nextStages?.length) ||
              a.p.workflow?.artworkSubtype !== 'Modify'),
        ) ||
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
        // Master Artwork (k === 0) is strictly internal: one canonical chain per SKU with no supplier.
        if (k === 0 && j > 0) continue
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
          supplier: k === 0 ? '' : supplier,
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

export type WorkflowSourceGroup = 'supplier_dp' | 'master_artwork' | 'other'

export type WorkflowSourceMatch = {
  kind: 'digital_proof' | 'artwork'
  project: Project
  proof?: Proof
  fileId?: string
  link?: string
  fileName?: string
  versionNumber: number
  supplier: string
  status: string
  at: number
  label: string
  group?: WorkflowSourceGroup
}

export function formatVersionCode(n: number): string {
  return 'V.' + String(Math.max(1, Math.trunc(n))).padStart(2, '0')
}

export function isApprovedStatus(status: string): boolean {
  const s = status.trim().toLowerCase()
  return s === 'approved' || s === 'signed off'
}

export function isDeclinedStatus(status: string): boolean {
  const s = status.trim().toLowerCase()
  return s === 'declined' || s === 'rejected'
}

export function proofVersionStatus(
  proj: Project,
  proof: Proof | undefined,
  isLatest: boolean,
): string {
  if (proof?.gates?.some((g) => g.status === 'Rejected')) return 'Declined'
  if (
    proof?.gates?.length &&
    proof.gates.every((g) => g.status === 'Approved')
  ) {
    return 'Approved'
  }
  if (isLatest) {
    if (proj.state === 'Cancelled') return 'Cancelled'
    if (proj.signed) return 'Approved'
    if (proj.closed) return 'Closed'
    if (proj.workflow?.designFirst && !proj.items[0]?.versions.length) {
      return 'Awaiting upload'
    }
  }
  return 'In review'
}

function projectStageKind(proj: Project): 'artwork' | 'digital_proof' | 'cromalin' | 'cylinder_proof' {
  const wf = proj.workflow?.workflowType
  if (wf === 'digital_proof') return 'digital_proof'
  if (wf === 'cromalin') return 'cromalin'
  if (wf === 'cylinder_proof') return 'cylinder_proof'
  if (wf === 'artwork') return 'artwork'
  const lastType = (proj.items[0]?.versions.at(-1)?.type || '').toLowerCase()
  if (lastType.includes('cylinder')) return 'cylinder_proof'
  if (lastType.includes('cromalin')) return 'cromalin'
  if (lastType.includes('digital')) return 'digital_proof'
  return 'artwork'
}

function isNewerVersion(a: { at: number; versionNumber: number }, b: { at: number; versionNumber: number }): boolean {
  return a.at > b.at || (a.at === b.at && a.versionNumber > b.versionNumber)
}

function pickCompactSupplierProofs(list: WorkflowSourceMatch[]): WorkflowSourceMatch[] {
  if (!list.length) return []
  const newestFirst = list
    .slice()
    .sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber)
  const latestApproved = newestFirst.find((v) => isApprovedStatus(v.status))
  const newestDeclined = newestFirst.find((v) => isDeclinedStatus(v.status))
  const out: WorkflowSourceMatch[] = []
  if (latestApproved) {
    out.push({ ...latestApproved, group: 'supplier_dp' })
    if (
      newestDeclined &&
      (newestDeclined.project.id !== latestApproved.project.id ||
        newestDeclined.versionNumber !== latestApproved.versionNumber) &&
      isNewerVersion(newestDeclined, latestApproved)
    ) {
      out.push({ ...newestDeclined, group: 'supplier_dp' })
    }
    return out
  }
  return [{ ...newestFirst[0], group: 'supplier_dp' }]
}

function formatSourceLabel(
  kind: 'artwork' | 'digital_proof',
  versionNumber: number,
  status: string,
  supplier: string,
): string {
  const parts = [
    kind === 'artwork' ? 'Master Artwork' : 'Digital Proof',
    formatVersionCode(versionNumber),
  ]
  if (kind === 'digital_proof' && supplier) parts.push(supplier)
  if (status) parts.push(status)
  return parts.join(' · ')
}

function latestProofFile(sub: Submission): {
  proof?: Proof
  fileId?: string
  link?: string
} {
  const item = sub.p.items[sub.item]
  const versions = item?.versions ?? []
  for (let i = versions.length - 1; i >= 0; i--) {
    const v = versions[i]
    if (v.file || v.sample === 'current') {
      return {
        proof: v,
        fileId: v.file,
        link: sub.p.workflow?.attachmentLink,
      }
    }
  }
  const latest = versions.at(-1)
  const fileId = sub.p.workflow?.attachmentId
  const link = sub.p.workflow?.attachmentLink
  if (fileId || link) {
    return { proof: latest, fileId, link }
  }
  return { proof: latest }
}

export function resolveMasterArtworkSource(
  row: ProductRow | undefined,
  opts?: { preferApproved?: boolean },
): WorkflowSourceMatch | undefined {
  if (!row?.master?.versions.length) return undefined
  const candidates = row.master.versions
    .filter(
      (v) =>
        Boolean(v.fileId) ||
        Boolean(v.submission.p.workflow?.attachmentLink) ||
        Boolean(v.signed) ||
        v.gates.length > 0,
    )
    .slice()
    .sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber)
  if (!candidates.length) return undefined
  const hasVisual = (v: (typeof candidates)[number]) =>
    Boolean(v.fileId) ||
    Boolean(v.submission.p.workflow?.attachmentLink) ||
    v.submission.p.items[v.submission.item]?.versions[v.localIndex]?.sample ===
      'current'
  const picked = opts?.preferApproved
    ? candidates.find((v) => isApprovedStatus(v.status) && hasVisual(v)) ||
      candidates.find((v) => isApprovedStatus(v.status)) ||
      candidates.find(hasVisual) ||
      candidates[0]
    : candidates.find(hasVisual) || candidates[0]
  const proof =
    picked.submission.p.items[picked.submission.item]?.versions[
      picked.localIndex
    ]
  const fileId =
    picked.fileId || proof?.file || picked.submission.p.workflow?.attachmentId
  const link = picked.submission.p.workflow?.attachmentLink
  return {
    kind: 'artwork',
    project: picked.submission.p,
    proof,
    fileId,
    link,
    fileName: picked.submission.p.workflow?.attachmentFileName,
    versionNumber: picked.versionNumber,
    supplier: '',
    status: picked.status,
    at: picked.at,
    group: 'master_artwork',
    label: formatSourceLabel('artwork', picked.versionNumber, picked.status, ''),
  }
}

export function hasMasterArtworkFile(row: ProductRow | undefined): boolean {
  return Boolean(resolveMasterArtworkSource(row))
}

export type DigitalProofRevisionSupplierOption = {
  supplier: string
  versions: WorkflowSourceMatch[]
}

export function getDigitalProofRevisionOptions(
  row: ProductRow | undefined,
): DigitalProofRevisionSupplierOption[] {
  if (!row) return []
  const digitalProofSubs = [
    ...row.branches.flatMap((b) => b.history),
    ...row.journeys.flatMap((j) => j.history),
  ]
    .filter((sub) => sub.stage === 1)
    .sort((a, b) => b.at - a.at || b.number - a.number)

  const bySupplier = new Map<
    string,
    { supplier: string; versions: WorkflowSourceMatch[] }
  >()
  const seenKeys = new Set<string>()

  const seenSubKeys = new Set<string>()
  const uniqueSubs = digitalProofSubs.filter((sub) => {
    const sk = `${sub.p.id}:${sub.item}`
    if (seenSubKeys.has(sk)) return false
    seenSubKeys.add(sk)
    return true
  })

  for (const sub of uniqueSubs) {
    const rawSupplier = (sub.p.supplier || '').trim()
    const supplier = !isInternalDesignName(rawSupplier) ? rawSupplier : ''
    if (!supplier) continue
    const supKey = key(supplier)
    const item = sub.p.items[sub.item]
    const versions = item?.versions ?? []
    let foundInVersions = false

    for (let i = versions.length - 1; i >= 0; i--) {
      const v = versions[i]
      const fileId = v.file || undefined
      const link = sub.p.workflow?.attachmentLink
      if (!fileId && !link && v.sample !== 'current') continue
      const dedup = `${sub.p.id}:${sub.item}:${i}`
      if (seenKeys.has(dedup)) continue
      seenKeys.add(dedup)
      foundInVersions = true
      const verNum = displayVersion(sub.p, i + 1)
      const isLatest = i === versions.length - 1
      const verApproved =
        v.gates.length > 0 && v.gates.every((g) => g.status === 'Approved')
      const verDeclined = v.gates.some((g) => g.status === 'Rejected')
      const verStatus = isLatest
        ? sub.status
        : verDeclined
          ? 'Declined'
          : verApproved
            ? 'Approved'
            : 'Closed'
      if (!bySupplier.has(supKey)) {
        bySupplier.set(supKey, { supplier, versions: [] })
      }
      bySupplier.get(supKey)!.versions.push({
        kind: 'digital_proof',
        project: sub.p,
        proof: v,
        fileId,
        link,
        fileName: sub.p.workflow?.attachmentFileName,
        versionNumber: verNum,
        supplier,
        status: verStatus,
        at: v.at || sub.at,
        group: 'supplier_dp',
        label: formatSourceLabel('digital_proof', verNum, verStatus, supplier),
      })
    }

    if (!foundInVersions) {
      const media = latestProofFile(sub)
      if (!media.fileId && !media.link && media.proof?.sample !== 'current') {
        continue
      }
      const dedup = `${sub.p.id}:${sub.item}:workflow`
      if (seenKeys.has(dedup)) continue
      seenKeys.add(dedup)
      if (!bySupplier.has(supKey)) {
        bySupplier.set(supKey, { supplier, versions: [] })
      }
      bySupplier.get(supKey)!.versions.push({
        kind: 'digital_proof',
        project: sub.p,
        proof: media.proof,
        fileId: media.fileId,
        link: media.link,
        fileName: sub.p.workflow?.attachmentFileName,
        versionNumber: sub.number,
        supplier,
        status: sub.status,
        at: sub.at,
        group: 'supplier_dp',
        label: formatSourceLabel(
          'digital_proof',
          sub.number,
          sub.status,
          supplier,
        ),
      })
    }
  }

  return [...bySupplier.values()]
    .map((entry) => ({
      supplier: entry.supplier,
      versions: entry.versions.sort(
        (a, b) => b.at - a.at || b.versionNumber - a.versionNumber,
      ),
    }))
    .sort((a, b) => {
      const aApprovedAt = Math.max(
        0,
        ...a.versions.filter((v) => isApprovedStatus(v.status)).map((v) => v.at),
      )
      const bApprovedAt = Math.max(
        0,
        ...b.versions.filter((v) => isApprovedStatus(v.status)).map((v) => v.at),
      )
      if (aApprovedAt !== bApprovedAt) return bApprovedAt - aApprovedAt
      return a.supplier.localeCompare(b.supplier)
    })
}

export function resolveProofRevisionSource(
  row: ProductRow | undefined,
  supplier?: string,
  targetProjectId?: string,
  targetVersionNumber?: number,
): WorkflowSourceMatch | undefined {
  if (!row) return undefined
  const options = getDigitalProofRevisionOptions(row)
  if (!options.length) return undefined

  const filtered =
    supplier && supplier.trim()
      ? options.filter((opt) => key(opt.supplier) === key(supplier))
      : options
  const allVersions = filtered
    .flatMap((opt) => opt.versions)
    .sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber)
  if (!allVersions.length) return undefined

  if (targetProjectId) {
    const exactVer =
      targetVersionNumber !== undefined
        ? allVersions.find(
            (v) =>
              v.project.id === targetProjectId &&
              v.versionNumber === targetVersionNumber,
          )
        : undefined
    if (exactVer) return exactVer
    const exactProj = allVersions.find((v) => v.project.id === targetProjectId)
    if (exactProj) return exactProj
  }

  // Prefer latest Approved by default for Digital Proof revisions
  return (
    allVersions.find((v) => isApprovedStatus(v.status)) || allVersions[0]
  )
}

export function hasProofRevisionFile(row: ProductRow | undefined): boolean {
  return Boolean(resolveProofRevisionSource(row))
}

export function getPreviousVersionPreviews(
  row: ProductRow | undefined,
  mode: 'modify_artwork' | 'revision_proof' | 'new_proof',
  supplier?: string,
): WorkflowSourceMatch[] {
  if (!row) return []

  if (mode === 'modify_artwork') {
    const latest = resolveMasterArtworkSource(row, { preferApproved: false })
    return latest ? [latest] : []
  }

  if (mode === 'new_proof') {
    const approvedMaster = resolveMasterArtworkSource(row, {
      preferApproved: true,
    })
    return approvedMaster ? [approvedMaster] : []
  }

  // revision_proof:
  // - Only selected supplier's Digital Proof: latest Approved (+ newest Declined if newer)
  // - Plus single latest Master Artwork for reference
  const dpOptions = getDigitalProofRevisionOptions(row)
  const filtered =
    supplier && supplier.trim()
      ? dpOptions.filter((o) => key(o.supplier) === key(supplier))
      : dpOptions
  const compactDp = pickCompactSupplierProofs(
    filtered.flatMap((o) => o.versions),
  )
  const latestMaster = resolveMasterArtworkSource(row, {
    preferApproved: false,
  })
  return latestMaster ? [...compactDp, latestMaster] : compactDp
}

/**
 * Returns the FULL reverse-chronological previous version list for Start Workflow
 * dropdowns across all workflow types so users can inspect every Approved, Declined,
 * and In Review version and choose which exact version to base the new workflow on.
 */
export function getAllPreviousVersionPreviews(
  row: ProductRow | undefined,
  workflowType: WorkflowType,
  supplier?: string,
): WorkflowSourceMatch[] {
  if (!row) return []

  const masterVersions: WorkflowSourceMatch[] = (row.master?.versions || [])
    .slice()
    .sort((a, b) => b.versionNumber - a.versionNumber || b.at - a.at)
    .map((v) => {
      const proof =
        v.submission.p.items[v.submission.item]?.versions[v.localIndex]
      const fileId =
        v.fileId || proof?.file || v.submission.p.workflow?.attachmentId
      const link = v.submission.p.workflow?.attachmentLink
      return {
        kind: 'artwork' as const,
        project: v.submission.p,
        proof,
        fileId,
        link,
        fileName: v.submission.p.workflow?.attachmentFileName,
        versionNumber: v.versionNumber,
        supplier: '',
        status: v.status,
        at: v.at,
        group: 'master_artwork' as const,
        label: formatSourceLabel('artwork', v.versionNumber, v.status, ''),
      }
    })

  if (workflowType === 'artwork') {
    return masterVersions
  }

  const dpOptions = getDigitalProofRevisionOptions(row)
  const normSup = key(supplier || '')
  const matchingDpVersions: WorkflowSourceMatch[] = normSup
    ? dpOptions
        .filter((o) => key(o.supplier) === normSup)
        .flatMap((o) => o.versions)
        .slice()
        .sort((a, b) => b.versionNumber - a.versionNumber || b.at - a.at)
    : []

  if (workflowType === 'digital_proof') {
    return [...matchingDpVersions, ...masterVersions]
  }

  // Later proof stages (cromalin / cylinder_proof): prior same-stage for supplier + DP for supplier + Master Artwork
  const stageIdx = types.indexOf(workflowType)
  const sameStageVersions: WorkflowSourceMatch[] = []
  if (stageIdx >= 2 && normSup && row.journeys) {
    for (const j of row.journeys) {
      if (key(j.supplier) !== normSup) continue
      for (const h of j.history) {
        if (h.stage !== stageIdx) continue
        const p = h.p
        if (!p) continue
        const proof = p.items[h.item]?.versions.at(-1)
        const fileId = proof?.file || p.workflow?.attachmentId
        const link = p.workflow?.attachmentLink
        const status = h.approved
          ? 'Approved'
          : proof?.gates.some((g) => g.status === 'Rejected')
            ? 'Declined'
            : proof?.gates.some((g) => g.status === 'Pending')
              ? 'In Review'
              : h.status || 'Pending'
        sameStageVersions.push({
          kind: 'digital_proof',
          project: p,
          proof,
          fileId,
          link,
          fileName: p.workflow?.attachmentFileName,
          versionNumber: h.number,
          supplier: j.supplier,
          status,
          at: proof?.at || h.at || p.registered,
          group: 'supplier_dp',
          label: `${types[stageIdx] === 'cromalin' ? 'Cromalin' : 'Cylinder Proof'} ${formatVersionCode(h.number)} · ${status}${j.supplier ? ` · ${j.supplier}` : ''}`,
        })
      }
    }
    sameStageVersions.sort(
      (a, b) => b.versionNumber - a.versionNumber || b.at - a.at,
    )
  }

  return [...sameStageVersions, ...matchingDpVersions, ...masterVersions]
}

/**
 * Shared single-source-of-truth resolver used by Project Details.
 * Mirrors the exact confirmed rules from the Single-SKU Launcher:
 * - Modify Artwork: single latest Master Artwork (even if Declined)
 * - New Digital Proof: single latest Approved Master Artwork (fallback to latest with media)
 * - Revision Digital Proof: same supplier only -> latest Approved (+ newest Declined if newer) + single latest Master Artwork
 */
export function resolveProjectPreviousVersions(
  p: Project,
  projects: Project[],
): WorkflowSourceMatch[] {
  const wf = p.workflow?.workflowType
  const isModifyArtwork =
    wf === 'artwork' && p.workflow?.artworkSubtype === 'Modify'
  const isNewDigitalProof =
    wf === 'digital_proof' && p.workflow?.proofSubtype !== 'Revision'
  const isRevisionDigitalProof =
    wf === 'digital_proof' && p.workflow?.proofSubtype === 'Revision'
  const isLaterProof = wf === 'cromalin' || wf === 'cylinder_proof'

  if (
    !isModifyArtwork &&
    !isNewDigitalProof &&
    !isRevisionDigitalProof &&
    !isLaterProof &&
    !p.workflow?.previousId &&
    !p.workflow?.sharedFrom?.artworkId
  ) {
    return []
  }

  const normSku = key(p.sku)
  const normSup = key(p.supplier || '')
  const directId = p.workflow?.previousId
  const sharedId = p.workflow?.sharedFrom?.artworkId

  const sameProduct = (other: Project) => {
    if (p.productId && other.productId && other.productId === p.productId) {
      return true
    }
    return Boolean(normSku) && key(other.sku) === normSku
  }

  const collectEntries = (
    list: Project[],
    kindFilter: 'artwork' | 'digital_proof' | 'any',
  ): WorkflowSourceMatch[] => {
    const out: WorkflowSourceMatch[] = []
    const seen = new Set<string>()
    for (const cand of list) {
      if (cand.id === p.id) continue
      const stageKind = projectStageKind(cand)
      if (kindFilter === 'artwork' && stageKind !== 'artwork') continue
      if (kindFilter === 'digital_proof' && stageKind !== 'digital_proof') {
        continue
      }
      const mappedKind: 'artwork' | 'digital_proof' =
        stageKind === 'artwork' ? 'artwork' : 'digital_proof'
      const sup =
        mappedKind === 'artwork' ? '' : (cand.supplier || '').trim()
      const item = cand.items[0]
      const versions = item?.versions ?? []
      let found = false
      for (let i = versions.length - 1; i >= 0; i--) {
        const v = versions[i]
        const fileId = v.file || undefined
        const link = cand.workflow?.attachmentLink
        if (!fileId && !link && v.sample !== 'current') continue
        const dk = `${cand.id}:${i}`
        if (seen.has(dk)) continue
        seen.add(dk)
        found = true
        const verNum = displayVersion(cand, i + 1)
        const status = proofVersionStatus(cand, v, i === versions.length - 1)
        out.push({
          kind: mappedKind,
          project: cand,
          proof: v,
          fileId,
          link,
          fileName: cand.workflow?.attachmentFileName,
          versionNumber: verNum,
          supplier: sup,
          status,
          at: v.at || cand.signed || cand.registered,
          group: mappedKind === 'artwork' ? 'master_artwork' : 'supplier_dp',
          label: formatSourceLabel(mappedKind, verNum, status, sup),
        })
      }
      if (!found && (cand.workflow?.attachmentId || cand.workflow?.attachmentLink)) {
        const dk = `${cand.id}:workflow`
        if (seen.has(dk)) continue
        seen.add(dk)
        const verNum = displayVersion(cand, Math.max(1, versions.length))
        const lastProof = versions.at(-1)
        const status = proofVersionStatus(cand, lastProof, true)
        out.push({
          kind: mappedKind,
          project: cand,
          proof: lastProof,
          fileId: cand.workflow.attachmentId,
          link: cand.workflow.attachmentLink,
          fileName: cand.workflow?.attachmentFileName,
          versionNumber: verNum,
          supplier: sup,
          status,
          at: lastProof?.at || cand.signed || cand.registered,
          group: mappedKind === 'artwork' ? 'master_artwork' : 'supplier_dp',
          label: formatSourceLabel(mappedKind, verNum, status, sup),
        })
      }
    }
    return out.sort((a, b) => b.at - a.at || b.versionNumber - a.versionNumber)
  }

  const pickSingleMaster = (): WorkflowSourceMatch | undefined => {
    const directCandidates: Project[] = []
    if (sharedId) {
      const sp = projects.find((o) => o.id === sharedId)
      if (sp) directCandidates.push(sp)
    }
    if (directId) {
      const dp = projects.find((o) => o.id === directId)
      if (dp && projectStageKind(dp) === 'artwork') directCandidates.push(dp)
    }
    const matching = projects.filter(
      (o) =>
        o.id !== p.id &&
        sameProduct(o) &&
        projectStageKind(o) === 'artwork',
    )
    const masterList = collectEntries(
      [...directCandidates, ...matching],
      'artwork',
    )
    if (!masterList.length) return undefined

    if (isNewDigitalProof) {
      return (
        masterList.find((m) => isApprovedStatus(m.status)) || masterList[0]
      )
    }
    // For Modify Artwork & Revision DP: honor explicit user-selected base version if present
    if (isModifyArtwork && directId) {
      const baseVer = p.workflow?.baseVersion
      const directMatch =
        (baseVer
          ? masterList.find(
              (m) => m.project.id === directId && m.versionNumber === baseVer,
            )
          : undefined) || masterList.find((m) => m.project.id === directId)
      if (directMatch) return directMatch
    }
    return masterList[0]
  }

  if (isModifyArtwork) {
    const singleMaster = pickSingleMaster()
    return singleMaster ? [singleMaster] : []
  }

  if (isNewDigitalProof) {
    const approvedMaster = pickSingleMaster()
    return approvedMaster ? [approvedMaster] : []
  }

  if (isRevisionDigitalProof) {
    const sameSupProjects = projects.filter((o) => {
      if (o.id === p.id) return false
      if (!sameProduct(o)) return false
      if (projectStageKind(o) !== 'digital_proof') return false
      if (!normSup) return true
      return key(o.supplier || '') === normSup
    })
    const directProj = directId
      ? projects.find(
          (o) =>
            o.id === directId &&
            o.id !== p.id &&
            projectStageKind(o) === 'digital_proof' &&
            (!normSup || key(o.supplier || '') === normSup),
        )
      : undefined
    const dpEntries = collectEntries(
      directProj ? [directProj, ...sameSupProjects] : sameSupProjects,
      'digital_proof',
    )
    const compactDp = pickCompactSupplierProofs(dpEntries)
    const latestMaster = pickSingleMaster()
    return latestMaster ? [...compactDp, latestMaster] : compactDp
  }

  // Cromalin / Cylinder Proof / fallback linked workflow
  const linkedProjects: Project[] = []
  if (directId) {
    const dp = projects.find((o) => o.id === directId)
    if (dp) linkedProjects.push(dp)
  }
  if (sharedId) {
    const sp = projects.find((o) => o.id === sharedId)
    if (sp) linkedProjects.push(sp)
  }
  const sameSupRelated = projects.filter(
    (o) =>
      o.id !== p.id &&
      sameProduct(o) &&
      (projectStageKind(o) === 'artwork' ||
        !normSup ||
        key(o.supplier || '') === normSup),
  )
  const all = collectEntries([...linkedProjects, ...sameSupRelated], 'any')
  const dpCompact = pickCompactSupplierProofs(
    all.filter((e) => e.kind === 'digital_proof'),
  )
  const masterOne =
    all.find((e) => e.kind === 'artwork' && isApprovedStatus(e.status)) ||
    all.find((e) => e.kind === 'artwork')
  return masterOne ? [...dpCompact, masterOne] : dpCompact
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
  return versions.reduce<MasterArtworkVersion | undefined>(
    (best, v) =>
      v.status === 'Approved' &&
      v.signed &&
      (!best ||
        v.signed > best.signed! ||
        (v.signed === best.signed! && v.versionNumber > best.versionNumber))
        ? v
        : best,
    undefined,
  )
}
