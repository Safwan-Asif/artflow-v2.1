import { deepseekModel, deepseekOptions } from './deepseek.ts'
import { officialCode } from '../src/libraryData.ts'
import type { Owner, PriorityLevel, WorkflowType } from '../src/domain.ts'
import {
  CHANNEL_OPTIONS,
  PRODUCT_CATEGORY_PRESETS,
  REVIEWABLE_DEPTS,
  WORKFLOW_OPTIONS,
  formatPackSize,
} from '../src/smartDefaults.ts'

export type ExtractedWorkflow = {
  title?: string
  sku?: string
  brand?: string
  company?: string
  packSize?: string
  supplier?: string
  productCategory?: string
  deliverables?: string
  workflowType?: WorkflowType
  artworkSubtype?: 'New' | 'Modify'
  proofSubtype?: 'New' | 'Revision'
  artworkChannel?: string
  priority?: PriorityLevel
  stageVersion?: string
  selectedDepts?: Owner[]
  deadlineHours?: number
  remarks?: string
}

export type CatalogHints = {
  companies: string[]
  brands: string[]
  suppliers: string[]
  products: {
    sku: string
    title: string
    brand: string
    company: string
    pack: string
    category: string
    packaging: string
  }[]
}

export type ExtractionResult = {
  products?: ExtractedWorkflow[]
  source: 'deepseek' | 'fallback'
  model?: string
  diagnostic?: string
  reason?: 'missing_api_key' | 'upstream_error'
  extracted: ExtractedWorkflow
}

const WORKFLOW_TYPES: readonly WorkflowType[] = [
  'artwork',
  'digital_proof',
  'cromalin',
  'cylinder_proof',
]
const PRIORITIES: readonly PriorityLevel[] = ['Normal', 'High', 'Urgent']
const CHANNELS = CHANNEL_OPTIONS.map((c) => c.label)

function cleanStr(v: unknown, maxLen = 200): string | undefined {
  if (typeof v !== 'string') return undefined
  const trimmed = v.replace(/\s+/g, ' ').trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, maxLen)
}

function normalizeWorkflowType(v: unknown): WorkflowType | undefined {
  if (typeof v !== 'string') return undefined
  const s = v
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_')
  if (WORKFLOW_TYPES.includes(s as WorkflowType)) return s as WorkflowType
  const matched = WORKFLOW_OPTIONS.find((o) =>
    [o.label, o.short, o.id.replaceAll('_', ' ')].some(
      (k) => k.toLowerCase() === v.trim().toLowerCase(),
    ),
  )
  return matched?.id
}

function normalizeChannel(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const low = v.trim().toLowerCase()
  const exact = CHANNELS.find((c) => c.toLowerCase() === low)
  if (exact) return exact
  if (/posm|display|wobbler|shelf|stand|poster/.test(low)) return 'P.O.S.M'
  if (/brand|fleet|uniform|signage/.test(low)) return 'Branding'
  if (/misc|hologram|seal|tag|sticker/.test(low)) return 'Miscellaneous'
  if (/pack|label|pouch|bottle|carton/.test(low)) return 'Packaging & Labels'
  return undefined
}

function normalizePriority(v: unknown): PriorityLevel | undefined {
  if (typeof v !== 'string') return undefined
  const low = v.trim().toLowerCase()
  if (low === 'urgent' || low === 'rush' || low === 'asap') return 'Urgent'
  if (low === 'high') return 'High'
  if (low === 'normal' || low === 'standard') return 'Normal'
  return PRIORITIES.find((p) => p.toLowerCase() === low)
}

function normalizeStageVersion(v: unknown): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined
  const m = String(v).match(/(\d{1,2})/)
  if (!m) return undefined
  const num = Number(m[1])
  if (!Number.isFinite(num) || num < 1 || num > 99) return undefined
  return `v.${num}`
}

