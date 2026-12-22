import {
  isInternalDesignName,
  type ApproverInfo,
  type Category,
  type Owner,
  type PriorityLevel,
  type Project,
  type WorkflowType,
} from './domain.ts'

export const WORKFLOW_OPTIONS: {
  id: WorkflowType
  label: string
  short: string
  hint: string
  routeLabel: string
}[] = [
  {
    id: 'artwork',
    label: 'Artwork',
    short: 'Artwork',
    hint: 'Design creation or modification',
    routeLabel: 'Routes to Design Studio',
  },
  {
    id: 'digital_proof',
    label: 'Digital Proof',
    short: 'Digital',
    hint: 'Supplier PDF or render check',
    routeLabel: 'Parallel review',
  },
  {
    id: 'cromalin',
    label: 'Cromalin',
    short: 'Cromalin',
    hint: 'Hard-copy color calibration',
    routeLabel: 'Parallel review',
  },
  {
    id: 'cylinder_proof',
    label: 'Cylinder',
    short: 'Cylinder',
    hint: 'Gravure engraving & dieline',
    routeLabel: 'Parallel review',
  },
]

export const CHANNEL_OPTIONS: {
  label: string
  category: Category
  desc: string
}[] = [
  {
    label: 'Packaging & Labels',
    category: 'Labels',
    desc: 'Bottles, pouches, cartons, labels',
  },
  {
    label: 'P.O.S.M',
    category: 'POSM',
    desc: 'Displays, wobblers, shelf strips',
  },
  {
    label: 'Branding',
    category: 'Branding',
    desc: 'Guidelines, fleet livery, uniforms',
  },
  {
    label: 'Miscellaneous',
    category: 'Misc',
    desc: 'Holograms, tamper seals, tags',
  },
]

export const COMPANY_PRESETS = ['Zad Holding', 'QFM', 'QBake', 'Dandy', 'Al-Maha']

export const COMPANY_BRAND_MAP: Record<string, string[]> = {
  'Zad Holding': ['AL RAI', 'ZAIN', 'Zad'],
  QFM: ['QFM', 'Al Maha', 'Zad Gold'],
  QBake: ['QBake', 'QBake Brioche', 'QBake Artisanal'],
  Dandy: ['Dandy', 'Dandy Fresh', 'Dandy Gold'],
  'Al-Maha': ['Al-Maha', 'Al-Maha Dairy'],
}

export const SUPPLIER_PRESETS = [
  'Gulf Packaging & Printing Co.',
  'Qatar Flexible Packaging',
  'Al Raya Print & Pack',
  'Doha Corrugated Boxes',
  'Oryx Labels & Sleeves',
]

export const PRODUCT_CATEGORY_PRESETS = [
  'Cooking Oil',
  'Flour & Grains',
  'Bakery & Pastries',
  'Dairy & Juice',
  'Rice & Pulses',
  'Condiments & Sauces',
  'Beverages',
  'Retail Display & POSM',
]

export const PACK_SIZE_PRESETS = [
  '250 ml',
  '500 ml',
  '750 ml',
  '1 L',
  '1.8 L',
  '5 L',
  '500 g',
  '1 Kg',
  '5 Kg',
  '10 Kg',
]

export const REVIEWABLE_DEPTS: Owner[] = [
  'Quality',
  'Arabic',
  'Production',
  'Marketing',
  'Design',
  'Procurement',
]

export const DEFAULT_APPROVERS: Record<Owner, ApproverInfo> = {
  Design: {
    userId: 'usr_des_nazir',
    userName: 'Nazir Abbas',
    email: 'nazir@zad.qa',
  },
  Quality: {
    userId: 'usr_qa_qfi',
    userName: 'Quality',
    email: 'quality@qfi.qa',
  },
  Arabic: {
    userId: 'usr_ara',
    userName: 'Shadi',
    email: 'shadi@zad.qa',
  },
  Production: {
    userId: 'usr_prod',
    userName: 'Production Lead',
    email: 'production@zad.qa',
  },
  Marketing: {
    userId: 'usr_mkt_safwan',
    userName: 'Safwan Asif',
    email: 'qfirestaurantchannel@gmail.com',
  },
  Procurement: {
    userId: 'usr_proc',
    userName: 'Procurement Desk',
    email: 'procurement@zad.qa',
  },
  Supplier: {
    userId: 'usr_sup',
    userName: 'Supplier Contact',
    email: '',
  },
}