export function sanitizeExtractedWorkflow(raw: unknown): ExtractedWorkflow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const r = raw as Record<string, unknown>

  const workflowType = normalizeWorkflowType(r.workflowType)
  const priority = normalizePriority(r.priority)
  const artworkChannel = normalizeChannel(r.artworkChannel)

  const subRaw = cleanStr(
    r.submissionType ?? r.artworkSubtype ?? r.proofSubtype,
    40,
  )
  let artworkSubtype: 'New' | 'Modify' | undefined
  let proofSubtype: 'New' | 'Revision' | undefined
  if (subRaw) {
    const isRev = /rev|mod|upd|edit|change|amend|v\.?\s*[2-9]/i.test(subRaw)
    artworkSubtype = isRev ? 'Modify' : 'New'
    proofSubtype = isRev ? 'Revision' : 'New'
  }

  const rawPack = cleanStr(r.packSize, 40)
  const packSize = rawPack ? formatPackSize(rawPack) : undefined

  const selectedDepts = Array.isArray(r.selectedDepts)
    ? Array.from(
        new Set(
          r.selectedDepts
            .map((d) =>
              typeof d === 'string'
                ? REVIEWABLE_DEPTS.find(
                    (dept) => dept.toLowerCase() === d.trim().toLowerCase(),
                  )
                : undefined,
            )
            .filter((d): d is Owner => Boolean(d)),
        ),
      )
    : undefined

  let deadlineHours: number | undefined
  if (
    typeof r.deadlineHours === 'number' &&
    Number.isFinite(r.deadlineHours) &&
    r.deadlineHours >= 1 &&
    r.deadlineHours <= 24 * 60
  ) {
    deadlineHours = Math.round(r.deadlineHours)
  }

  const out: ExtractedWorkflow = {
    title: cleanStr(r.title ?? r.description, 160),
    sku: cleanStr(r.sku, 40)?.toUpperCase(),
    brand: cleanStr(r.brand, 80),
    company: cleanStr(r.company, 80),
    packSize,
    supplier: cleanStr(r.supplier, 120),
    productCategory: cleanStr(r.productCategory, 80),
    deliverables: cleanStr(r.deliverables, 160),
    workflowType,
    artworkSubtype,
    proofSubtype,
    artworkChannel,
    priority,
    stageVersion: normalizeStageVersion(r.stageVersion),
    selectedDepts: selectedDepts?.length ? selectedDepts : undefined,
    deadlineHours,
    remarks: cleanStr(r.remarks, 500),
  }

  return Object.fromEntries(
    Object.entries(out).filter(([, v]) => v !== undefined),
  ) as ExtractedWorkflow
}

function normalizeMatchText(v: string): string {
  return v
    .toLowerCase()
    .replace(/[_.\-/,:;()&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchFromList(text: string, list: string[]): string | undefined {
  const norm = ` ${normalizeMatchText(text)} `
  const sorted = [...list].sort((a, b) => b.length - a.length)
  for (const item of sorted) {
    const token = normalizeMatchText(item)
    if (token.length < 2) continue
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i').test(norm)) return item
  }
  return undefined
}

export function heuristicExtractWorkflow(
  requestText: string,
  hints: CatalogHints,
): ExtractedWorkflow {
  const text = requestText.trim()
  if (!text) return {}

  const entries: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:]{1,40}):\s*(.+)$/)
    if (m && m[2].trim()) {
      entries[m[1].trim().toLowerCase()] = m[2].trim()
    }
  }

  const lower = text.toLowerCase()

  const skuEntry =
    entries.itemcode ||
    entries['item code'] ||
    entries['sku code'] ||
    entries.sku
  const skuRegex = text.match(
    /\b((?:SKU|ART|WF|QFI|QFM|QB|AR|ZN|FGF[A-Z]*)[-\s]?\d{2,8}|[A-Z]{3,6}\d{3,6})\b/i,
  )
  const sku = skuEntry
    ? officialCode(skuEntry)
      ? skuEntry.toUpperCase()
      : undefined
    : skuRegex?.[1]?.replace(/\s+/g, '-').toUpperCase()

  const companyEntry = entries.company
  const catalogProduct = sku
    ? hints.products.find(
        (p) =>
          p.sku.toLowerCase() === sku.toLowerCase() &&
          (!companyEntry ||
            p.company.toLowerCase() === companyEntry.toLowerCase()),
      )
    : undefined

  let workflowType = normalizeWorkflowType(entries['workflow type'])
  if (!workflowType) {
    if (/\bcromalin\b/.test(lower)) workflowType = 'cromalin'
    else if (/\bcylinder\b|\bgravure\b/.test(lower))
      workflowType = 'cylinder_proof'
    else if (/\bdigital\s*proof\b|\bproof\b|\bpdf\b|\bprepress\b/.test(lower))
      workflowType = 'digital_proof'
    else if (/\bartwork\b|\bkeyline\b|\bdieline\b|\bdesign\b/.test(lower))
      workflowType = 'artwork'
  }

  const subText = entries['submission type'] || ''
  const isRevision =
    /revision|modify|revise|update|change|amend|v\.?\s*[2-9]/i.test(
      subText || lower,
    )
  const artworkSubtype =
    subText || isRevision ? (isRevision ? 'Modify' : 'New') : undefined
  const proofSubtype =
    subText || isRevision ? (isRevision ? 'Revision' : 'New') : undefined

  const packEntry = entries['pack size'] || entries.pack
  const packRegex = text.match(/\b(\d+(?:\.\d+)?)\s?(ml|ltr|l|kg|gm|g|pcs)\b/i)
  const packSize = packEntry
    ? formatPackSize(packEntry)
    : packRegex
      ? formatPackSize(`${packRegex[1]}${packRegex[2]}`)
      : catalogProduct?.pack

  const brand =
    entries.brand || matchFromList(text, hints.brands) || catalogProduct?.brand
  const company =
    companyEntry ||
    matchFromList(text, hints.companies) ||
    catalogProduct?.company
  const supplier =
    entries.supplier || matchFromList(text, hints.suppliers) || undefined

  const productCategory =
    entries['product line'] ||
    entries['product category'] ||
    matchFromList(text, PRODUCT_CATEGORY_PRESETS) ||
    catalogProduct?.category

  const priority =
    normalizePriority(entries.priority) ||
    (/\burgent\b|\basap\b|\brush\b|\btoday\b|\bemergency\b/.test(lower)
      ? 'Urgent'
      : /\bhigh\s*priority\b|\bimportant\b|\bsoon\b/.test(lower)
        ? 'High'
        : undefined)

  const artworkChannel = normalizeChannel(
    entries.channel || entries.category || text,
  )

  const verMatch = lower.match(/\b(?:v|ver|version|rev)\.?\s?(\d{1,2})\b/)
  const stageVersion = verMatch ? `v.${Number(verMatch[1])}` : undefined

  const selectedDepts = REVIEWABLE_DEPTS.filter((d) =>
    new RegExp(`\\b${d.toLowerCase()}\\b`).test(lower),
  )

  let title = entries.description || entries.title || catalogProduct?.title
  if (!title) {
    const firstMeaningfulLine = text
      .split(/\r?\n/)
      .map((l) =>
        l.replace(/^(subject|re|fw|fwd|hi|hello|dear)\s*[:,-]?\s*/i, '').trim(),
      )
      .find(
        (l) => l.length >= 4 && !/^(thanks|regards|best|sincerely)/i.test(l),
      )
    if (firstMeaningfulLine) {
      title = firstMeaningfulLine.slice(0, 96)
    }
  }

  return sanitizeExtractedWorkflow({
    title,
    sku,
    brand,
    company,
    packSize,
    supplier,
    productCategory,
    deliverables: entries.deliverables || catalogProduct?.packaging,
    workflowType,
    submissionType: artworkSubtype || proofSubtype,
    artworkChannel,
    priority,
    stageVersion,
    selectedDepts: selectedDepts.length ? selectedDepts : undefined,
    remarks: entries.remarks || text,
  })
}

export async function extractWorkflowFromRequest(
  requestText: string,
  hints: CatalogHints,
  options?: {
    apiKey?: string
    fetchImpl?: typeof fetch
  },
): Promise<ExtractionResult> {
  const apiKey = (options?.apiKey ?? process.env.DEEPSEEK_API_KEY ?? '').trim()
  const model = deepseekModel()
  const heuristic = heuristicExtractWorkflow(requestText, hints)

  const tokens = new Set(requestText.toUpperCase().split(/[^A-Z0-9_-]+/))
  const matches = hints.products.filter((p) => tokens.has(p.sku.toUpperCase()))
  const lines = requestText
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        /\d(?:[.,]\d+)?\s*(?:ml|l|kg|g|ltr)\b/i.test(s) &&
        /[a-z]{3}/i.test(s.replace(/pack size|sku size/i, '')),
    )
  const products =
    matches.length > 1
      ? matches.map((p) => ({
          sku: p.sku,
          title: p.title,
          brand: p.brand,
          packSize: p.pack,
          company: p.company,
        }))
      : lines.length > 1
        ? lines.map((line) => ({
            ...heuristicExtractWorkflow(line, hints),
            title: line.replace(/^[-•\s]+/, ''),
          }))
        : undefined
  function fallback(diagnostic: string): ExtractionResult {
    // Never log the brief, the API key, or raw provider responses.
    if (apiKey) console.warn('[ARTFLOW extraction]', model, diagnostic)
    return {
      source: 'fallback',
      products,
      model,
      diagnostic,
      reason: apiKey ? 'upstream_error' : 'missing_api_key',
      extracted: heuristic,
    }
  }
  if (!apiKey) return fallback('API key missing on server')

  const fetchFn = options?.fetchImpl ?? fetch

  const systemPrompt = `You extract structured packaging & artwork workflow requests for Qatar Foods Industries (QFI / ARTFLOW).
Input may be a messy procurement email, quick rough scribble, WhatsApp paste, or spoken voice transcript.
Return ONLY a valid JSON object (no markdown fences) using these optional keys:
- "products": only for multiple distinct products, an array of objects with title, sku, brand, company, packSize, supplier and workflowType where stated. One row per pack size. Keep shared settings at the top level.
- "title": string (concise product/artwork title, e.g. "Zain Corn Oil 5L Front Label")
- "sku": string (uppercase SKU/product code if mentioned)
- "brand": string (brand name, e.g. "AL RAI", "ZAIN", "Zad", "QFM", "QBake", "Dandy", "Al-Maha")
- "company": string (e.g. "Zad Holding", "QFI", "QFM", "QBake", "Dandy", "Al-Maha")
- "packSize": string (e.g. "500 ml", "5 L", "1 Kg")
- "supplier": string (printing or packaging supplier if mentioned)
- "productCategory": string (choose best match from: ${PRODUCT_CATEGORY_PRESETS.join(', ')} or concise category)
- "deliverables": string (comma-separated items like "Front Label, Back Label" or pouch/carton)
- "workflowType": "artwork" | "digital_proof" | "cromalin" | "cylinder_proof"
- "submissionType": "New" | "Modify" | "Revision"
- "artworkChannel": "Packaging & Labels" | "P.O.S.M" | "Branding" | "Miscellaneous"
- "priority": "Normal" | "High" | "Urgent"
- "stageVersion": string (e.g. "v.1", "v.2")
- "selectedDepts": array of zero or more of ["Quality", "Arabic", "Production", "Marketing", "Design", "Procurement"] ONLY if specific review departments are mentioned
- "deadlineHours": number (hours from now if a deadline/turnaround like "within 24 hours" or "urgent today" is clear)
- "remarks": string (concise clean summary of instructions/changes/notes, omitting email greetings/signatures)

Omit keys that are unknown or not stated. Never invent a fake SKU or supplier.`

  const contextPayload = {
    knownCompanies: hints.companies.slice(0, 15),
    knownBrands: hints.brands.slice(0, 20),
    knownSuppliers: hints.suppliers.slice(0, 20),
    matchingCatalogSkus: hints.products
      .filter((p) => requestText.toLowerCase().includes(p.sku.toLowerCase()))
      .slice(0, 5),
    rawRequest: requestText.slice(0, 12000),
  }

  try {
    const response = await fetchFn(
      'https://api.deepseek.com/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          ...deepseekOptions(model),
          temperature: 0.1,
          max_tokens: 5000,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: JSON.stringify(contextPayload) },
          ],
        }),
        signal: AbortSignal.timeout(18_000),
      },
    )

    if (!response.ok) {
      const label: Record<number, string> = {
        400: 'request rejected',
        401: 'API key rejected',
        402: 'insufficient balance',
        403: 'access denied',
        404: 'model or endpoint unavailable',
        422: 'invalid request settings',
        429: 'rate limited',
      }
      return fallback(
        (label[response.status] || 'service error') +
          ' (HTTP ' +
          response.status +
          ')',
      )
    }
    const payload = await response.json()
    const choice = payload?.choices?.[0]
    if (choice?.finish_reason === 'length')
      return fallback('response truncated, try fewer products')
    const content = choice?.message?.content
    if (typeof content !== 'string' || !content.trim())
      return fallback('empty response')
    const parsed = JSON.parse(
      content
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    ) as unknown
    const sanitized = sanitizeExtractedWorkflow(parsed)

    // Merge sanitized DeepSeek output over deterministic hints only where DeepSeek left blanks
    const merged: ExtractedWorkflow = {
      ...heuristic,
      ...sanitized,
      // Product identity must be supported by the request.
      sku:
        heuristic.sku ||
        (sanitized.sku &&
        officialCode(sanitized.sku) &&
        requestText
          .toUpperCase()
          .split(/[^A-Z0-9_./-]+/)
          .includes(sanitized.sku)
          ? sanitized.sku
          : undefined),
    }

    const suggestions = (parsed as { products?: unknown } | null)?.products
    const rows = Array.isArray(suggestions)
      ? suggestions
          .map((raw) => {
            const row = sanitizeExtractedWorkflow(raw)
            if (row.sku && (!officialCode(row.sku) || !tokens.has(row.sku)))
              delete row.sku
            return row
          })
          .filter((r) => r.sku || r.title)
      : []
    if (
      !rows.length &&
      !Object.keys(sanitized).some(
        (k) => k !== 'sku' || merged.sku === sanitized.sku,
      )
    )
      return fallback('no usable fields')
    const useRows = rows.length > 1 && rows.length >= (products?.length || 0)
    if (products && !useRows) return fallback('incomplete batch response')
    return {
      products: useRows ? rows : undefined,
      source: 'deepseek',
      model,
      extracted: merged,
    }
  } catch (error) {
    if (error instanceof SyntaxError) return fallback('invalid JSON response')
    return fallback(
      error instanceof Error &&
        ['TimeoutError', 'AbortError'].includes(error.name)
        ? 'request timed out'
        : 'connection failed',
    )
  }
}