export function uniqueStrings(list: (string | undefined)[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const val = (raw || '').trim()
    if (!val || val === 'Sample range') continue
    const key = val.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(val)
  }
  return out
}

export function formatPackSize(raw: string): string {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(ml|l|g|kg|gm|ltr|pcs|pack)$/i)
  if (!m) return raw.trim()
  const num = m[1]
  const u = m[2].toLowerCase()
  const unit =
    u === 'l' || u === 'ltr'
      ? 'L'
      : u === 'kg'
        ? 'Kg'
        : u === 'gm' || u === 'g'
          ? 'g'
          : u === 'ml'
            ? 'ml'
            : u
  return `${num} ${unit}`
}

export function channelForCategory(category?: Category): string {
  return (
    CHANNEL_OPTIONS.find((c) => c.category === category)?.label ||
    'Packaging & Labels'
  )
}

export function categoryForChannel(channel: string): Category {
  return (
    CHANNEL_OPTIONS.find((c) => c.label === channel)?.category || 'Labels'
  )
}

export function prioritySlaHours(priority: PriorityLevel): number {
  return priority === 'Urgent' ? 12 : priority === 'High' ? 24 : 48
}

export function collectKnownBrands(projects: Project[]): string[] {
  const presetBrands = Object.values(COMPANY_BRAND_MAP).flat()
  return uniqueStrings([...projects.map((p) => p.brand), ...presetBrands])
}

export function collectKnownCompanies(projects: Project[]): string[] {
  return uniqueStrings([...projects.map((p) => p.company), ...COMPANY_PRESETS])
}

export function collectKnownSuppliers(projects: Project[]): string[] {
  return uniqueStrings([
    ...projects
      .map((p) => p.supplier)
      .filter((s) => !isInternalDesignName(s)),
    ...SUPPLIER_PRESETS,
  ])
}

export function inferCompanyForBrand(
  brand: string,
  projects: Project[],
): string {
  const norm = brand.trim().toLowerCase()
  if (!norm) return ''
  const historyMatch = projects
    .slice()
    .sort((a, b) => b.registered - a.registered)
    .find((p) => p.brand.trim().toLowerCase() === norm && p.company.trim())
  if (historyMatch) return historyMatch.company.trim()
  for (const [company, brands] of Object.entries(COMPANY_BRAND_MAP)) {
    if (brands.some((b) => b.toLowerCase() === norm)) return company
  }
  return ''
}

export function inferBrandFromText(
  text: string,
  projects: Project[],
): string {
  const norm = ` ${text.toLowerCase().replace(/[_.\-/]+/g, ' ')} `
  const brands = collectKnownBrands(projects).sort((a, b) => b.length - a.length)
  for (const b of brands) {
    const token = b.toLowerCase().trim()
    if (token.length < 2) continue
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i').test(norm)) return b
  }
  return ''
}

export type FilenameInference = {
  title?: string
  workflowType?: WorkflowType
  artworkSubtype?: 'New' | 'Modify'
  proofSubtype?: 'New' | 'Revision'
  brand?: string
  company?: string
  packSize?: string
  stageVersion?: string
  sku?: string
  category?: Category
  artworkChannel?: string
  priority?: PriorityLevel
  matchedFrom: string[]
}

export function parseFilename(
  filename: string,
  projects: Project[],
): FilenameInference {
  const matchedFrom: string[] = []
  const base = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!base) return { matchedFrom }

  const normalized = base.replace(/[-]+/g, ' ')
  const lower = normalized.toLowerCase()

  let workflowType: WorkflowType | undefined
  let proofSubtype: 'New' | 'Revision' | undefined
  let artworkSubtype: 'New' | 'Modify' | undefined
  if (/\bcromalin\b/.test(lower)) {
    workflowType = 'cromalin'
    matchedFrom.push('Cromalin type')
  } else if (/\bcylinder\b|\bgravure\b/.test(lower)) {
    workflowType = 'cylinder_proof'
    matchedFrom.push('Cylinder type')
  } else if (/\bdigital\b|\bproof\b|\bprepress\b|\bpdf\b/.test(lower)) {
    workflowType = 'digital_proof'
    matchedFrom.push('Digital Proof type')
  } else if (/\bartwork\b|\bmaster\b|\bkeyline\b|\bdieline\b/.test(lower)) {
    workflowType = 'artwork'
    matchedFrom.push('Artwork type')
  }

  const versionMatch = lower.match(/\b(?:v|ver|version|rev|r)\.?\s?(\d{1,2})\b/)
  let stageVersion: string | undefined
  if (versionMatch) {
    const vNum = Number(versionMatch[1])
    stageVersion = `v.${vNum}`
    if (vNum >= 2) {
      proofSubtype = 'Revision'
      artworkSubtype = 'Modify'
    }
    matchedFrom.push(stageVersion)
  } else if (/\brevision\b|\brev\b|\bmodify\b|\bupdate\b/.test(lower)) {
    proofSubtype = 'Revision'
    artworkSubtype = 'Modify'
  }

  const packMatch = normalized.match(
    /\b(\d+(?:\.\d+)?)\s?(ml|ltr|l|kg|gm|g|pcs)\b/i,
  )
  let packSize: string | undefined
  if (packMatch) {
    packSize = formatPackSize(`${packMatch[1]}${packMatch[2]}`)
    matchedFrom.push(packSize)
  }

  const skuMatch = base.match(
    /\b((?:SKU|ART|WF|QFI|QFM|QB|AR|ZN)[-\s]?\d{3,8}|\d{6,13})\b/i,
  )
  let sku: string | undefined
  if (skuMatch) {
    sku = skuMatch[1].replace(/\s+/g, '-').toUpperCase()
    matchedFrom.push(`SKU ${sku}`)
  }

  let priority: PriorityLevel | undefined
  if (/\burgent\b|\brush\b|\basap\b/.test(lower)) {
    priority = 'Urgent'
    matchedFrom.push('Urgent priority')
  } else if (/\bhigh\b|\bpriority\b/.test(lower)) {
    priority = 'High'
    matchedFrom.push('High priority')
  }

  let artworkChannel: string | undefined
  let category: Category | undefined
  if (/\bposm\b|\bdisplay\b|\bwobbler\b|\bshelf\b|\bstand\b|\bposter\b/.test(lower)) {
    category = 'POSM'
    artworkChannel = 'P.O.S.M'
    matchedFrom.push('POSM')
  } else if (/\bfleet\b|\buniform\b|\bbrand\s?guide\b|\bsignage\b|\blogo\b/.test(lower)) {
    category = 'Branding'
    artworkChannel = 'Branding'
    matchedFrom.push('Branding')
  } else if (/\bhologram\b|\bseal\b|\btag\b|\bsticker\b|\bmisc\b/.test(lower)) {
    category = 'Misc'
    artworkChannel = 'Miscellaneous'
    matchedFrom.push('Misc')
  } else if (/\blabel\b|\bpouch\b|\bcarton\b|\bbottle\b|\bsleeve\b|\bpack\b/.test(lower)) {
    category = 'Labels'
    artworkChannel = 'Packaging & Labels'
  }

  const brand = inferBrandFromText(normalized, projects)
  let company: string | undefined
  if (brand) {
    company = inferCompanyForBrand(brand, projects) || undefined
    matchedFrom.push(brand)
  }

  // Clean noise tokens from filename to form a crisp human-readable title
  let cleanTitle = normalized
    .replace(/\b(?:v|ver|version|rev|r)\.?\s?\d{1,2}\b/gi, ' ')
    .replace(/\b(?:final|finals|print|ready|press|approved|draft|new|copy|hi\s?res|low\s?res|cmyk|rgb|urgent|rush|asap|proof|digital|cromalin|cylinder|gravure|artwork|revision|rev|modify)\b/gi, ' ')
  if (skuMatch) {
    cleanTitle = cleanTitle.replace(skuMatch[0].replace(/[-]+/g, ' '), ' ')
  }
  cleanTitle = cleanTitle
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const title = cleanTitle
    ? cleanTitle
        .split(' ')
        .map((w) =>
          w.length <= 3 && /^[A-Z0-9]+$/.test(w)
            ? w
            : w.charAt(0).toUpperCase() + w.slice(1),
        )
        .join(' ')
    : base

  return {
    title,
    workflowType,
    artworkSubtype,
    proofSubtype,
    brand: brand || undefined,
    company,
    packSize,
    stageVersion,
    sku,
    category,
    artworkChannel,
    priority,
    matchedFrom,
  }
}

export type HistorySuggestion = {
  sourceProject?: Project
  sourceLabel?: string
  company?: string
  supplier?: string
  category?: Category
  artworkChannel?: string
  productCategory?: string
  priority?: PriorityLevel
  reviewDepts: Owner[]
  approvers: Partial<Record<Owner, ApproverInfo>>
  slaHours: number
}

export function getHistoryDefaults(
  projects: Project[],
  brand: string,
  workflowType: WorkflowType,
  title = '',
): HistorySuggestion {
  const sorted = projects
    .filter((p) => p.brand !== 'Sample range')
    .slice()
    .sort((a, b) => b.registered - a.registered)

  const normBrand = brand.trim().toLowerCase()
  const normTitle = title.trim().toLowerCase()
  const titleWords = normTitle.split(/[^a-z0-9]+/).filter((w) => w.length >= 3)

  const exactBrandAndType = normBrand
    ? sorted.find(
        (p) =>
          p.brand.trim().toLowerCase() === normBrand &&
          p.workflow?.workflowType === workflowType,
      )
    : undefined
  const brandMatch = normBrand
    ? sorted.find((p) => p.brand.trim().toLowerCase() === normBrand)
    : undefined
  const titleMatch = titleWords.length
    ? sorted.find((p) => {
        const pt = p.title.toLowerCase()
        return titleWords.every((w) => pt.includes(w))
      })
    : undefined
  const typeMatch = sorted.find(
    (p) => p.workflow?.workflowType === workflowType,
  )

  const ref = exactBrandAndType || brandMatch || titleMatch || typeMatch
  const company =
    (normBrand && inferCompanyForBrand(brand, sorted)) ||
    ref?.company?.trim() ||
    ''
  const rawSupplier = ref?.supplier?.trim() || ''
  const supplier = isInternalDesignName(rawSupplier) ? '' : rawSupplier
  const category = ref?.category || 'Labels'
  const artworkChannel =
    ref?.workflow?.artworkChannel || channelForCategory(category)
  const productCategory = ref?.workflow?.productCategory?.trim() || ''
  const priority: PriorityLevel = ref?.workflow?.priority || 'Normal'

  const defaultDepts: Owner[] =
    category === 'POSM'
      ? ['Production', 'Marketing']
      : ['Quality', 'Arabic', 'Production', 'Marketing']

  const refDepts = ref?.workflow?.selectedReviewDepts?.filter((d) =>
    REVIEWABLE_DEPTS.includes(d),
  )
  const reviewDepts: Owner[] = refDepts?.length ? refDepts : defaultDepts

  const approvers: Partial<Record<Owner, ApproverInfo>> = {}
  for (const d of REVIEWABLE_DEPTS) {
    approvers[d] = ref?.workflow?.assignedApprovers?.[d] || DEFAULT_APPROVERS[d]
  }

  let sourceLabel: string | undefined
  if (exactBrandAndType || brandMatch) {
    sourceLabel = `Matched from past ${brand.trim()} project`
  } else if (titleMatch) {
    sourceLabel = `Matched from "${titleMatch.title}"`
  }

  return {
    sourceProject: ref,
    sourceLabel,
    company,
    supplier,
    category,
    artworkChannel,
    productCategory,
    priority,
    reviewDepts,
    approvers,
    slaHours: prioritySlaHours(priority),
  }
}

export function matchTitleHistory(
  query: string,
  projects: Project[],
  limit = 5,
): Project[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const words = q.split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  const scored: { p: Project; score: number }[] = []

  for (const p of projects) {
    const title = p.title.toLowerCase()
    if (!title) continue
    if (seen.has(title)) continue
    let score = 0
    if (title.startsWith(q)) score = 100
    else if (words.every((w) => title.split(/[^a-z0-9]+/).some((tw) => tw.startsWith(w))))
      score = 80
    else if (title.includes(q)) score = 50
    else if (p.brand && p.brand.toLowerCase().startsWith(q)) score = 40
    if (score > 0) {
      seen.add(title)
      scored.push({ p, score })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || b.p.registered - a.p.registered)
    .slice(0, limit)
    .map((x) => x.p)
}
