import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Layers,
  Link2,
  Lock,
  Package,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Store,
  Upload,
  X,
} from 'lucide-react'
import {
  batchCommand,
  entry as makeBatchEntry,
  fileKey,
  inspectBatch,
  suggest as suggestBatchFiles,
  type Batch,
  type Entry as BatchEntry,
  type Settings as BatchSettings,
} from './batch'
import type { ExtractedWorkflow } from '../server/extractWorkflow'
import {
  day,
  hour,
  INTERNAL_DESIGN_OWNER,
  isInternalDesignName,
  mediaTypes,
  type ApproverInfo,
  type Command,
  type Owner,
  type PriorityLevel,
  type Project,
  type User,
  type WorkflowType,
} from './domain'
import { attachment } from './Forms'
import {
  formatVersionCode,
  getAllPreviousVersionPreviews,
  getDigitalProofRevisionOptions,
  getPreviousVersionPreviews,
  isApprovedStatus,
  key,
  officialCode,
  resolveMasterArtworkSource,
  resolveProofRevisionSource,
  types,
  type Directory,
  type ProductRow,
  type Start,
  type WorkflowSourceMatch,
} from './libraryData'
import { Artwork } from './ProofViewer'
import { date, dateInput } from './metrics'
import {
  candidates,
  hasExistingStageHistory,
  inReviewMatch,
  productLabel,
  sameProduct,
  shortId,
} from './productMatch'
import {
  CHANNEL_OPTIONS,
  DEFAULT_APPROVERS,
  PACK_SIZE_PRESETS,
  PRODUCT_CATEGORY_PRESETS,
  REVIEWABLE_DEPTS,
  WORKFLOW_OPTIONS,
  categoryForChannel,
  collectKnownBrands,
  collectKnownCompanies,
  prioritySlaHours,
} from './smartDefaults'
import { DraftTools } from './WorkflowTools'
import './newWorkflow.css'

const DRAFT_KEY = 'artflow_new_workflow_draft_v2'
const STEP_LABELS = [
  'Channel & Type',
  'Products',
  'Supplier & Timing',
  'Files & Brief',
  'Review & Launch',
] as const

export type DraftState = {
  batch?: Batch
  productId?: string
  previousId?: string
  productMode?: 'existing' | 'pending' | 'new'
  variant?: string
  packaging?: string
  subcategory?: string
  draftId?: string
  missingFiles?: string[]
  historical?: boolean
  designFirst?: boolean
  reviewAt?: string
  request: string
  title: string
  workflowType: WorkflowType
  artworkSubtype: 'New' | 'Modify'
  proofSubtype: 'New' | 'Revision'
  brand: string
  company: string
  artworkChannel: string
  sku: string
  packSize: string
  stageVersion: string
  supplier: string
  intendedSupplier: string
  productCategory: string
  deliverables: string
  priority: PriorityLevel
  receivedAt: string
  deadlineAt: string
  selectedDepts: Owner[]
  approvers: Record<Owner, ApproverInfo>
  attachmentLink: string
  remarks: string
  touched: string[]
}

export type WorkflowExtractionResult = {
  products?: ExtractedWorkflow[]
  source: 'deepseek' | 'fallback'
  model?: string
  diagnostic?: string
  reason?: 'missing_api_key' | 'upstream_error'
  extracted: {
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
}

type Props = {
  directory: Directory
  start?: Start
  user: User
  projects: Project[]
  now: number
  back: () => void
  openProject?: (p: Project) => void
  onSwitchAccount?: () => void
  extract?: (request: string) => Promise<WorkflowExtractionResult>
  save: (c: Command) => Promise<void>
}

type CreateItemMode = 'none' | 'new' | 'pending'

type NewItemDraft = {
  sku: string
  title: string
  brand: string
  company: string
  pack: string
  variant: string
  packaging: string
  category: string
}

const EMPTY_NEW_ITEM: NewItemDraft = {
  sku: '',
  title: '',
  brand: '',
  company: '',
  pack: '',
  variant: '',
  packaging: '',
  category: '',
}

const CHANNEL_ICON = {
  'Packaging & Labels': Package,
  'P.O.S.M': Store,
  Branding: Sparkles,
  Miscellaneous: Layers,
} as const

const PRIORITY_OPTIONS: {
  id: PriorityLevel
  label: string
  hours: string
  desc: string
}[] = [
  { id: 'Normal', label: 'Normal', hours: '48h SLA', desc: 'Standard review cycle' },
  { id: 'High', label: 'High', hours: '24h SLA', desc: 'Priority turnaround' },
  { id: 'Urgent', label: 'Urgent', hours: '12h SLA', desc: 'Expedited press hold' },
]

function makeDefaultDraft(now: number): DraftState {
  return {
    request: '',
    title: '',
    workflowType: 'artwork',
    artworkSubtype: 'New',
    proofSubtype: 'New',
    brand: '',
    company: '',
    artworkChannel: 'Packaging & Labels',
    sku: '',
    packSize: '',
    stageVersion: 'v.1',
    supplier: '',
    intendedSupplier: '',
    productCategory: '',
    deliverables: '',
    priority: 'Normal',
    receivedAt: dateInput(now - 60_000),
    deadlineAt: dateInput(now + 48 * hour),
    selectedDepts: ['Quality', 'Arabic', 'Production', 'Marketing'],
    approvers: { ...DEFAULT_APPROVERS },
    attachmentLink: '',
    remarks: '',
    touched: [],
  }
}

function loadDraft(now: number, draftKey: string): DraftState {
  const base = makeDefaultDraft(now)
  try {
    const raw = localStorage.getItem(draftKey)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<DraftState>
    const deadlineMs = parsed.deadlineAt
      ? Date.parse(parsed.deadlineAt + '+03:00')
      : NaN
    return {
      ...base,
      ...parsed,
      receivedAt: parsed.receivedAt || base.receivedAt,
      deadlineAt:
        Number.isFinite(deadlineMs) &&
        (parsed.historical || deadlineMs > now + 5 * 60_000)
          ? parsed.deadlineAt!
          : base.deadlineAt,
      selectedDepts:
        Array.isArray(parsed.selectedDepts) && parsed.selectedDepts.length
          ? parsed.selectedDepts
          : base.selectedDepts,
      approvers: { ...DEFAULT_APPROVERS, ...(parsed.approvers || {}) },
      touched: Array.isArray(parsed.touched) ? parsed.touched : [],
    }
  } catch {
    return base
  }
}

function sharedFromForm(form: DraftState): BatchSettings {
  return {
    workflowType: form.workflowType,
    supplier: form.supplier,
    intendedSupplier: form.intendedSupplier,
    priority: form.priority,
    historical: form.historical,
    receivedAt: form.receivedAt,
    deadlineAt: form.deadlineAt,
    reviewAt: form.reviewAt,
    remarks: form.remarks,
    selectedDepts: form.selectedDepts,
    approvers: form.approvers,
    artworkSubtype: form.artworkSubtype,
    proofSubtype: form.proofSubtype,
  }
}

function formToEntry(form: DraftState, files: File[]): BatchEntry {
  const isExisting =
    form.productMode === 'existing' &&
    Boolean(form.productId || form.sku.trim())
  const mode: 'existing' | 'new' | 'pending' = isExisting
    ? 'existing'
    : form.productMode === 'pending'
      ? 'pending'
      : form.productMode === 'new'
        ? 'new'
        : form.sku.trim()
          ? 'new'
          : 'pending'
  return {
    id: crypto.randomUUID(),
    productId: isExisting ? form.productId : undefined,
    previousId: form.previousId,
    mode,
    sku: mode === 'pending' ? '' : form.sku,
    title: form.title,
    brand: form.brand,
    company: form.company,
    pack: form.packSize,
    variant: form.variant || '',
    packaging: form.packaging || '',
    subcategory: form.subcategory || '',
    category: form.productCategory,
    files: files.map(fileKey),
    link: form.attachmentLink,
    design: !!form.designFirst,
    override: {},
    version: form.touched.includes('stageVersion') ? form.stageVersion : undefined,
  }
}

function entryToFormFields(r: BatchEntry): Partial<DraftState> {
  return {
    productId: r.productId,
    previousId: r.previousId,
    productMode: r.mode,
    sku: r.sku,
    title: r.title,
    brand: r.brand,
    company: r.company,
    packSize: r.pack,
    variant: r.variant,
    packaging: r.packaging,
    subcategory: r.subcategory,
    productCategory: r.category,
    deliverables: r.packaging || r.pack,
    attachmentLink: r.link,
    designFirst: r.design,
  }
}

function productFields(p: ProductRow): Partial<DraftState> {
  return {
    productId: p.productId,
    productMode: 'existing',
    variant: p.variant || '',
    packaging: p.packaging,
    subcategory: p.subcategory,
    sku: p.sku,
    title: p.title,
    company: p.company,
    brand: p.brand,
    packSize: p.pack,
    productCategory: p.category,
    deliverables: p.packaging,
  }
}

function recommendedVersionFor(
  p: ProductRow | undefined,
  supplier: string,
  workflowType: WorkflowType,
): string {
  if (!p) return 'v.1'
  const stageIdx = types.indexOf(workflowType)
  const history = (p.journeys || [])
    .filter(
      (j) => workflowType === 'artwork' || key(j.supplier) === key(supplier),
    )
    .flatMap((j) => j.history)
  const maxSameStage = Math.max(
    0,
    workflowType === 'artwork' && p.master ? p.master.latestVersion : 0,
    ...history.filter((h) => h.stage === stageIdx).map((h) => h.number),
  )
  // Digital Proof numbering is strictly independent per SKU + supplier:
  // a brand-new supplier always starts at V.01 regardless of Master Artwork version.
  if (workflowType === 'digital_proof') {
    return 'v.' + Math.max(1, maxSameStage + 1)
  }
  const maxPrevApproved = Math.max(
    0,
    ...(p.journeys || [])
      .filter((j) => stageIdx === 1 || key(j.supplier) === key(supplier))
      .flatMap((j) => j.history)
      .filter((h) => h.approved && h.stage === stageIdx - 1)
      .map((h) => h.number),
  )
  return 'v.' + Math.max(1, maxSameStage + 1, maxPrevApproved)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function AttachmentThumb({ file }: { file: File }) {
  const isImage = file.type.startsWith('image/')
  const [thumbUrl, setThumbUrl] = useState('')

  useEffect(() => {
    if (!isImage) {
      setThumbUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setThumbUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file, isImage])

  if (isImage && thumbUrl) {
    return (
      <img
        className="nw-media-thumb"
        src={thumbUrl}
        alt={file.name}
        referrerPolicy="no-referrer"
      />
    )
  }

  return (
    <span className="nw-media-icon" aria-hidden="true">
      {file.type === 'application/pdf' ? (
        <FileText size={16} />
      ) : (
        <Paperclip size={16} />
      )}
    </span>
  )
}

function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  if (!URL.canParse(trimmed)) return false
  return new URL(trimmed).protocol === 'https:'
}

function makeBatchId(): string {
  return (
    'BAT-' +
    crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()
  )
}

export function NewWorkflowPage({
  directory,
  start,
  user,
  projects,
  now,
  back,
  openProject,
  onSwitchAccount,
  save,
}: Props) {
  const marketing = user.role === 'Marketing'
  const draftKey = start
    ? DRAFT_KEY +
      JSON.stringify([start.product.id, start.supplier, start.component])
    : DRAFT_KEY

  const [form, setForm] = useState<DraftState>(() => {
    const draft = loadDraft(now, draftKey)
    if (!start || draft.title || draft.sku || draft.batch) return draft
    const fields = {
      ...productFields(start.product),
      supplier: '',
      intendedSupplier: '',
      deliverables: start.component || start.product.packaging,
    }
    return {
      ...makeDefaultDraft(now),
      ...fields,
      touched: Object.keys(fields).filter(
        (k) => fields[k as keyof typeof fields],
      ),
    }
  })

  const [step, setStep] = useState(0)
  const [media, setMedia] = useState<File[]>([])
  const [draftId, setDraftId] = useState(form.draftId)
  const [batchConfirmed, setBatchConfirmed] = useState(false)

  // Slide 2 smart lookup & filter state
  const [lookup, setLookup] = useState('')
  const [browseOpen, setBrowseOpen] = useState(false)
  const [filterBrand, setFilterBrand] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [createMode, setCreateMode] = useState<CreateItemMode>('none')
  const [newItem, setNewItem] = useState<NewItemDraft>(EMPTY_NEW_ITEM)
  const [skuNotice, setSkuNotice] = useState('')

  // Slide 3 custom supplier state
  const [customSupplierMode, setCustomSupplierMode] = useState(false)
  const [customSupplierNote, setCustomSupplierNote] = useState('')

  // Slide 4 drag & file errors
  const [dragActive, setDragActive] = useState(false)
  const [fileError, setFileError] = useState('')

  // Submission state
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revisionVersionKey, setRevisionVersionKey] = useState('')
  const [previewVersionKey, setPreviewVersionKey] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)
  const skuInputRef = useRef<HTMLInputElement>(null)
  const pageRef = useRef<HTMLFormElement>(null)

  const category = categoryForChannel(form.artworkChannel)
  const isLabels = category === 'Labels'
  const isBatch = isLabels && !!form.batch && form.batch.rows.length >= 2
  const isArtwork = form.workflowType === 'artwork'
  const isNewArtwork = isArtwork && form.artworkSubtype === 'New'
  const isModifyArtwork = isArtwork && form.artworkSubtype === 'Modify'
  const isDigitalProof = form.workflowType === 'digital_proof'
  const isNewDigitalProof = isDigitalProof && form.proofSubtype === 'New'
  const isRevisionProof = isDigitalProof && form.proofSubtype === 'Revision'
  const requiresSupplier = !isArtwork
  const effectiveSupplier = isArtwork ? '' : form.supplier.trim()
  const stepLabels = [
    STEP_LABELS[0],
    STEP_LABELS[1],
    isArtwork ? 'Owner & Timing' : STEP_LABELS[2],
    isNewArtwork
      ? 'Brief'
      : isModifyArtwork
        ? 'Preview & Brief'
        : STEP_LABELS[3],
    STEP_LABELS[4],
  ] as const

  const hasSingleSelection =
    isLabels &&
    !isBatch &&
    Boolean(
      form.productId ||
        (form.productMode === 'existing' && form.sku.trim()) ||
        (form.productMode === 'new' && form.sku.trim()) ||
        (form.productMode === 'pending' && form.title.trim()),
    )

  const pending = isLabels && form.productMode === 'pending'

  const matched = useMemo(() => {
    if (!isLabels || isBatch) return undefined
    if (form.productId) {
      return directory.products.find((p) => p.productId === form.productId)
    }
    if (!form.sku.trim()) return undefined
    const found = directory.products.filter((p) => key(p.sku) === key(form.sku))
    return found.length === 1 ? found[0] : undefined
  }, [directory.products, form.productId, form.sku, isBatch, isLabels])

  const selectedEntries = useMemo<BatchEntry[]>(() => {
    if (isBatch && form.batch) return form.batch.rows
    if (hasSingleSelection) {
      return [
        {
          id: 'single',
          productId: matched?.productId || form.productId,
          mode: pending ? 'pending' : matched ? 'existing' : 'new',
          sku: matched?.sku || (pending ? '' : form.sku),
          title: matched?.title || form.title,
          brand: matched?.brand || form.brand,
          company: matched?.company || form.company,
          pack: matched?.pack || form.packSize,
          variant: matched?.variant || form.variant || '',
          packaging: matched?.packaging || form.packaging || '',
          subcategory: matched?.subcategory || form.subcategory || '',
          category: matched?.category || form.productCategory,
          files: media.map(fileKey),
          link: form.attachmentLink,
          design: !!form.designFirst,
          override: {},
        },
      ]
    }
    return []
  }, [
    form.attachmentLink,
    form.brand,
    form.batch,
    form.company,
    form.designFirst,
    form.packSize,
    form.productCategory,
    form.productId,
    form.sku,
    form.subcategory,
    form.title,
    form.variant,
    form.packaging,
    hasSingleSelection,
    isBatch,
    matched,
    media,
    pending,
  ])

  const knownBrands = useMemo(
    () =>
      [
        ...new Set([
          ...collectKnownBrands(projects),
          ...directory.products.map((p) => p.brand).filter(Boolean),
        ]),
      ].sort((a, b) => a.localeCompare(b)),
    [directory.products, projects],
  )

  const eligibleProducts = useMemo(() => {
    if (isModifyArtwork) {
      return directory.products.filter((p) => Boolean(resolveMasterArtworkSource(p)))
    }
    if (isRevisionProof) {
      return directory.products.filter((p) => Boolean(resolveProofRevisionSource(p)))
    }
    return directory.products
  }, [directory.products, isModifyArtwork, isRevisionProof])

  const catalogBrands = useMemo(
    () =>
      [...new Set(eligibleProducts.map((p) => p.brand).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [eligibleProducts],
  )

  const catalogCategories = useMemo(() => {
    const scope = filterBrand
      ? eligibleProducts.filter((p) => p.brand === filterBrand)
      : eligibleProducts
    return [...new Set(scope.map((p) => p.category).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b),
    )
  }, [eligibleProducts, filterBrand])

  const browsedProducts = useMemo(() => {
    if (!browseOpen) return []
    return eligibleProducts
      .filter(
        (p) =>
          (!filterBrand || p.brand === filterBrand) &&
          (!filterCategory || p.category === filterCategory),
      )
      .slice(0, 40)
  }, [browseOpen, eligibleProducts, filterBrand, filterCategory])

  const knownCompanies = useMemo(
    () =>
      [
        ...new Set([
          ...collectKnownCompanies(projects),
          ...directory.products.map((p) => p.company).filter(Boolean),
        ]),
      ].sort((a, b) => a.localeCompare(b)),
    [directory.products, projects],
  )

  const sortedSuppliers = useMemo(
    () =>
      directory.suppliers
        .filter((s) => !isInternalDesignName(s.name))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [directory.suppliers],
  )

  // Live smart lookup suggestions (Unicode + compact SKU aware)
  const lookupResults = useMemo(() => {
    const q = lookup.trim()
    if (!q) {
      return {
        exact: undefined as ProductRow | undefined,
        matches: [] as ProductRow[],
        skippedIneligible: 0,
      }
    }
    const normQ = key(q)
    const compactQ = normQ.replace(/[^\p{L}\p{N}]/gu, '')
    const findExact = (pool: ProductRow[]) =>
      pool.find((p) => {
        if (!p.sku) return false
        const pNorm = key(p.sku)
        const pCompact = pNorm.replace(/[^\p{L}\p{N}]/gu, '')
        return pNorm === normQ || (compactQ.length >= 3 && pCompact === compactQ)
      })
    const tokens = normQ.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    const filterMatches = (pool: ProductRow[], exactItem?: ProductRow) =>
      pool.filter((p) => {
        if (exactItem && p.id === exactItem.id) return false
        const hay = key(
          [p.sku, p.title, p.brand, p.pack, p.company, productLabel(p)].join(' '),
        )
        const compactHay = hay.replace(/[^\p{L}\p{N}]/gu, '')
        return (
          (tokens.length > 0 && tokens.every((t) => hay.includes(t))) ||
          (compactQ.length >= 3 && compactHay.includes(compactQ))
        )
      })

    if (isRevisionProof || isModifyArtwork) {
      const exactEligible = findExact(eligibleProducts)
      const eligiblePartial = filterMatches(eligibleProducts, exactEligible).slice(
        0,
        exactEligible ? 5 : 6,
      )
      const eligibleMatches = exactEligible
        ? [exactEligible, ...eligiblePartial]
        : eligiblePartial
      const allExact = findExact(directory.products)
      const allMatches = filterMatches(directory.products, allExact)
      const totalCatalogMatches = (allExact ? 1 : 0) + allMatches.length
      return {
        exact: exactEligible,
        matches: eligibleMatches,
        skippedIneligible: Math.max(0, totalCatalogMatches - eligibleMatches.length),
      }
    }

    const exact = findExact(directory.products)
    const partial = filterMatches(directory.products, exact).slice(0, exact ? 5 : 6)
    return {
      exact,
      matches: exact ? [exact, ...partial] : partial,
      skippedIneligible: 0,
    }
  }, [directory.products, eligibleProducts, isModifyArtwork, isRevisionProof, lookup])

  // Inline fuzzy suggestions for new/pending item form (prevents silent duplicates)
  const newItemCandidates = useMemo(() => {
    if (createMode === 'none') return []
    const desc = {
      title: newItem.title,
      brand: newItem.brand,
      company: newItem.company,
      pack: newItem.pack,
      variant: newItem.variant,
      packaging: newItem.packaging,
    }
    const exactDup = directory.products.find((p) => sameProduct(desc, p))
    if (exactDup) return [exactDup]
    if (!newItem.title.trim()) return []
    return candidates(desc, directory.products)
  }, [createMode, directory.products, newItem])

  // Keep batch.shared synced when shared fields change
  const syncedBatch = useMemo(() => {
    if (!isBatch || !form.batch) return undefined
    const batchId = /^BAT-[A-F0-9]{16}$/.test(form.batch.id)
      ? form.batch.id
      : /^BAT-[A-F0-9]{12,15}$/.test(form.batch.id)
        ? form.batch.id.padEnd(20, '0')
        : makeBatchId()
    return { ...form.batch, id: batchId, shared: sharedFromForm(form) }
  }, [form, isBatch])

  const batchReport = useMemo(() => {
    if (!syncedBatch) return undefined
    return inspectBatch(syncedBatch, directory, projects, media)
  }, [directory, media, projects, syncedBatch])

  const revisionSupplierOptions = useMemo(
    () =>
      isRevisionProof && !isBatch && matched
        ? getDigitalProofRevisionOptions(matched)
        : [],
    [isBatch, isRevisionProof, matched],
  )

  const batchRevisionSuppliers = useMemo(() => {
    if (!isRevisionProof || !isBatch) return []
    const sets = selectedEntries.map((ent) => {
      const prod = directory.products.find((p) =>
        ent.productId
          ? p.productId === ent.productId
          : !!ent.sku && key(p.sku) === key(ent.sku),
      )
      return getDigitalProofRevisionOptions(prod).map((o) => o.supplier)
    })
    if (!sets.length) return []
    const inter = sets[0].filter((sup) =>
      sets.slice(1).every((list) => list.some((s) => key(s) === key(sup))),
    )
    const pool = inter.length ? inter : [...new Set(sets.flat())]
    return pool.sort((a, b) => a.localeCompare(b))
  }, [directory.products, isBatch, isRevisionProof, selectedEntries])

  const activeRevisionSupplierOpt = useMemo(() => {
    if (!revisionSupplierOptions.length) return undefined
    return (
      revisionSupplierOptions.find(
        (opt) => key(opt.supplier) === key(form.supplier),
      ) || revisionSupplierOptions[0]
    )
  }, [form.supplier, revisionSupplierOptions])

  const activeRevisionVersions = useMemo(() => {
    if (!isRevisionProof || isBatch || !matched || !activeRevisionSupplierOpt) {
      return []
    }
    return getPreviousVersionPreviews(
      matched,
      'revision_proof',
      activeRevisionSupplierOpt.supplier,
    ).filter((v) => v.kind === 'digital_proof')
  }, [activeRevisionSupplierOpt, isBatch, isRevisionProof, matched])

  const chosenRevisionVersion = useMemo(() => {
    if (!activeRevisionVersions.length) return undefined
    if (revisionVersionKey) {
      const found = activeRevisionVersions.find(
        (v) => `${v.project.id}:${v.versionNumber}` === revisionVersionKey,
      )
      if (found) return found
    }
    return activeRevisionVersions[0]
  }, [activeRevisionVersions, revisionVersionKey])

  useEffect(() => {
    if (!isRevisionProof || isBatch || !revisionSupplierOptions.length) return
    const matchedOpt = revisionSupplierOptions.find(
      (o) => key(o.supplier) === key(form.supplier),
    )
    if (!matchedOpt) {
      const first = revisionSupplierOptions[0]
      const preferred =
        first.versions.find((v) => isApprovedStatus(v.status)) ||
        first.versions[0]
      setCustomSupplierMode(false)
      setForm((prev) => ({
        ...prev,
        supplier: first.supplier,
        previousId: preferred?.project.id,
      }))
      setRevisionVersionKey(
        preferred ? `${preferred.project.id}:${preferred.versionNumber}` : '',
      )
    }
  }, [form.supplier, isBatch, isRevisionProof, revisionSupplierOptions])

  // Full reverse-chronological history across ALL workflow types (Approved, Declined, In Review)
  const allPreviousVersions = useMemo(() => {
    if (isBatch || !matched) return []
    return getAllPreviousVersionPreviews(
      matched,
      form.workflowType,
      isArtwork ? undefined : effectiveSupplier || undefined,
    )
  }, [effectiveSupplier, form.workflowType, isArtwork, isBatch, matched])

  const existingMasterHistory = useMemo(() => {
    if (!matched) return []
    return getAllPreviousVersionPreviews(matched, 'artwork')
  }, [matched])

  const existingSupplierProofHistory = useMemo(() => {
    if (!matched || isArtwork || !effectiveSupplier) return []
    return getAllPreviousVersionPreviews(
      matched,
      'digital_proof',
      effectiveSupplier,
    ).filter((v) => v.kind === 'digital_proof')
  }, [effectiveSupplier, isArtwork, matched])

  const selectedPreviewSource = useMemo(() => {
    if (!allPreviousVersions.length) return undefined
    if (previewVersionKey) {
      const hit = allPreviousVersions.find(
        (v) => `${v.project.id}:${v.versionNumber}` === previewVersionKey,
      )
      if (hit) return hit
    }
    if (isRevisionProof && chosenRevisionVersion) {
      const revHit = allPreviousVersions.find(
        (v) =>
          v.project.id === chosenRevisionVersion.project.id &&
          v.versionNumber === chosenRevisionVersion.versionNumber,
      )
      if (revHit) return revHit
    }
    if (isNewDigitalProof) {
      return (
        allPreviousVersions.find(
          (v) => v.kind === 'artwork' && isApprovedStatus(v.status),
        ) ||
        allPreviousVersions.find((v) => v.kind === 'artwork') ||
        allPreviousVersions[0]
      )
    }
    if (isModifyArtwork) {
      return (
        allPreviousVersions.find((v) => isApprovedStatus(v.status)) ||
        allPreviousVersions[0]
      )
    }
    return allPreviousVersions[0]
  }, [
    allPreviousVersions,
    chosenRevisionVersion,
    isModifyArtwork,
    isNewDigitalProof,
    isRevisionProof,
    previewVersionKey,
  ])

  const step4PreviousVersions = useMemo(() => {
    if (allPreviousVersions.length) return allPreviousVersions
    if (isBatch || !matched) return []
    if (isModifyArtwork) {
      return getPreviousVersionPreviews(matched, 'modify_artwork')
    }
    if (isRevisionProof) {
      return getPreviousVersionPreviews(
        matched,
        'revision_proof',
        activeRevisionSupplierOpt?.supplier,
      )
    }
    if (isNewDigitalProof) {
      return getPreviousVersionPreviews(
        matched,
        'new_proof',
        effectiveSupplier || undefined,
      )
    }
    return []
  }, [
    activeRevisionSupplierOpt?.supplier,
    allPreviousVersions,
    effectiveSupplier,
    isBatch,
    isModifyArtwork,
    isNewDigitalProof,
    isRevisionProof,
    matched,
  ])

  const selectedSources = useMemo(() => {
    return selectedEntries.map((entry) => {
      const prod = directory.products.find((p) =>
        entry.productId
          ? p.productId === entry.productId
          : !!entry.sku && key(p.sku) === key(entry.sku),
      )
      const source: WorkflowSourceMatch | undefined = !isBatch && selectedPreviewSource
        ? selectedPreviewSource
        : isModifyArtwork
          ? resolveMasterArtworkSource(prod)
          : isRevisionProof
            ? !isBatch && chosenRevisionVersion
              ? chosenRevisionVersion
              : resolveProofRevisionSource(
                  prod,
                  entry.override.supplier || form.supplier || undefined,
                  entry.previousId,
                )
            : undefined
      return { entry, prod, source }
    })
  }, [
    chosenRevisionVersion,
    directory.products,
    form.supplier,
    isBatch,
    isModifyArtwork,
    isRevisionProof,
    selectedEntries,
    selectedPreviewSource,
  ])

  const awaitingSupplier =
    isLabels &&
    !isArtwork &&
    !isRevisionProof &&
    !media.length &&
    !form.attachmentLink.trim()
  const awaitingDesign = isArtwork

  const conflict = useMemo(() => {
    if (!isLabels || isBatch || !matched) return undefined
    return inReviewMatch(projects, matched, effectiveSupplier, form.workflowType)
  }, [effectiveSupplier, form.workflowType, isBatch, isLabels, matched, projects])

  const needsModifyArtworkSwitch = useMemo(() => {
    if (!isLabels || isBatch || !matched || !isNewArtwork) return false
    return (
      existingMasterHistory.length > 0 ||
      hasExistingStageHistory(projects, matched, '', 'artwork')
    )
  }, [existingMasterHistory.length, isBatch, isLabels, isNewArtwork, matched, projects])

  const needsRevisionProofSwitch = useMemo(() => {
    if (
      !isLabels ||
      isBatch ||
      !matched ||
      !isNewDigitalProof ||
      !effectiveSupplier
    ) {
      return false
    }
    return (
      existingSupplierProofHistory.length > 0 ||
      hasExistingStageHistory(
        projects,
        matched,
        effectiveSupplier,
        'digital_proof',
      )
    )
  }, [
    effectiveSupplier,
    existingSupplierProofHistory.length,
    isBatch,
    isLabels,
    isNewDigitalProof,
    matched,
    projects,
  ])

  const recommendedVersion = useMemo(
    () => recommendedVersionFor(matched, effectiveSupplier, form.workflowType),
    [effectiveSupplier, form.workflowType, matched],
  )

  const effectiveVersion =
    !form.touched.includes('stageVersion') && form.stageVersion === 'v.1'
      ? recommendedVersion
      : form.stageVersion.trim() || 'v.1'

  const masterRangeSummary = useMemo(() => {
    if (!existingMasterHistory.length) return ''
    const nums = existingMasterHistory.map((v) => v.versionNumber)
    const min = Math.min(...nums)
    const max = Math.max(...nums)
    const latest = existingMasterHistory[0]
    const range = min === max ? `v.${max}` : `v.${min}–v.${max}`
    return `${range} · Latest: v.${latest.versionNumber} ${latest.status}`
  }, [existingMasterHistory])

  const proofRangeSummary = useMemo(() => {
    if (!existingSupplierProofHistory.length) return ''
    const nums = existingSupplierProofHistory.map((v) => v.versionNumber)
    const min = Math.min(...nums)
    const max = Math.max(...nums)
    const latest = existingSupplierProofHistory[0]
    const range = min === max ? `v.${max}` : `v.${min}–v.${max}`
    return `${range} · Latest: v.${latest.versionNumber} ${latest.status}`
  }, [existingSupplierProofHistory])

  const reviewers = useMemo(
    () => [
      ...new Set<Owner>([
        ...(awaitingDesign ? (['Design'] as const) : []),
        ...form.selectedDepts,
      ]),
    ],
    [awaitingDesign, form.selectedDepts],
  )

  const activeType =
    WORKFLOW_OPTIONS.find((w) => w.id === form.workflowType) ||
    WORKFLOW_OPTIONS[0]

  const parsedDueMs = Date.parse(form.deadlineAt + '+03:00')
  const dueDisplay = Number.isFinite(parsedDueMs)
    ? date(parsedDueMs, true)
    : `${prioritySlaHours(form.priority)}h`

  const totalMediaBytes = media.reduce((sum, item) => sum + item.size, 0)

  const hasContent = Boolean(
    isBatch ||
      hasSingleSelection ||
      form.title.trim() ||
      form.brand.trim() ||
      form.sku.trim() ||
      form.remarks.trim() ||
      form.attachmentLink.trim() ||
      media.length,
  )

  // Autosave draft quietly
  useEffect(() => {
    if (!marketing) return
    try {
      if (hasContent) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            ...form,
            batch: syncedBatch || form.batch,
            draftId,
            missingFiles: media.length
              ? media.map((f) => f.name)
              : form.missingFiles,
          }),
        )
      } else {
        localStorage.removeItem(draftKey)
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [draftId, draftKey, form, hasContent, marketing, media, syncedBatch])

  // Check if supplier matches known directory entry
  const selectedSupplierObj = useMemo(
    () =>
      sortedSuppliers.find(
        (s) => key(s.name) === key(form.supplier || ''),
      ),
    [sortedSuppliers, form.supplier],
  )

  useEffect(() => {
    if (
      !isArtwork &&
      form.supplier &&
      !isInternalDesignName(form.supplier) &&
      !selectedSupplierObj &&
      sortedSuppliers.length > 0
    ) {
      setCustomSupplierMode(true)
    }
  }, [form.supplier, isArtwork, selectedSupplierObj, sortedSuppliers.length])

  function applyWorkflowMode(
    nextType: WorkflowType,
    nextArtSub: 'New' | 'Modify' = form.artworkSubtype,
    nextProofSub: 'New' | 'Revision' = form.proofSubtype,
  ) {
    setError('')
    setSkuNotice('')
    setFileError('')
    const becomingArtwork = nextType === 'artwork'
    if (becomingArtwork) {
      setMedia([])
      setCustomSupplierMode(false)
      setCustomSupplierNote('')
    }
    if (
      (becomingArtwork && nextArtSub === 'Modify') ||
      (nextType === 'digital_proof' && nextProofSub === 'Revision')
    ) {
      setCreateMode('none')
    }
    setForm((prev) => {
      const next: DraftState = {
        ...prev,
        workflowType: nextType,
        artworkSubtype: nextArtSub,
        proofSubtype: nextProofSub,
        supplier: becomingArtwork ? '' : prev.supplier,
        intendedSupplier: becomingArtwork ? '' : prev.intendedSupplier,
        attachmentLink: becomingArtwork ? '' : prev.attachmentLink,
        designFirst: becomingArtwork ? true : false,
        touched: [...new Set([...prev.touched, 'workflowType'])],
      }
      if (prev.batch) {
        next.batch = {
          ...prev.batch,
          rows: becomingArtwork
            ? prev.batch.rows.map((r) => ({ ...r, files: [], link: '', design: true }))
            : prev.batch.rows,
          shared: sharedFromForm(next),
        }
      }
      return next
    })
  }

  function handleSwitchToModifyOrRevision(target: 'modify_artwork' | 'revision_proof') {
    setError('')
    setSkuNotice('')
    if (target === 'modify_artwork') {
      const preferred =
        existingMasterHistory.find((v) => isApprovedStatus(v.status)) ||
        existingMasterHistory[0]
      applyWorkflowMode('artwork', 'Modify', form.proofSubtype)
      setPreviewVersionKey(
        preferred ? `${preferred.project.id}:${preferred.versionNumber}` : '',
      )
      setForm((prev) => ({
        ...prev,
        workflowType: 'artwork',
        artworkSubtype: 'Modify',
        previousId: preferred?.project.id || prev.previousId,
        stageVersion: 'v.1',
        touched: prev.touched.filter((t) => t !== 'stageVersion'),
      }))
      return
    }
    const preferred =
      existingSupplierProofHistory.find((v) => isApprovedStatus(v.status)) ||
      existingSupplierProofHistory[0]
    applyWorkflowMode('digital_proof', form.artworkSubtype, 'Revision')
    setRevisionVersionKey(
      preferred ? `${preferred.project.id}:${preferred.versionNumber}` : '',
    )
    setPreviewVersionKey(
      preferred ? `${preferred.project.id}:${preferred.versionNumber}` : '',
    )
    setForm((prev) => ({
      ...prev,
      workflowType: 'digital_proof',
      proofSubtype: 'Revision',
      previousId: preferred?.project.id || prev.previousId,
      stageVersion: 'v.1',
      touched: prev.touched.filter((t) => t !== 'stageVersion'),
    }))
  }

  function handleSelectBaseVersion(val: string) {
    setPreviewVersionKey(val)
    const hit = step4PreviousVersions.find(
      (v) => `${v.project.id}:${v.versionNumber}` === val,
    )
    if (!hit) return
    if (isRevisionProof && hit.kind === 'digital_proof') {
      setRevisionVersionKey(val)
    }
    setForm((prev) => ({
      ...prev,
      previousId: hit.project.id,
    }))
  }

  function updateField<K extends keyof DraftState>(
    field: K,
    value: DraftState[K],
    markTouched = true,
  ) {
    setError('')
    setForm((prev) => {
      const nextTouched =
        markTouched && !prev.touched.includes(field)
          ? [...prev.touched, field]
          : prev.touched
      const next: DraftState = { ...prev, [field]: value, touched: nextTouched }
      if (prev.batch) {
        next.batch = { ...prev.batch, shared: sharedFromForm(next) }
      }
      return next
    })
  }

  function move(nextStep: number) {
    setError('')
    setStep(nextStep)
    requestAnimationFrame(() =>
      pageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }

  function addEntryToSelection(nextEntry: BatchEntry) {
    setSkuNotice('')
    setError('')
    setBatchConfirmed(false)

    // Check duplicate against current selection
    const dup = selectedEntries.some((existing) =>
      nextEntry.sku && existing.sku
        ? key(nextEntry.sku) === key(existing.sku)
        : nextEntry.productId && existing.productId
          ? nextEntry.productId === existing.productId
          : sameProduct(nextEntry, existing),
    )
    if (dup) {
      setSkuNotice('This SKU is already added to your workflow.')
      return false
    }

    if (selectedEntries.length >= 25) {
      setSkuNotice('Maximum 25 SKUs per batch.')
      return false
    }

    setForm((prev) => {
      const shared = sharedFromForm(prev)
      if (selectedEntries.length === 0) {
        const matchedProd = nextEntry.productId
          ? directory.products.find((p) => p.productId === nextEntry.productId)
          : undefined
        const revSrc = isRevisionProof
          ? resolveProofRevisionSource(matchedProd)
          : undefined
        const masterSrc = isModifyArtwork
          ? resolveMasterArtworkSource(matchedProd)
          : undefined
        const cleanProdSup = revSrc?.supplier
          ? revSrc.supplier
          : matchedProd?.supplier && !isInternalDesignName(matchedProd.supplier)
            ? matchedProd.supplier
            : ''
        const nextSupplier = isArtwork
          ? ''
          : revSrc?.supplier
            ? revSrc.supplier
            : !prev.touched.includes('supplier') && cleanProdSup
              ? cleanProdSup
              : prev.supplier
        return {
          ...prev,
          ...entryToFormFields(nextEntry),
          previousId:
            nextEntry.previousId || revSrc?.project.id || masterSrc?.project.id,
          supplier: nextSupplier,
          intendedSupplier: '',
          batch: undefined,
          stageVersion: 'v.1',
          touched: [
            ...new Set([
              ...prev.touched.filter((t) => t !== 'stageVersion'),
              'title',
              'brand',
              'sku',
            ]),
          ],
        }
      }

      let firstEntry = formToEntry(prev, media)
      if (!isBatch && firstEntry.mode !== 'pending' && firstEntry.sku.trim()) {
        const libMatch = directory.products.find((prod) =>
          firstEntry.productId
            ? prod.productId === firstEntry.productId
            : prod.sku && key(prod.sku) === key(firstEntry.sku),
        )
        if (libMatch) {
          firstEntry = {
            ...firstEntry,
            mode: 'existing',
            productId: libMatch.productId,
            sku: libMatch.sku,
          }
        }
      }
      const baseRows =
        isBatch && prev.batch ? prev.batch.rows : [firstEntry]
      const batch: Batch = {
        id: prev.batch?.id || makeBatchId(),
        rows: [...baseRows, nextEntry],
        shared,
        source: 'Manual',
      }
      return {
        ...prev,
        batch: suggestBatchFiles(batch, media),
      }
    })
    return true
  }

  function removeSelectedEntry(id: string) {
    setSkuNotice('')
    setBatchConfirmed(false)
    setPreviewVersionKey('')
    setError('')

    if (!isBatch || !form.batch) {
      setForm((prev) => ({
        ...prev,
        productId: undefined,
        productMode: 'existing',
        sku: '',
        title: '',
        brand: '',
        company: '',
        packSize: '',
        variant: '',
        packaging: '',
        subcategory: '',
        productCategory: '',
        deliverables: '',
        stageVersion: 'v.1',
        batch: undefined,
        touched: prev.touched.filter(
          (t) =>
            ![
              'productId',
              'sku',
              'title',
              'brand',
              'company',
              'packSize',
              'variant',
              'packaging',
              'subcategory',
              'productCategory',
              'stageVersion',
            ].includes(t),
        ),
      }))
      return
    }

    const remaining = form.batch.rows.filter((r) => r.id !== id)
    if (remaining.length <= 1) {
      const only = remaining[0]
      setForm((prev) => ({
        ...prev,
        batch: undefined,
        ...(only ? entryToFormFields(only) : {}),
      }))
      return
    }
    setForm((prev) =>
      prev.batch
        ? { ...prev, batch: { ...prev.batch, rows: remaining } }
        : prev,
    )
  }

  function updateBatchRow(id: string, patch: Partial<BatchEntry>) {
    setBatchConfirmed(false)
    setError('')
    setForm((prev) => {
      if (!prev.batch) return prev
      const rows = prev.batch.rows.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      )
      return { ...prev, batch: { ...prev.batch, rows } }
    })
  }

  function updateBatchOverride(
    id: string,
    patch: Partial<BatchSettings>,
  ) {
    setBatchConfirmed(false)
    setError('')
    setForm((prev) => {
      if (!prev.batch) return prev
      const rows = prev.batch.rows.map((r) =>
        r.id === id ? { ...r, override: { ...r.override, ...patch } } : r,
      )
      return { ...prev, batch: { ...prev.batch, rows } }
    })
  }

  function selectCatalogProduct(p: ProductRow) {
    if (isModifyArtwork && !resolveMasterArtworkSource(p)) {
      setSkuNotice('Modify Artwork is blocked because this SKU has no Master Artwork in Library.')
      return
    }
    if (isRevisionProof && !resolveProofRevisionSource(p)) {
      setSkuNotice('Revision Digital Proof requires a SKU with an existing Digital Proof in the Library.')
      return
    }
    const masterSrc = isModifyArtwork ? resolveMasterArtworkSource(p) : undefined
    const revSrc = isRevisionProof ? resolveProofRevisionSource(p) : undefined
    const entry = makeBatchEntry(p)
    entry.previousId = masterSrc?.project.id || revSrc?.project.id
    if (revSrc && selectedEntries.length === 0) {
      setCustomSupplierMode(false)
      setRevisionVersionKey(`${revSrc.project.id}:${revSrc.versionNumber}`)
    }
    if (selectedEntries.length === 0) {
      setPreviewVersionKey('')
    }
    if (revSrc?.supplier && isBatch && form.supplier && key(revSrc.supplier) !== key(form.supplier)) {
      entry.override = { ...entry.override, supplier: revSrc.supplier }
    }
    const ok = addEntryToSelection(entry)
    if (ok) {
      setLookup('')
      setCreateMode('none')
      setNewItem(EMPTY_NEW_ITEM)
      setSkuNotice('')
    }
  }

  function openCreateMode(mode: 'new' | 'pending') {
    setSkuNotice('')
    setCreateMode(mode)
    const trimmed = lookup.trim()
    setNewItem({
      sku: mode === 'new' ? trimmed : '',
      title: mode === 'pending' ? trimmed : '',
      brand: filterBrand || '',
      company: '',
      pack: '',
      variant: '',
      packaging: '',
      category: filterCategory || '',
    })
  }

  function submitNewItem() {
    setSkuNotice('')
    const title = newItem.title.trim()
    const brand = newItem.brand.trim()
    const company = newItem.company.trim()
    const pack = newItem.pack.trim()
    const sku = newItem.sku.trim()

    if (createMode === 'new') {
      if (!officialCode(sku)) {
        setSkuNotice('Enter a valid official SKU code (not Pending/TBD).')
        return
      }
      const existing = directory.products.find(
        (p) => p.sku && key(p.sku) === key(sku),
      )
      if (existing) {
        setSkuNotice('That SKU code already exists in Library — select it instead.')
        return
      }
    }
    if (!title || !brand || !company || !pack) {
      setSkuNotice('Enter product title, brand, company and pack size.')
      return
    }
    const exactDup = directory.products.find((p) =>
      sameProduct(
        {
          title,
          brand,
          company,
          pack,
          variant: newItem.variant,
          packaging: newItem.packaging,
        },
        p,
      ),
    )
    if (exactDup) {
      setSkuNotice(
        `Matches existing Library product (${productLabel(exactDup)}). Select it above instead.`,
      )
      return
    }

    const ok = addEntryToSelection({
      id: crypto.randomUUID(),
      mode: createMode === 'new' ? 'new' : 'pending',
      sku: createMode === 'new' ? sku : '',
      title,
      brand,
      company,
      pack,
      variant: newItem.variant.trim(),
      packaging: newItem.packaging.trim(),
      subcategory: '',
      category: newItem.category.trim(),
      files: [],
      link: '',
      design: false,
      override: {},
    })
    if (ok) {
      setCreateMode('none')
      setLookup('')
      setNewItem(EMPTY_NEW_ITEM)
    }
  }

  function handleLookupChange(val: string) {
    setLookup(val)
    setSkuNotice('')
    setCreateMode('none')
  }

  function selectChannel(label: string) {
    const nextCategory = categoryForChannel(label)
    if (nextCategory !== 'Labels' && isBatch) {
      setForm((prev) => ({
        ...prev,
        artworkChannel: label,
        batch: undefined,
        touched: [...new Set([...prev.touched, 'artworkChannel'])],
      }))
      return
    }
    updateField('artworkChannel', label)
  }

  function selectPriority(level: PriorityLevel) {
    setError('')
    setForm((prev) => {
      const baseMs = prev.historical
        ? Date.parse((prev.reviewAt || prev.receivedAt) + '+03:00')
        : now
      const anchor = Number.isFinite(baseMs) ? baseMs : now
      const next: DraftState = {
        ...prev,
        priority: level,
        deadlineAt: prev.touched.includes('deadlineAt')
          ? prev.deadlineAt
          : dateInput(anchor + prioritySlaHours(level) * hour),
        touched: [...new Set([...prev.touched, 'priority'])],
      }
      if (prev.batch) {
        next.batch = { ...prev.batch, shared: sharedFromForm(next) }
      }
      return next
    })
  }

  function toggleDept(dept: Owner) {
    setError('')
    setForm((prev) => {
      const exists = prev.selectedDepts.includes(dept)
      if (exists && prev.selectedDepts.length === 1) return prev
      const nextDepts = exists
        ? prev.selectedDepts.filter((d) => d !== dept)
        : [...prev.selectedDepts, dept]
      const next: DraftState = {
        ...prev,
        selectedDepts: nextDepts,
        touched: [...new Set([...prev.touched, 'selectedDepts'])],
      }
      if (prev.batch) {
        next.batch = { ...prev.batch, shared: sharedFromForm(next) }
      }
      return next
    })
  }

  function acceptFiles(list: FileList | null) {
    if (!list?.length) return
    const incoming = Array.from(list)
    if (incoming.some((f) => f.size > 5 * 1024 * 1024)) {
      setFileError('Files must be under 5 MB each. Use the external proof link for larger files.')
      return
    }
    const existingKeys = new Set(media.map(fileKey))
    const deduped = incoming.filter((f) => !existingKeys.has(fileKey(f)))
    if (!deduped.length) {
      setFileError('Those files are already attached.')
      return
    }
    const next = [...media, ...deduped]
    if (
      next.length > 10 ||
      next.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024 ||
      next.some((f) => !f.size || !mediaTypes.includes(f.type))
    ) {
      setFileError('Attach up to 10 supported files (PNG, JPG or PDF), 8 MB total.')
      return
    }
    setFileError('')
    updateField('missingFiles', undefined, false)
    setMedia(next)
    if (isBatch && form.batch) {
      setForm((prev) =>
        prev.batch
          ? { ...prev, batch: suggestBatchFiles(prev.batch, next) }
          : prev,
      )
    }
  }

  function removeFile(target: File) {
    const k = fileKey(target)
    setMedia((prev) => prev.filter((f) => fileKey(f) !== k))
    setFileError('')
    if (isBatch && form.batch) {
      setForm((prev) =>
        prev.batch
          ? {
              ...prev,
              batch: {
                ...prev.batch,
                rows: prev.batch.rows.map((r) => ({
                  ...r,
                  files: r.files.filter((fk) => fk !== k),
                })),
              },
            }
          : prev,
      )
    }
  }

  function assignFileToRow(fk: string, targetRowId: string) {
    setForm((prev) => {
      if (!prev.batch) return prev
      return {
        ...prev,
        batch: {
          ...prev.batch,
          rows: prev.batch.rows.map((r) => {
            const without = r.files.filter((x) => x !== fk)
            return r.id === targetRowId
              ? { ...r, files: [...without, fk] }
              : { ...r, files: without }
          }),
        },
      }
    })
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragActive(false)
    acceptFiles(e.dataTransfer.files)
  }

  function handleDiscard() {
    localStorage.removeItem(draftKey)
    setMedia([])
    setLookup('')
    setCreateMode('none')
    setNewItem(EMPTY_NEW_ITEM)
    setFilterBrand('')
    setFilterCategory('')
    setBrowseOpen(false)
    setSkuNotice('')
    setCustomSupplierMode(false)
    setCustomSupplierNote('')
    setFileError('')
    setError('')
    setBatchConfirmed(false)
    setPreviewVersionKey('')
    setDraftId(undefined)
    setForm(makeDefaultDraft(now))
    move(0)
  }

  // Step validations
  function validateStep(index: number): string {
    if (index === 0) {
      if (!form.artworkChannel) return 'Choose an artwork channel to continue.'
      return ''
    }
    if (index === 1) {
      if (isLabels) {
        if (selectedEntries.length === 0) {
          return isModifyArtwork
            ? 'Select at least one SKU that already has a Master Artwork in the Library.'
            : isRevisionProof
              ? 'Select at least one SKU with an existing Digital Proof in the Library.'
              : 'Select at least one SKU from Library, or add a new / pending item.'
        }
        if (isModifyArtwork) {
          const missingMaster = selectedSources.find((x) => !x.source)
          if (missingMaster) {
            return `"${missingMaster.entry.title || missingMaster.entry.sku}" has no Master Artwork in Library. Remove it or pick an SKU with existing Master Artwork.`
          }
        }
        if (isRevisionProof) {
          const missingProof = selectedSources.find((x) => !x.source)
          if (missingProof) {
            return `"${missingProof.entry.title || missingProof.entry.sku}" has no existing Digital Proof in Library.`
          }
        }
        if (isBatch && form.batch) {
          for (const r of form.batch.rows) {
            const label = r.title.trim() || r.sku.trim() || 'Selected SKU'
            const p = directory.products.find((prod) =>
              r.productId
                ? prod.productId === r.productId
                : !!r.sku && key(prod.sku) === key(r.sku),
            )
            if (r.mode === 'existing' && !p) {
              return `"${label}" was not found in the Library. Remove it and re-select from search.`
            }
            if (r.mode === 'new' && p) {
              return `"${label}" (${r.sku}) already exists in the Library. Remove it and add the existing match.`
            }
            if (r.mode === 'new' && !officialCode(r.sku)) {
              return `"${label}" needs a valid official SKU code.`
            }
            if (!r.title.trim()) {
              return `"${label}" is missing a product title.`
            }
            if (!r.brand.trim()) {
              return `"${label}" is missing a brand.`
            }
            if (r.mode !== 'existing' && (!r.company.trim() || !r.pack.trim())) {
              return `"${label}" is missing company or pack size.`
            }
          }
        }
        if (needsModifyArtworkSwitch) {
          return `Master Artwork already exists for this SKU (${masterRangeSummary || 'existing history'}). Switch to Modify Artwork to continue.`
        }
        if (conflict) {
          const ref = conflict.workflow?.referenceCode || conflict.title
          return `Workflow ${ref} is still In Review for this SKU. Wait for approval, or close or cancel it before launching another.`
        }
        return ''
      }
      if (!form.title.trim()) return 'Enter a project title.'
      if (!form.brand.trim()) return 'Enter or select a brand.'
      return ''
    }
    if (index === 2) {
      if (needsModifyArtworkSwitch) {
        return `Master Artwork already exists for this SKU (${masterRangeSummary || 'existing history'}). Switch to Modify Artwork to continue.`
      }
      if (needsRevisionProofSwitch) {
        return `Digital Proof already exists for ${effectiveSupplier} (${proofRangeSummary || 'existing history'}). Switch to Revision Digital Proof to continue.`
      }
      if (conflict) {
        const ref = conflict.workflow?.referenceCode || conflict.title
        return `Workflow ${ref} is still In Review for this product. Wait for approval, or close or cancel it before launching another.`
      }
      if (requiresSupplier && !form.supplier.trim()) {
        return 'Select or enter a printing supplier for this proof stage.'
      }
      if (!isArtwork && isInternalDesignName(form.supplier)) {
        return 'Design · Nazir Abbas is internal. Choose an external printing supplier.'
      }
      const received = Date.parse(form.receivedAt + '+03:00')
      const review =
        form.historical && !awaitingDesign && !awaitingSupplier && form.reviewAt
          ? Date.parse(form.reviewAt + '+03:00')
          : received
      if (!Number.isFinite(received) || received > Date.now()) {
        return 'Received date must be up to now in Qatar time.'
      }
      if (
        !Number.isFinite(review) ||
        review < received ||
        review > Date.now() ||
        !Number.isFinite(parsedDueMs) ||
        parsedDueMs <= (form.historical ? review : Date.now())
      ) {
        return 'Check Qatar timestamps: deadline must be after receipt / now.'
      }
      if (!/^v\.[1-9]\d*$/i.test(effectiveVersion)) {
        return 'Version should look like v.1 or v.2.'
      }
      return ''
    }
    if (index === 3) {
      if (isModifyArtwork && !form.remarks.trim()) {
        return 'Enter a modification brief explaining the required artwork updates.'
      }
      if (isNewArtwork || isModifyArtwork) {
        return ''
      }
      if (isBatch && syncedBatch) {
        const check = inspectBatch(syncedBatch, directory, projects, media)
        if (check.unused.size > 0) {
          return 'Assign every attached file to a SKU or remove unused files.'
        }
        const rowMissingProof = check.rows.find((x) =>
          x.issue.some((msg) =>
            [
              'Attach revised proof or HTTPS link',
              'Assign proof or routing',
              'Check proof link',
            ].includes(msg),
          ),
        )
        if (rowMissingProof) {
          return `Attach a file or valid https:// proof link for "${rowMissingProof.r.title || rowMissingProof.r.sku}".`
        }
        return ''
      }
      if (isRevisionProof && !media.length && !form.attachmentLink.trim()) {
        return 'Attach the revised Digital Proof file or provide a valid HTTPS link.'
      }
      if (!isValidHttpsUrl(form.attachmentLink)) {
        return 'External proof link must be a valid URL starting with https://.'
      }
      return ''
    }
    return ''
  }

  function handleNext() {
    const msg = validateStep(step)
    if (msg) {
      setError(msg)
      return
    }
    move(Math.min(stepLabels.length - 1, step + 1))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (step !== 4 || !marketing || busy) return
    setError('')

    if (isBatch && syncedBatch) {
      if (!batchConfirmed) {
        setError('Confirm the batch checklist before launching.')
        return
      }
      setBusy(true)
      try {
        await save(
          await batchCommand(
            syncedBatch,
            directory,
            projects,
            media,
            attachment,
            draftId,
          ),
        )
        localStorage.removeItem(draftKey)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to launch batch. Please review any highlighted rows.',
        )
      } finally {
        setBusy(false)
      }
      return
    }

    for (let i = 0; i < 4; i++) {
      const msg = validateStep(i)
      if (msg) {
        setError(msg)
        return
      }
    }
    if (needsModifyArtworkSwitch) {
      setError('Master Artwork already exists for this SKU. Switch to Modify Artwork before launching.')
      return
    }
    if (needsRevisionProofSwitch) {
      setError('Digital Proof already exists for this SKU and supplier. Switch to Revision Digital Proof before launching.')
      return
    }
    if (conflict) {
      const ref = conflict.workflow?.referenceCode || conflict.title
      setError(`Workflow ${ref} is still In Review. Wait for approval, or close or cancel it before launching another.`)
      return
    }
    if (form.selectedDepts.length === 0) {
      setError('Select at least one review department.')
      return
    }
    if (reviewers.some((owner) => !form.approvers[owner]?.userName.trim())) {
      setError('Enter a name for every assigned reviewer.')
      return
    }

    const file = isArtwork ? undefined : media[0]
    setBusy(true)
    try {
      const encoded = file ? await attachment(file) : {}
      const assignedApprovers: Partial<Record<Owner, ApproverInfo>> = {}
      if (isArtwork) {
        assignedApprovers.Design =
          form.approvers.Design || DEFAULT_APPROVERS.Design
      }
      for (const d of form.selectedDepts) {
        assignedApprovers[d] = form.approvers[d] || DEFAULT_APPROVERS[d]
      }
      const deliverables =
        form.deliverables.trim() ||
        (form.packSize.trim()
          ? `${form.packSize.trim()} Artwork`
          : 'Master artwork')
      const remarksParts = [form.remarks.trim()]
      if (!isArtwork && customSupplierMode && customSupplierNote.trim()) {
        remarksParts.push(`Supplier contact: ${customSupplierNote.trim()}`)
      }
      const finalRemarks = remarksParts.filter(Boolean).join('\n')
      const singleSourceId =
        isModifyArtwork
          ? form.previousId || selectedSources[0]?.source?.project.id
          : isRevisionProof
            ? chosenRevisionVersion?.project.id ||
              activeRevisionVersions[0]?.project.id ||
              form.previousId
            : isNewDigitalProof
              ? selectedPreviewSource?.project.id
              : undefined

      await save({
        kind: 'create',
        draftId,
        productId: isLabels ? matched?.productId : undefined,
        fields: {
          ...(isNewDigitalProof && selectedPreviewSource?.kind === 'artwork'
            ? { artworkVersion: String(selectedPreviewSource.versionNumber) }
            : {}),
          productMode: pending ? 'pending' : matched ? 'existing' : 'new',
          variant: form.variant || '',
          title: form.title.trim(),
          category,
          deliverables,
          company: form.company.trim(),
          brand: form.brand.trim(),
          sku: isLabels
            ? (matched?.sku ?? (pending ? '' : form.sku.trim()))
            : '',
          subcategory: matched?.subcategory || form.subcategory || '',
          packaging: matched?.packaging || form.packaging || '',
          supplier: isArtwork ? '' : effectiveSupplier,
          packSize: form.packSize.trim(),
          productCategory: form.productCategory.trim(),
          received: form.receivedAt,
          review: form.reviewAt || form.receivedAt,
          deadline: form.deadlineAt,
          remarks: finalRemarks,
          urgent: form.priority === 'Normal' ? '' : 'on',
        },
        owners: form.selectedDepts,
        ...encoded,
        additionalFiles: isArtwork
          ? []
          : await Promise.all(
              media.slice(1).map(async (f) => ({
                name: f.name,
                data: (await attachment(f)).file,
              })),
            ),
        meta: {
          historical: !!form.historical,
          designFirst: isArtwork ? true : !!form.designFirst,
          subStatus: awaitingSupplier ? 'awaiting_supplier_upload' : undefined,
          workflowType: form.workflowType,
          artworkSubtype: isArtwork ? form.artworkSubtype : undefined,
          proofSubtype: !isArtwork ? form.proofSubtype : undefined,
          previousId: singleSourceId,
          baseVersion: selectedPreviewSource?.versionNumber,
          priority: form.priority,
          packSize: form.packSize.trim() || undefined,
          stageVersion: effectiveVersion,
          productCategory: form.productCategory.trim() || undefined,
          artworkChannel: form.artworkChannel,
          selectedReviewDepts: form.selectedDepts,
          assignedApprovers,
          attachmentFileName: file?.name,
          attachmentLink: isArtwork
            ? undefined
            : form.attachmentLink.trim() || undefined,
          remarks: finalRemarks || undefined,
          initiator: user.name,
        },
      })
      localStorage.removeItem(draftKey)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch workflow.')
    } finally {
      setBusy(false)
    }
  }

  // Read-only role gate
  if (!marketing) {
    return (
      <div className="nw-page">
        <header className="nw-header">
          <button type="button" className="nw-back-link" onClick={back}>
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
        </header>
        <div className="nw-readonly">
          <Lock size={24} strokeWidth={1.6} />
          <h2>Marketing access required</h2>
          <p>
            You are viewing ARTFLOW in read-only {user.role} mode.
            {user.demo
              ? ' Sign in with the Marketing PIN to initiate workflows.'
              : ' Ask a Marketing coordinator to launch new artwork requests.'}
          </p>
          <div className="nw-readonly-actions">
            {onSwitchAccount && (
              <button
                type="button"
                className="nw-btn-primary"
                onClick={onSwitchAccount}
              >
                Sign in as Marketing
              </button>
            )}
            <button type="button" className="nw-btn-secondary" onClick={back}>
              Back to Home
            </button>
          </div>
        </div>
      </div>
    )
  }

  const batchReady = !batchReport || batchReport.ready
  const canJumpTo = (idx: number) => idx <= step

  return (
    <form
      ref={pageRef}
      className="nw-page"
      inert={busy}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          (e.target as HTMLElement)?.tagName === 'INPUT' &&
          step < stepLabels.length - 1
        ) {
          e.preventDefault()
        }
      }}
      noValidate
    >
      {/* Top header */}
      <header className="nw-header">
        <div className="nw-header-left">
          <button
            type="button"
            className="nw-back-link"
            aria-label="Back"
            title="Back"
            onClick={back}
          >
            <ArrowLeft size={16} />
          </button>
          <div className="nw-heading">
            <h1>Initiate Workflow</h1>
            <p>
              {isBatch
                ? `${selectedEntries.length} SKUs queued · ${form.artworkChannel}`
                : `${form.artworkChannel} · ${activeType.label}`}
            </p>
          </div>
        </div>

        <div className="nw-header-right">
          <DraftTools
            title={
              isBatch && form.batch
                ? `Batch · ${form.batch.rows.length} SKUs · ${form.batch.rows[0]?.title || form.batch.id}`
                : undefined
            }
            form={form}
            files={media}
            activeId={draftId}
            hasContent={hasContent}
            saveId={setDraftId}
            restore={(draft, files, id) => {
              setForm({ ...makeDefaultDraft(now), ...draft, draftId: id })
              setMedia(files)
              setDraftId(id)
              setPreviewVersionKey('')
              setBatchConfirmed(false)
              setLookup('')
              move(0)
            }}
          />
          {hasContent && (
            <button
              type="button"
              className="nw-btn-text"
              onClick={handleDiscard}
            >
              Discard
            </button>
          )}
        </div>
      </header>

      {/* Progress stepper (desktop horizontal + mobile compact bar) */}
      <nav className="nw-stepper" aria-label="Workflow steps">
        <ol className="nw-stepper-list">
          {stepLabels.map((label, i) => {
            const state = i === step ? 'active' : i < step ? 'done' : 'upcoming'
            return (
              <li key={i} className={`nw-step-item is-${state}`}>
                <button
                  type="button"
                  disabled={!canJumpTo(i)}
                  aria-current={i === step ? 'step' : undefined}
                  onClick={() => {
                    if (canJumpTo(i)) move(i)
                  }}
                >
                  <span className="nw-step-num" aria-hidden="true">
                    {i < step ? <Check size={12} strokeWidth={2.6} /> : i + 1}
                  </span>
                  <span className="nw-step-label">{label}</span>
                </button>
              </li>
            )
          })}
        </ol>

        <div className="nw-stepper-mobile">
          <div className="nw-stepper-mobile-meta">
            <span>
              Step {step + 1} of {stepLabels.length}
            </span>
            <strong>{stepLabels[step]}</strong>
          </div>
          <div className="nw-progress-track" aria-hidden="true">
            <div
              className="nw-progress-fill"
              style={{ width: `${((step + 1) / stepLabels.length) * 100}%` }}
            />
          </div>
        </div>
      </nav>

      {/* Single-elevation active slide */}
      <section className="nw-sheet" key={step}>
        {/* SLIDE 1: CHANNEL & TYPE */}
        {step === 0 && (
          <div className="nw-slide">
            <div className="nw-slide-head">
              <h2>Channel &amp; Workflow Type</h2>
              <p>Classify the request channel and select how it should be routed.</p>
            </div>

            <div className="nw-group">
              <span className="nw-label">Artwork channel</span>
              <div className="nw-choice-grid nw-choice-grid-4">
                {CHANNEL_OPTIONS.map((ch) => {
                  const Icon =
                    CHANNEL_ICON[ch.label as keyof typeof CHANNEL_ICON] ||
                    Package
                  const selected = form.artworkChannel === ch.label
                  return (
                    <button
                      key={ch.label}
                      type="button"
                      aria-pressed={selected}
                      className={`nw-choice-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => selectChannel(ch.label)}
                    >
                      <Icon size={18} strokeWidth={1.7} />
                      <strong>{ch.label}</strong>
                      <small>{ch.desc}</small>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="nw-group">
              <span className="nw-label">Workflow type</span>
              <div className="nw-choice-grid nw-choice-grid-2">
                {WORKFLOW_OPTIONS.map((opt) => {
                  const selected = form.workflowType === opt.id
                  return (
                    <div
                      key={opt.id}
                      className={`nw-type-card ${selected ? 'is-selected' : ''}`}
                    >
                      <button
                        type="button"
                        aria-pressed={selected}
                        className="nw-type-trigger"
                        onClick={() => applyWorkflowMode(opt.id)}
                      >
                        <div className="nw-type-head">
                          <strong>{opt.label}</strong>
                          <span className="nw-type-check" aria-hidden="true">
                            {selected && <Check size={13} strokeWidth={2.6} />}
                          </span>
                        </div>
                        <small>{opt.hint}</small>
                      </button>

                      {selected && opt.id === 'artwork' && (
                        <div className="nw-subtoggle" role="group" aria-label="Artwork mode">
                          {(['New', 'Modify'] as const).map((sub) => (
                            <button
                              key={sub}
                              type="button"
                              aria-pressed={form.artworkSubtype === sub}
                              onClick={() =>
                                applyWorkflowMode('artwork', sub, form.proofSubtype)
                              }
                            >
                              {sub === 'New' ? 'New artwork' : 'Modify artwork'}
                            </button>
                          ))}
                        </div>
                      )}

                      {selected && opt.id === 'digital_proof' && (
                        <div className="nw-subtoggle" role="group" aria-label="Digital proof mode">
                          {(['New', 'Revision'] as const).map((sub) => (
                            <button
                              key={sub}
                              type="button"
                              aria-pressed={form.proofSubtype === sub}
                              onClick={() =>
                                applyWorkflowMode('digital_proof', form.artworkSubtype, sub)
                              }
                            >
                              {sub === 'New'
                                ? 'New digital proof'
                                : 'Re-order / Revision'}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* SLIDE 2: PRODUCTS / SMART SKU + MULTI-SKU */}
        {step === 1 && (
          <div className="nw-slide">
            <div className="nw-slide-head">
              <h2>
                {isLabels
                  ? 'Select Product SKU(s)'
                  : `${form.artworkChannel} Details`}
              </h2>
              <p>
                {isLabels
                  ? isModifyArtwork
                    ? 'Select existing Library SKUs that have an approved or active Master Artwork (1 to 25 SKUs).'
                    : isRevisionProof
                      ? 'Select existing Library SKUs that already have a Digital Proof with any supplier.'
                      : 'Search the Library for one SKU, or add up to 25 SKUs to launch together as a batch.'
                  : 'Enter the title and basic product details for this request.'}
              </p>
            </div>

            {isLabels ? (
              <>
                {/* Smart single search bar */}
                <div className="nw-group">
                  <div className="nw-label-row">
                    <label htmlFor="nw-sku" className="nw-label">
                      {selectedEntries.length > 0
                        ? 'Add another SKU (optional)'
                        : isModifyArtwork
                          ? 'Search Library SKUs with Master Artwork'
                          : isRevisionProof
                            ? 'Search Library SKUs with existing Digital Proof'
                            : 'Search by SKU code, name, or brand'}
                    </label>
                    <button
                      type="button"
                      className="nw-inline-link"
                      onClick={() => setBrowseOpen((v) => !v)}
                    >
                      {browseOpen ? 'Hide Library browser' : 'Browse by Brand & Category'}
                    </button>
                  </div>

                  <div className="nw-search-wrap">
                    <Search size={16} className="nw-search-icon" aria-hidden="true" />
                    <input
                      ref={skuInputRef}
                      id="nw-sku"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. FGOFR077 or Zain Sunflower Oil 1.8L"
                      value={lookup}
                      onChange={(e) => handleLookupChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          const top = lookupResults.exact || lookupResults.matches[0]
                          if (top) selectCatalogProduct(top)
                        }
                      }}
                    />
                    {lookup && (
                      <button
                        type="button"
                        className="nw-search-clear"
                        aria-label="Clear search"
                        onClick={() => {
                          setLookup('')
                          setCreateMode('none')
                          setSkuNotice('')
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Dropdown matches */}
                  {lookup.trim() && createMode === 'none' && (
                    <div className="nw-suggestions">
                      {lookupResults.matches.map((p) => {
                        const src = isModifyArtwork
                          ? resolveMasterArtworkSource(p)
                          : isRevisionProof
                            ? resolveProofRevisionSource(p)
                            : undefined
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className="nw-suggestion-row"
                            onClick={() => selectCatalogProduct(p)}
                          >
                            <div>
                              <strong>{p.title}</strong>
                              <small className="nw-tabular">
                                {[
                                  productLabel(p),
                                  p.brand,
                                  p.pack,
                                  src?.label || p.company,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            </div>
                            <span className="nw-add-hint">
                              <Plus size={14} /> Add
                            </span>
                          </button>
                        )
                      })}

                      {lookupResults.matches.length === 0 && (
                        <div className="nw-no-match">
                          <span>
                            {lookupResults.skippedIneligible > 0
                              ? isModifyArtwork
                                ? `Blocked: ${lookupResults.skippedIneligible} matching SKU(s) have no Master Artwork in the Library yet.`
                                : `No selectable match: ${lookupResults.skippedIneligible} matching SKU(s) have no existing Digital Proof in Library.`
                              : `No exact match in Library for “${lookup.trim()}”.`}
                          </span>
                        </div>
                      )}

                      {!isModifyArtwork && !isRevisionProof && (
                        <div className="nw-fallback-actions">
                          <button
                            type="button"
                            className="nw-btn-quiet"
                            onClick={() => openCreateMode('new')}
                          >
                            <Plus size={14} />
                            <span>Enter new SKU code</span>
                          </button>
                          <button
                            type="button"
                            className="nw-btn-quiet"
                            onClick={() => openCreateMode('pending')}
                          >
                            <span>Code pending (assign later)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Quick create actions when search is empty and nothing selected */}
                  {!lookup.trim() &&
                    createMode === 'none' &&
                    !isModifyArtwork &&
                    !isRevisionProof && (
                      <div className="nw-quick-links">
                        <span>Not in Library yet?</span>
                        <button
                          type="button"
                          className="nw-inline-link"
                          onClick={() => openCreateMode('new')}
                        >
                          Add new SKU code
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          className="nw-inline-link"
                          onClick={() => openCreateMode('pending')}
                        >
                          Code pending
                        </button>
                      </div>
                    )}
                </div>

                {/* Optional Brand -> Category cascading browser */}
                {browseOpen && (
                  <div className="nw-browser">
                    <div className="nw-grid-2">
                      <div className="nw-field">
                        <label htmlFor="nw-filter-brand">Filter by Brand</label>
                        <select
                          id="nw-filter-brand"
                          value={filterBrand}
                          onChange={(e) => {
                            setFilterBrand(e.target.value)
                            setFilterCategory('')
                          }}
                        >
                          <option value="">All brands ({catalogBrands.length})</option>
                          {catalogBrands.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-filter-cat">Filter by Category</label>
                        <select
                          id="nw-filter-cat"
                          value={filterCategory}
                          onChange={(e) => setFilterCategory(e.target.value)}
                        >
                          <option value="">All categories</option>
                          {catalogCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="nw-browser-list">
                      {browsedProducts.length === 0 ? (
                        <p className="nw-muted-copy">No products match those filters.</p>
                      ) : (
                        browsedProducts.map((p) => {
                          const already = selectedEntries.some(
                            (r) => r.productId === p.productId || (r.sku && key(r.sku) === key(p.sku)),
                          )
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={already}
                              className={`nw-suggestion-row ${already ? 'is-added' : ''}`}
                              onClick={() => selectCatalogProduct(p)}
                            >
                              <div>
                                <strong>{p.title}</strong>
                                <small>
                                  {[productLabel(p), p.brand, p.pack]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </small>
                              </div>
                              <span className="nw-add-hint">
                                {already ? (
                                  <>
                                    <Check size={14} /> Added
                                  </>
                                ) : (
                                  <>
                                    <Plus size={14} /> Add
                                  </>
                                )}
                              </span>
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Inline New SKU / Code Pending form */}
                {createMode !== 'none' && (
                  <div className="nw-inline-form">
                    <div className="nw-inline-form-head">
                      <strong>
                        {createMode === 'new'
                          ? 'Register new SKU'
                          : 'Add product (code pending)'}
                      </strong>
                      <div className="nw-inline-form-switch">
                        <button
                          type="button"
                          className="nw-inline-link"
                          onClick={() =>
                            setCreateMode(createMode === 'new' ? 'pending' : 'new')
                          }
                        >
                          {createMode === 'new'
                            ? 'Switch to code pending'
                            : 'Switch to new SKU code'}
                        </button>
                        <button
                          type="button"
                          className="nw-icon-close"
                          aria-label="Cancel"
                          onClick={() => {
                            setCreateMode('none')
                            setSkuNotice('')
                          }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="nw-grid-2">
                      {createMode === 'new' && (
                        <div className="nw-field">
                          <label htmlFor="nw-new-code">Official SKU code *</label>
                          <input
                            id="nw-new-code"
                            type="text"
                            placeholder="e.g. FGOFR099"
                            value={newItem.sku}
                            onChange={(e) =>
                              setNewItem((prev) => ({
                                ...prev,
                                sku: e.target.value,
                              }))
                            }
                          />
                        </div>
                      )}
                      <div className="nw-field">
                        <label htmlFor="nw-title">Product title *</label>
                        <input
                          id="nw-title"
                          type="text"
                          placeholder="e.g. Zain Sunflower Oil"
                          value={newItem.title}
                          onChange={(e) =>
                            setNewItem((prev) => ({
                              ...prev,
                              title: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-brand">Brand *</label>
                        <input
                          id="nw-brand"
                          list="nw-brand-list"
                          type="text"
                          placeholder="Select or type brand"
                          value={newItem.brand}
                          onChange={(e) =>
                            setNewItem((prev) => ({
                              ...prev,
                              brand: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-company">Company *</label>
                        <input
                          id="nw-company"
                          list="nw-company-list"
                          type="text"
                          placeholder="e.g. QFI, QFM, Zad Holding"
                          value={newItem.company}
                          onChange={(e) =>
                            setNewItem((prev) => ({
                              ...prev,
                              company: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-pack">Pack size *</label>
                        <input
                          id="nw-pack"
                          list="nw-pack-list"
                          type="text"
                          placeholder="e.g. 1.8 L"
                          value={newItem.pack}
                          onChange={(e) =>
                            setNewItem((prev) => ({
                              ...prev,
                              pack: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-variant">Variant (optional)</label>
                        <input
                          id="nw-variant"
                          type="text"
                          placeholder="e.g. Original, Spicy"
                          value={newItem.variant}
                          onChange={(e) =>
                            setNewItem((prev) => ({
                              ...prev,
                              variant: e.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>

                    {newItemCandidates.length > 0 && (
                      <div className="nw-did-you-mean">
                        <small>Similar items found in Library:</small>
                        {newItemCandidates.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className="nw-suggestion-row"
                            onClick={() => selectCatalogProduct(p)}
                          >
                            <div>
                              <strong>{p.title}</strong>
                              <small>
                                {[productLabel(p), p.brand, p.pack]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            </div>
                            <span className="nw-add-hint">Use existing</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="nw-inline-form-foot">
                      <button
                        type="button"
                        className="nw-btn-secondary"
                        onClick={() => {
                          setCreateMode('none')
                          setSkuNotice('')
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="nw-btn-primary"
                        onClick={submitNewItem}
                      >
                        Add to workflow
                      </button>
                    </div>
                  </div>
                )}

                {skuNotice && (
                  <p className="nw-inline-alert" role="alert">
                    <AlertCircle size={14} />
                    <span>{skuNotice}</span>
                  </p>
                )}

                {/* Selected SKU tray (1 = single, 2+ = batch) */}
                {selectedEntries.length > 0 && (
                  <div className="nw-selected-list">
                    <div className="nw-label-row">
                      <span className="nw-label">
                        {isBatch
                          ? `Batch queue · ${selectedEntries.length} SKUs`
                          : 'Selected product'}
                      </span>
                      {isBatch && (
                        <small className="nw-muted-copy">
                          Up to 25 SKUs launch together atomically
                        </small>
                      )}
                    </div>
                    <ul className="nw-rows">
                      {selectedEntries.map((row) => {
                        const rowProd = directory.products.find((p) =>
                          row.productId
                            ? p.productId === row.productId
                            : !!row.sku && key(p.sku) === key(row.sku),
                        )
                        const rowSource = isModifyArtwork
                          ? resolveMasterArtworkSource(rowProd)
                          : isRevisionProof
                            ? resolveProofRevisionSource(rowProd)
                            : undefined
                        const rowBlocked =
                          (isModifyArtwork || isRevisionProof) && !rowSource
                        const rowConflict =
                          rowProd &&
                          inReviewMatch(
                            projects,
                            rowProd,
                            effectiveSupplier,
                            form.workflowType,
                          )
                        const rowHasPriorArt =
                          rowProd &&
                          isNewArtwork &&
                          (Boolean(rowProd.master?.versions.length) ||
                            hasExistingStageHistory(projects, rowProd, '', 'artwork'))
                        const rowHasPriorProof =
                          rowProd &&
                          isNewDigitalProof &&
                          !!effectiveSupplier &&
                          hasExistingStageHistory(
                            projects,
                            rowProd,
                            effectiveSupplier,
                            'digital_proof',
                          )
                        const codeLabel =
                          row.mode === 'pending'
                            ? 'Code pending'
                            : row.mode === 'new'
                              ? `${row.sku} · New`
                              : row.sku || (row.productId ? shortId(row.productId) : '')
                        return (
                          <li key={row.id} className="nw-row-item">
                            <div className="nw-row-main">
                              <strong>{row.title}</strong>
                              <small className="nw-tabular">
                                {[
                                  codeLabel,
                                  row.brand,
                                  row.pack,
                                  rowSource?.label || row.company,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                              {rowBlocked && (
                                <small className="nw-bad-text">
                                  {isModifyArtwork
                                    ? 'Blocked: No Master Artwork in Library — remove this SKU.'
                                    : 'Blocked: No existing Digital Proof in Library — remove this SKU.'}
                                </small>
                              )}
                              {!rowBlocked && isBatch && rowHasPriorArt && (
                                <small className="nw-bad-text">
                                  Blocked: Master Artwork already exists — switch to Modify Artwork.
                                </small>
                              )}
                              {!rowBlocked && isBatch && rowHasPriorProof && (
                                <small className="nw-bad-text">
                                  Blocked: Digital Proof exists for {effectiveSupplier} — switch to Revision.
                                </small>
                              )}
                              {!rowBlocked && isBatch && rowConflict && (
                                <small className="nw-bad-text">
                                  Blocked: In Review workflow active ·{' '}
                                  {rowConflict.workflow?.referenceCode || rowConflict.title}
                                </small>
                              )}
                            </div>
                            <button
                              type="button"
                              className="nw-icon-close"
                              aria-label={`Remove ${row.title}`}
                              onClick={() => removeSelectedEntry(row.id)}
                            >
                              <X size={15} />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                    {!isBatch && needsModifyArtworkSwitch && (
                      <div className="nw-smart-banner nw-smart-warn" role="alert">
                        <div className="nw-smart-copy">
                          <strong>Master Artwork already exists for this SKU</strong>
                          <small className="nw-tabular">
                            {masterRangeSummary}. New Artwork is blocked to avoid duplicate records.
                          </small>
                        </div>
                        <button
                          type="button"
                          className="nw-btn-primary nw-smart-action"
                          onClick={() => handleSwitchToModifyOrRevision('modify_artwork')}
                        >
                          Switch to Modify Artwork ({recommendedVersion})
                        </button>
                      </div>
                    )}
                    {!isBatch && !needsModifyArtworkSwitch && needsRevisionProofSwitch && (
                      <div className="nw-smart-banner nw-smart-warn" role="alert">
                        <div className="nw-smart-copy">
                          <strong>Digital Proof already exists for {effectiveSupplier}</strong>
                          <small className="nw-tabular">
                            {proofRangeSummary}. Switch to Revision to continue under the same supplier.
                          </small>
                        </div>
                        <button
                          type="button"
                          className="nw-btn-primary nw-smart-action"
                          onClick={() => handleSwitchToModifyOrRevision('revision_proof')}
                        >
                          Switch to Revision ({recommendedVersion})
                        </button>
                      </div>
                    )}
                    {!isBatch && conflict && (
                      <div className="nw-smart-banner nw-smart-block" role="alert">
                        <div className="nw-smart-copy">
                          <strong>Active workflow is still In Review</strong>
                          <small className="nw-tabular">
                            {conflict.workflow?.referenceCode || conflict.title} must be approved, declined, closed, or cancelled before starting another.
                          </small>
                        </div>
                        {openProject && (
                          <button
                            type="button"
                            className="nw-btn-secondary nw-smart-action"
                            onClick={() => openProject(conflict)}
                          >
                            Open active workflow
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Non-Labels simple form (POSM, Branding, Misc) */
              <div className="nw-grid-2">
                <div className="nw-field nw-span-2">
                  <label htmlFor="nw-title">Project title *</label>
                  <input
                    id="nw-title"
                    type="text"
                    placeholder="e.g. Ramadan Shelf Wobbler Display"
                    value={form.title}
                    onChange={(e) => updateField('title', e.target.value)}
                  />
                </div>
                <div className="nw-field">
                  <label htmlFor="nw-brand">Brand *</label>
                  <input
                    id="nw-brand"
                    list="nw-brand-list"
                    type="text"
                    placeholder="Select or type brand"
                    value={form.brand}
                    onChange={(e) => updateField('brand', e.target.value)}
                  />
                </div>
                <div className="nw-field">
                  <label htmlFor="nw-company">Company</label>
                  <input
                    id="nw-company"
                    list="nw-company-list"
                    type="text"
                    placeholder="e.g. Zad Holding"
                    value={form.company}
                    onChange={(e) => updateField('company', e.target.value)}
                  />
                </div>
                <div className="nw-field">
                  <label htmlFor="nw-pack">Size / spec</label>
                  <input
                    id="nw-pack"
                    type="text"
                    placeholder="e.g. A3 portrait, 120×80 cm"
                    value={form.packSize}
                    onChange={(e) => updateField('packSize', e.target.value)}
                  />
                </div>
                <div className="nw-field">
                  <label htmlFor="nw-prodcat">Product line</label>
                  <input
                    id="nw-prodcat"
                    list="nw-prodcat-list"
                    type="text"
                    placeholder="e.g. Retail Display & POSM"
                    value={form.productCategory}
                    onChange={(e) =>
                      updateField('productCategory', e.target.value)
                    }
                  />
                </div>
              </div>
            )}

            <datalist id="nw-brand-list">
              {knownBrands.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            <datalist id="nw-company-list">
              {knownCompanies.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <datalist id="nw-pack-list">
              {PACK_SIZE_PRESETS.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            <datalist id="nw-prodcat-list">
              {PRODUCT_CATEGORY_PRESETS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        )}

        {/* SLIDE 3: OWNER / SUPPLIER & PRIORITY */}
        {step === 2 && (
          <div className="nw-slide">
            <div className="nw-slide-head">
              <h2>
                {isArtwork ? 'Artwork Owner & Timing' : 'Supplier & Timing'}
              </h2>
              <p>
                {isArtwork
                  ? isModifyArtwork
                    ? 'Master Artwork modifications stay 100% internal with Design Studio until approved.'
                    : 'New Master Artwork stays 100% internal with Design Studio until approved.'
                  : isBatch
                    ? 'These settings apply to every SKU in the batch. Override individual items below if needed.'
                    : 'Assign the printing supplier and set your SLA priority.'}
              </p>
            </div>

            {isArtwork ? (
              <div className="nw-group">
                <div className="nw-owner-box">
                  <div className="nw-owner-badge">
                    <span className="nw-label">First-stage owner</span>
                    <strong>{INTERNAL_DESIGN_OWNER} (Internal)</strong>
                    <small>
                      {isModifyArtwork
                        ? 'Updated Master Artwork will stay under Design Studio until reviewed and signed off.'
                        : 'Master Artwork stays internal under Design Studio until reviewed, signed off, and shared.'}
                    </small>
                  </div>
                </div>
              </div>
            ) : isRevisionProof ? (
              <div className="nw-group">
                <div className="nw-label-row">
                  <label htmlFor="nw-supplier" className="nw-label">
                    Printing Supplier *
                  </label>
                </div>
                {!isBatch ? (
                  <>
                    <select
                      id="nw-supplier"
                      required
                      value={activeRevisionSupplierOpt?.supplier || ''}
                      onChange={(e) => {
                        const nextSup = e.target.value
                        const opt = revisionSupplierOptions.find(
                          (o) => key(o.supplier) === key(nextSup),
                        )
                        const preferred =
                          opt?.versions.find((v) => isApprovedStatus(v.status)) ||
                          opt?.versions[0]
                        setForm((prev) => ({
                          ...prev,
                          supplier: nextSup,
                          previousId: preferred?.project.id,
                          touched: [...new Set([...prev.touched, 'supplier'])],
                        }))
                        setRevisionVersionKey(
                          preferred
                            ? `${preferred.project.id}:${preferred.versionNumber}`
                            : '',
                        )
                        setPreviewVersionKey('')
                      }}
                    >
                      {revisionSupplierOptions.map((opt) => {
                        const summaryVer =
                          opt.versions.find((v) => isApprovedStatus(v.status)) ||
                          opt.versions[0]
                        const summary = summaryVer
                          ? `${opt.supplier} · ${formatVersionCode(summaryVer.versionNumber)} ${summaryVer.status}`
                          : opt.supplier
                        return (
                          <option key={opt.supplier} value={opt.supplier}>
                            {summary}
                          </option>
                        )
                      })}
                    </select>
                    <small className="nw-muted-copy">
                      Showing only suppliers with an existing Digital Proof for this SKU.
                    </small>

                    {activeRevisionVersions.length > 0 && (
                      <div className="nw-field">
                        <label htmlFor="nw-revision-version" className="nw-label">
                          Digital Proof version *
                        </label>
                        <select
                          id="nw-revision-version"
                          className="nw-tabular"
                          value={
                            chosenRevisionVersion
                              ? `${chosenRevisionVersion.project.id}:${chosenRevisionVersion.versionNumber}`
                              : ''
                          }
                          onChange={(e) => {
                            const val = e.target.value
                            setRevisionVersionKey(val)
                            setPreviewVersionKey(val)
                            const hit = activeRevisionVersions.find(
                              (v) => `${v.project.id}:${v.versionNumber}` === val,
                            )
                            if (hit) {
                              setForm((prev) => ({
                                ...prev,
                                previousId: hit.project.id,
                              }))
                            }
                          }}
                        >
                          {activeRevisionVersions.map((ver) => (
                            <option
                              key={`${ver.project.id}:${ver.versionNumber}`}
                              value={`${ver.project.id}:${ver.versionNumber}`}
                            >
                              {`${formatVersionCode(ver.versionNumber)} · ${ver.status} · ${date(ver.at)}`}
                            </option>
                          ))}
                        </select>
                        <small className="nw-muted-copy">
                          {activeRevisionSupplierOpt?.supplier}: defaults to latest Approved; includes newest Declined if rejected later.
                        </small>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <select
                      id="nw-supplier"
                      required
                      value={form.supplier}
                      onChange={(e) => updateField('supplier', e.target.value)}
                    >
                      <option value="">Select printing supplier…</option>
                      {batchRevisionSuppliers.map((sup) => (
                        <option key={sup} value={sup}>
                          {sup}
                        </option>
                      ))}
                    </select>
                    <small className="nw-muted-copy">
                      Showing only suppliers with an existing Digital Proof for the selected SKUs.
                    </small>
                  </>
                )}
              </div>
            ) : (
              <div className="nw-group">
                <div className="nw-label-row">
                  <label htmlFor="nw-supplier" className="nw-label">
                    Printing Supplier {requiresSupplier ? '*' : '(optional)'}
                  </label>
                  {sortedSuppliers.length > 0 && (
                    <button
                      type="button"
                      className="nw-inline-link"
                      onClick={() => {
                        setCustomSupplierMode((v) => !v)
                        if (!customSupplierMode) updateField('supplier', '')
                      }}
                    >
                      {customSupplierMode
                        ? 'Choose from directory'
                        : '+ Add new supplier'}
                    </button>
                  )}
                </div>

                {!customSupplierMode && sortedSuppliers.length > 0 ? (
                  <>
                    <select
                      id="nw-supplier"
                      required={requiresSupplier}
                      value={selectedSupplierObj?.name || form.supplier}
                      onChange={(e) => updateField('supplier', e.target.value)}
                    >
                      <option value="">Select printing supplier…</option>
                      {sortedSuppliers.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {selectedSupplierObj &&
                      (selectedSupplierObj.contact ||
                        selectedSupplierObj.email) && (
                        <small className="nw-muted-copy">
                          {[
                            selectedSupplierObj.contact,
                            selectedSupplierObj.email,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      )}
                  </>
                ) : (
                  <div className="nw-grid-2">
                    <div className="nw-field">
                      <input
                        id="nw-supplier"
                        type="text"
                        required={requiresSupplier}
                        placeholder="New printing supplier name"
                        value={form.supplier}
                        onChange={(e) =>
                          updateField('supplier', e.target.value)
                        }
                      />
                    </div>
                    <div className="nw-field">
                      <input
                        type="text"
                        placeholder="Contact name or email (optional)"
                        value={customSupplierNote}
                        onChange={(e) => setCustomSupplierNote(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Smart Version Switch & In Review Blocker on Step 3 (for Digital Proof supplier change / Artwork) */}
            {!isBatch && needsModifyArtworkSwitch && (
              <div className="nw-smart-banner nw-smart-warn" role="alert">
                <div className="nw-smart-copy">
                  <strong>Master Artwork already exists for this SKU</strong>
                  <small className="nw-tabular">
                    {masterRangeSummary}. Switch to Modify Artwork to continue.
                  </small>
                </div>
                <button
                  type="button"
                  className="nw-btn-primary nw-smart-action"
                  onClick={() => handleSwitchToModifyOrRevision('modify_artwork')}
                >
                  Switch to Modify Artwork ({recommendedVersion})
                </button>
              </div>
            )}
            {!isBatch && needsRevisionProofSwitch && (
              <div className="nw-smart-banner nw-smart-warn" role="alert">
                <div className="nw-smart-copy">
                  <strong>Digital Proof already exists for {effectiveSupplier}</strong>
                  <small className="nw-tabular">
                    {proofRangeSummary}. New Digital Proof is blocked for this supplier.
                  </small>
                </div>
                <button
                  type="button"
                  className="nw-btn-primary nw-smart-action"
                  onClick={() => handleSwitchToModifyOrRevision('revision_proof')}
                >
                  Switch to Revision ({recommendedVersion})
                </button>
              </div>
            )}
            {!isBatch && conflict && (
              <div className="nw-smart-banner nw-smart-block" role="alert">
                <div className="nw-smart-copy">
                  <strong>Active workflow is still In Review</strong>
                  <small className="nw-tabular">
                    {conflict.workflow?.referenceCode || conflict.title} must be approved, declined, closed, or cancelled before starting another.
                  </small>
                </div>
                {openProject && (
                  <button
                    type="button"
                    className="nw-btn-secondary nw-smart-action"
                    onClick={() => openProject(conflict)}
                  >
                    Open active workflow
                  </button>
                )}
              </div>
            )}

            {/* Prominent Next Version & Previous Versions Dropdown (ALL Workflows) */}
            {!isBatch && (matched || isLabels) && (
              <div className="nw-version-panel">
                <div className="nw-version-panel-head">
                  <div className="nw-version-stat">
                    <span className="nw-label">Next version</span>
                    <div className="nw-version-inline-edit">
                      <input
                        id="nw-version-top"
                        className="nw-tabular nw-version-badge-input"
                        type="text"
                        aria-label="Next stage version"
                        value={
                          form.touched.includes('stageVersion')
                            ? form.stageVersion
                            : effectiveVersion
                        }
                        onChange={(e) =>
                          updateField('stageVersion', e.target.value)
                        }
                      />
                      <small className="nw-muted-copy nw-tabular">
                        Auto: {recommendedVersion}
                        {selectedPreviewSource
                          ? ` · Based on ${formatVersionCode(selectedPreviewSource.versionNumber)} ${selectedPreviewSource.status}`
                          : ''}
                      </small>
                    </div>
                  </div>
                  {form.touched.includes('stageVersion') &&
                    form.stageVersion !== recommendedVersion && (
                      <button
                        type="button"
                        className="nw-inline-link"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            stageVersion: 'v.1',
                            touched: prev.touched.filter(
                              (t) => t !== 'stageVersion',
                            ),
                          }))
                        }
                      >
                        Reset to {recommendedVersion}
                      </button>
                    )}
                </div>

                {step4PreviousVersions.length > 0 && selectedPreviewSource && (
                  <div className="nw-prev-ver-block">
                    <div className="nw-field">
                      <label htmlFor="nw-step3-prev-ver" className="nw-label">
                        Previous versions ({step4PreviousVersions.length}) · pick base version
                      </label>
                      <select
                        id="nw-step3-prev-ver"
                        className="nw-tabular"
                        value={`${selectedPreviewSource.project.id}:${selectedPreviewSource.versionNumber}`}
                        onChange={(e) => handleSelectBaseVersion(e.target.value)}
                      >
                        {step4PreviousVersions.map((ver) => {
                          const kindLabel =
                            ver.kind === 'artwork'
                              ? 'Master Artwork'
                              : ver.group === 'supplier_dp' &&
                                  ver.label.startsWith('Cromalin')
                                ? 'Cromalin'
                                : ver.group === 'supplier_dp' &&
                                    ver.label.startsWith('Cylinder')
                                  ? 'Cylinder Proof'
                                  : 'Digital Proof'
                          return (
                            <option
                              key={`${ver.project.id}:${ver.versionNumber}`}
                              value={`${ver.project.id}:${ver.versionNumber}`}
                            >
                              {`${kindLabel} ${formatVersionCode(ver.versionNumber)}${ver.supplier ? ` · ${ver.supplier}` : ''} · ${ver.status} · ${date(ver.at)}`}
                            </option>
                          )
                        })}
                      </select>
                    </div>

                    <div className="nw-artwork-preview-card nw-prev-compact">
                      <div className="nw-artwork-preview-media">
                        <Artwork
                          project={selectedPreviewSource.project}
                          proof={selectedPreviewSource.proof}
                          hero={false}
                          zoomable={true}
                        />
                      </div>
                      <div className="nw-artwork-preview-meta">
                        <strong>
                          {selectedPreviewSource.kind === 'artwork'
                            ? `Master Artwork ${formatVersionCode(selectedPreviewSource.versionNumber)}`
                            : selectedPreviewSource.label}
                        </strong>
                        <small className="nw-tabular">
                          {[
                            matched?.sku || 'Library SKU',
                            selectedPreviewSource.status,
                            date(selectedPreviewSource.at),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                        {selectedPreviewSource.link && (
                          <a
                            className="nw-inline-link"
                            href={selectedPreviewSource.link}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open source link ↗
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="nw-group">
              <span className="nw-label">Priority &amp; SLA</span>
              <div className="nw-choice-grid nw-choice-grid-3">
                {PRIORITY_OPTIONS.map((p) => {
                  const selected = form.priority === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      className={`nw-choice-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => selectPriority(p.id)}
                    >
                      <div className="nw-prio-top">
                        <strong>{p.label}</strong>
                        <span className="nw-tabular">{p.hours}</span>
                      </div>
                      <small>{p.desc}</small>
                    </button>
                  )
                })}
              </div>
              <small className="nw-muted-copy nw-tabular">
                Target deadline (Qatar AST): {dueDisplay}
              </small>
            </div>

            {/* Timing: Live vs Past / Custom date & time */}
            <div className="nw-group">
              <span className="nw-label">Received timing (Qatar)</span>
              <div className="nw-subtoggle nw-subtoggle-inline">
                <button
                  type="button"
                  aria-pressed={!form.historical}
                  onClick={() => {
                    const freshNow = dateInput(Date.now() - 60_000)
                    setError('')
                    setForm((prev) => {
                      const next: DraftState = {
                        ...prev,
                        historical: false,
                        receivedAt: freshNow,
                        reviewAt: freshNow,
                        deadlineAt: dateInput(
                          Date.now() + prioritySlaHours(prev.priority) * hour,
                        ),
                      }
                      if (prev.batch) {
                        next.batch = { ...prev.batch, shared: sharedFromForm(next) }
                      }
                      return next
                    })
                  }}
                >
                  Live (Now)
                </button>
                <button
                  type="button"
                  aria-pressed={!!form.historical}
                  onClick={() => {
                    setError('')
                    setForm((prev) => {
                      const next: DraftState = {
                        ...prev,
                        historical: true,
                        reviewAt: prev.reviewAt || prev.receivedAt,
                      }
                      if (prev.batch) {
                        next.batch = { ...prev.batch, shared: sharedFromForm(next) }
                      }
                      return next
                    })
                  }}
                >
                  Past / Custom date
                </button>
              </div>

              {form.historical && (
                <div className="nw-grid-2">
                  <div className="nw-field">
                    <label htmlFor="nw-received-date">Received date</label>
                    <input
                      id="nw-received-date"
                      className="nw-tabular"
                      type="date"
                      max={dateInput(Date.now()).slice(0, 10)}
                      value={form.receivedAt.slice(0, 10)}
                      onChange={(e) => {
                        const d = e.target.value
                        if (!d) return
                        const t = form.receivedAt.slice(11, 16) || '10:00'
                        const nextReceived = `${d}T${t}:00`
                        const recMs = Date.parse(nextReceived + '+03:00')
                        setError('')
                        setForm((prev) => {
                          const next: DraftState = {
                            ...prev,
                            receivedAt: nextReceived,
                            reviewAt: prev.touched.includes('reviewAt')
                              ? prev.reviewAt
                              : nextReceived,
                            deadlineAt:
                              !prev.touched.includes('deadlineAt') &&
                              Number.isFinite(recMs)
                                ? dateInput(
                                    recMs +
                                      prioritySlaHours(prev.priority) * hour,
                                  )
                                : prev.deadlineAt,
                            touched: [
                              ...new Set([...prev.touched, 'receivedAt']),
                            ],
                          }
                          if (prev.batch) {
                            next.batch = {
                              ...prev.batch,
                              shared: sharedFromForm(next),
                            }
                          }
                          return next
                        })
                      }}
                    />
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-received-time">Time (Qatar)</label>
                    <input
                      id="nw-received-time"
                      className="nw-tabular"
                      type="time"
                      value={form.receivedAt.slice(11, 16)}
                      onChange={(e) => {
                        const t = e.target.value || '10:00'
                        const d =
                          form.receivedAt.slice(0, 10) ||
                          dateInput(Date.now()).slice(0, 10)
                        const nextReceived = `${d}T${t}:00`
                        const recMs = Date.parse(nextReceived + '+03:00')
                        setError('')
                        setForm((prev) => {
                          const next: DraftState = {
                            ...prev,
                            receivedAt: nextReceived,
                            reviewAt: prev.touched.includes('reviewAt')
                              ? prev.reviewAt
                              : nextReceived,
                            deadlineAt:
                              !prev.touched.includes('deadlineAt') &&
                              Number.isFinite(recMs)
                                ? dateInput(
                                    recMs +
                                      prioritySlaHours(prev.priority) * hour,
                                  )
                                : prev.deadlineAt,
                            touched: [
                              ...new Set([...prev.touched, 'receivedAt']),
                            ],
                          }
                          if (prev.batch) {
                            next.batch = {
                              ...prev.batch,
                              shared: sharedFromForm(next),
                            }
                          }
                          return next
                        })
                      }}
                    />
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-deadline-date">Deadline date</label>
                    <input
                      id="nw-deadline-date"
                      className="nw-tabular"
                      type="date"
                      value={form.deadlineAt.slice(0, 10)}
                      onChange={(e) => {
                        const d = e.target.value
                        if (!d) return
                        const t = form.deadlineAt.slice(11, 16) || '18:00'
                        updateField('deadlineAt', `${d}T${t}:00`)
                      }}
                    />
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-deadline-time">Deadline time</label>
                    <input
                      id="nw-deadline-time"
                      className="nw-tabular"
                      type="time"
                      value={form.deadlineAt.slice(11, 16)}
                      onChange={(e) => {
                        const t = e.target.value || '18:00'
                        const d =
                          form.deadlineAt.slice(0, 10) ||
                          dateInput(Date.now() + 2 * day).slice(0, 10)
                        updateField('deadlineAt', `${d}T${t}:00`)
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Quiet collapsible version & deliverables */}
            <details className="nw-disclosure">
              <summary>
                <span>Stage version &amp; deliverables</span>
                <ChevronDown size={15} />
              </summary>
              <div className="nw-disclosure-body">
                <div className="nw-grid-2">
                  {form.historical && !awaitingDesign && !awaitingSupplier && (
                    <>
                      <div className="nw-field">
                        <label htmlFor="nw-review-date">
                          Review requested date
                        </label>
                        <input
                          id="nw-review-date"
                          className="nw-tabular"
                          type="date"
                          max={dateInput(Date.now()).slice(0, 10)}
                          value={(form.reviewAt || form.receivedAt).slice(0, 10)}
                          onChange={(e) => {
                            const d = e.target.value
                            if (!d) return
                            const base = form.reviewAt || form.receivedAt
                            const t = base.slice(11, 16) || '10:00'
                            updateField('reviewAt', `${d}T${t}:00`)
                          }}
                        />
                      </div>
                      <div className="nw-field">
                        <label htmlFor="nw-review-time">
                          Review time (Qatar)
                        </label>
                        <input
                          id="nw-review-time"
                          className="nw-tabular"
                          type="time"
                          value={(form.reviewAt || form.receivedAt).slice(
                            11,
                            16,
                          )}
                          onChange={(e) => {
                            const t = e.target.value || '10:00'
                            const base = form.reviewAt || form.receivedAt
                            const d = base.slice(0, 10)
                            updateField('reviewAt', `${d}T${t}:00`)
                          }}
                        />
                      </div>
                    </>
                  )}
                  {!isBatch && (
                    <div className="nw-field">
                      <label htmlFor="nw-version">
                        Stage version (recommended {recommendedVersion})
                      </label>
                      <input
                        id="nw-version"
                        className="nw-tabular"
                        type="text"
                        value={
                          form.touched.includes('stageVersion')
                            ? form.stageVersion
                            : effectiveVersion
                        }
                        onChange={(e) =>
                          updateField('stageVersion', e.target.value)
                        }
                      />
                    </div>
                  )}
                  {!isBatch && (
                    <div className="nw-field nw-span-2">
                      <label htmlFor="nw-deliverables">Deliverables</label>
                      <input
                        id="nw-deliverables"
                        type="text"
                        placeholder="e.g. Front & back label, Carton dieline"
                        value={form.deliverables}
                        onChange={(e) =>
                          updateField('deliverables', e.target.value)
                        }
                      />
                    </div>
                  )}
                </div>
              </div>
            </details>

            {/* Optional per-SKU overrides when batching */}
            {isBatch && form.batch && (
              <details className="nw-disclosure">
                <summary>
                  <span>Customize per SKU ({form.batch.rows.length} items)</span>
                  <ChevronDown size={15} />
                </summary>
                <div className="nw-disclosure-body">
                  <ul className="nw-rows">
                    {form.batch.rows.map((row) => (
                      <li key={row.id} className="nw-override-row">
                        <div className="nw-row-main">
                          <strong>{row.title}</strong>
                          <small>{row.sku || 'Code pending'}</small>
                        </div>
                        <div className="nw-override-controls">
                          {!isArtwork && (
                            <select
                              aria-label={`Supplier for ${row.title}`}
                              value={row.override.supplier ?? ''}
                              onChange={(e) =>
                                updateBatchOverride(row.id, {
                                  supplier: e.target.value || undefined,
                                })
                              }
                            >
                              <option value="">
                                Default ({effectiveSupplier || 'Select supplier'})
                              </option>
                              {sortedSuppliers.map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <select
                            aria-label={`Priority for ${row.title}`}
                            value={row.override.priority ?? ''}
                            onChange={(e) =>
                              updateBatchOverride(row.id, {
                                priority:
                                  (e.target.value as PriorityLevel) ||
                                  undefined,
                              })
                            }
                          >
                            <option value="">Default ({form.priority})</option>
                            <option value="Normal">Normal</option>
                            <option value="High">High</option>
                            <option value="Urgent">Urgent</option>
                          </select>
                          <input
                            type="text"
                            className="nw-tabular nw-ver-input"
                            aria-label={`Version for ${row.title}`}
                            placeholder="Auto"
                            value={row.version || ''}
                            onChange={(e) =>
                              updateBatchRow(row.id, {
                                version: e.target.value || undefined,
                              })
                            }
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            )}
          </div>
        )}

        {/* SLIDE 4: BRIEF / LATEST ARTWORK PREVIEW / PROOF UPLOAD */}
        {step === 3 && (
          <div className="nw-slide">
            <div className="nw-slide-head">
              <h2>
                {isNewArtwork
                  ? 'Brief & Instructions'
                  : isModifyArtwork
                    ? 'Latest Artwork & Brief'
                    : isRevisionProof
                      ? 'Revised Digital Proof & Brief'
                      : 'Files, Links & Brief'}
              </h2>
              <p>
                {isNewArtwork
                  ? 'Describe the artwork requirements for Design Studio. No file attachment or link is needed.'
                  : isModifyArtwork
                    ? 'Review the latest Master Artwork version below and enter your mandatory modification brief.'
                    : isRevisionProof
                      ? 'Attach the new revised Digital Proof file or paste a secure HTTPS proof link.'
                      : 'Attach supplier proof PDFs/images or provide a secure HTTPS proof link.'}
              </p>
            </div>

            {/* MODIFY ARTWORK: Latest Master Artwork Preview (single or expandable multi-SKU batch) */}
            {isModifyArtwork && (
              <div className="nw-group">
                <span className="nw-label">
                  {isBatch
                    ? `Latest Master Artwork Previews (${selectedSources.length} SKUs)`
                    : 'Latest Master Artwork Version'}
                </span>
                {!isBatch ? (
                  (() => {
                    const item = selectedSources[0]
                    const src = item?.source
                    if (!src) {
                      return (
                        <div className="nw-no-match">
                          <span>
                            No Master Artwork found in the Library for this SKU.
                          </span>
                        </div>
                      )
                    }
                    return (
                      <div className="nw-artwork-preview-card">
                        <div className="nw-artwork-preview-media">
                          <Artwork
                            project={src.project}
                            proof={src.proof}
                            hero={false}
                            zoomable={true}
                          />
                        </div>
                        <div className="nw-artwork-preview-meta">
                          <strong>{src.project.title}</strong>
                          {step4PreviousVersions.length > 0 && (
                            <div className="nw-field">
                              <label htmlFor="nw-step4-art-ver" className="nw-label">
                                Previous version preview
                              </label>
                              <select
                                id="nw-step4-art-ver"
                                className="nw-tabular"
                                value={`${src.project.id}:${src.versionNumber}`}
                                onChange={(e) => handleSelectBaseVersion(e.target.value)}
                              >
                                {step4PreviousVersions.map((ver) => (
                                  <option
                                    key={`${ver.project.id}:${ver.versionNumber}`}
                                    value={`${ver.project.id}:${ver.versionNumber}`}
                                  >
                                    {`${formatVersionCode(ver.versionNumber)} · ${ver.status} · ${date(ver.at)}`}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          <small className="nw-tabular">
                            {[
                              item.entry.sku || 'Library SKU',
                              `Master Artwork ${formatVersionCode(src.versionNumber)}`,
                              src.status,
                              date(src.at),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                          {src.link && (
                            <a
                              className="nw-inline-link"
                              href={src.link}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open source proof link ↗
                            </a>
                          )}
                          <small className="nw-muted-copy">
                            Click preview thumbnail to zoom. Design Studio will see
                            this version alongside your brief before uploading the
                            update.
                          </small>
                        </div>
                      </div>
                    )
                  })()
                ) : (
                  <div className="nw-batch-preview-list">
                    {selectedSources.map(({ entry, source }, idx) => (
                      <details
                        key={entry.id}
                        className="nw-disclosure"
                        open={idx === 0}
                      >
                        <summary>
                          <span className="nw-tabular">
                            {entry.sku ? `${entry.sku} · ` : ''}
                            {entry.title}
                            {source ? ` · v.${source.versionNumber}` : ' · Missing Master Artwork'}
                          </span>
                          <ChevronDown size={15} />
                        </summary>
                        <div className="nw-disclosure-body">
                          {source ? (
                            <div className="nw-artwork-preview-card">
                              <div className="nw-artwork-preview-media">
                                <Artwork
                                  project={source.project}
                                  proof={source.proof}
                                  hero={false}
                                  zoomable={true}
                                />
                              </div>
                              <div className="nw-artwork-preview-meta">
                                <strong>{source.project.title}</strong>
                                <small className="nw-tabular">
                                  {[
                                    entry.sku || 'Library SKU',
                                    `Master Artwork v.${source.versionNumber}`,
                                    source.status,
                                    date(source.at),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </small>
                                {source.link && (
                                  <a
                                    className="nw-inline-link"
                                    href={source.link}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Open source proof link ↗
                                  </a>
                                )}
                              </div>
                            </div>
                          ) : (
                            <p className="nw-inline-alert" role="alert">
                              <AlertCircle size={14} />
                              <span>
                                No Master Artwork available for this SKU. Remove it
                                in Step 2 to continue.
                              </span>
                            </p>
                          )}
                        </div>
                      </details>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* REVISION, NEW DIGITAL PROOF & LATER PROOFS: Previous Versions Preview Dropdown */}
            {!isArtwork &&
              selectedSources.some((s) => s.source) && (
                <div className="nw-group">
                  <div className="nw-label-row">
                    <span className="nw-label">
                      {isRevisionProof
                        ? 'Linked Digital Proof Reference'
                        : 'Previous Versions Preview'}
                    </span>
                  </div>
                  {!isBatch && step4PreviousVersions.length > 0 && selectedPreviewSource && (
                    <div className="nw-field">
                      <label htmlFor="nw-step4-dp-ver" className="nw-label">
                        {isRevisionProof
                          ? `Previous version preview (${activeRevisionSupplierOpt?.supplier || selectedPreviewSource.supplier})`
                          : 'Previous approved Master Artwork'}
                      </label>
                      <select
                        id="nw-step4-dp-ver"
                        className="nw-tabular"
                        value={`${selectedPreviewSource.project.id}:${selectedPreviewSource.versionNumber}`}
                        onChange={(e) => handleSelectBaseVersion(e.target.value)}
                      >
                        {isRevisionProof ? (
                          <>
                            {step4PreviousVersions.some(
                              (v) => v.kind === 'digital_proof',
                            ) && (
                              <optgroup
                                label={`Digital Proof · ${activeRevisionSupplierOpt?.supplier || 'Supplier'}`}
                              >
                                {step4PreviousVersions
                                  .filter((v) => v.kind === 'digital_proof')
                                  .map((ver) => (
                                    <option
                                      key={`${ver.project.id}:${ver.versionNumber}`}
                                      value={`${ver.project.id}:${ver.versionNumber}`}
                                    >
                                      {`${formatVersionCode(ver.versionNumber)} · ${ver.status} · ${date(ver.at)}`}
                                    </option>
                                  ))}
                              </optgroup>
                            )}
                            {step4PreviousVersions.some(
                              (v) => v.kind === 'artwork',
                            ) && (
                              <optgroup label="Master Artwork">
                                {step4PreviousVersions
                                  .filter((v) => v.kind === 'artwork')
                                  .map((ver) => (
                                    <option
                                      key={`${ver.project.id}:${ver.versionNumber}`}
                                      value={`${ver.project.id}:${ver.versionNumber}`}
                                    >
                                      {`${formatVersionCode(ver.versionNumber)} · ${ver.status} · ${date(ver.at)}`}
                                    </option>
                                  ))}
                              </optgroup>
                            )}
                          </>
                        ) : (
                          step4PreviousVersions.map((ver) => (
                            <option
                              key={`${ver.project.id}:${ver.versionNumber}`}
                              value={`${ver.project.id}:${ver.versionNumber}`}
                            >
                              {`${ver.kind === 'artwork' ? 'Master Artwork' : 'Digital Proof'} ${formatVersionCode(ver.versionNumber)}${ver.supplier ? ` · ${ver.supplier}` : ''} · ${ver.status} · ${date(ver.at)}`}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                  <div className="nw-ref-strip">
                    {selectedSources.map(({ entry, source }) =>
                      source ? (
                        <div key={entry.id} className="nw-ref-item">
                          <div className="nw-ref-thumb">
                            <Artwork
                              project={source.project}
                              proof={source.proof}
                              hero={false}
                              zoomable={true}
                            />
                          </div>
                          <div className="nw-row-main">
                            <strong>{entry.title}</strong>
                            <small className="nw-tabular">
                              {[entry.sku, source.label].filter(Boolean).join(' · ')}
                            </small>
                          </div>
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>
              )}

            {/* NON-ARTWORK PROOFS: Upload dropzone & HTTPS proof link */}
            {!isArtwork && (
              <>
                <div className="nw-group">
                  <div
                    className={`nw-drop ${dragActive ? 'is-drag' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setDragActive(true)
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={mediaTypes.join(',')}
                      onChange={(e) => {
                        acceptFiles(e.target.files)
                        e.target.value = ''
                      }}
                    />
                    <Upload size={20} strokeWidth={1.6} />
                    <div>
                      <strong>
                        {isRevisionProof
                          ? 'Drop new revised Digital Proof file here'
                          : 'Drop proof files here'}
                      </strong>
                      <small>
                        PNG, JPG or PDF · max 5 MB each, 8 MB total
                        {media.length
                          ? ` · ${media.length} selected (${formatBytes(totalMediaBytes)})`
                          : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="nw-btn-secondary"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Browse files
                    </button>
                  </div>
                  {fileError && (
                    <p className="nw-inline-alert" role="alert">
                      <AlertCircle size={14} />
                      <span>{fileError}</span>
                    </p>
                  )}
                </div>

                {/* Attached files list (with 1-tap SKU mapping in batch mode) */}
                {media.length > 0 && (
                  <div className="nw-group">
                    <span className="nw-label">
                      Attached files ({media.length})
                    </span>
                    <ul className="nw-rows">
                      {media.map((f) => {
                        const fk = fileKey(f)
                        const assignedRow =
                          isBatch && form.batch
                            ? form.batch.rows.find((r) => r.files.includes(fk))
                            : undefined
                        return (
                          <li key={fk} className="nw-media-row">
                            <AttachmentThumb file={f} />
                            <div className="nw-row-main">
                              <strong>{f.name}</strong>
                              <small className="nw-tabular">
                                {formatBytes(f.size)}
                              </small>
                            </div>
                            {isBatch && form.batch && (
                              <select
                                className="nw-file-map"
                                aria-label={`Assign ${f.name} to SKU`}
                                value={assignedRow?.id || ''}
                                onChange={(e) =>
                                  assignFileToRow(fk, e.target.value)
                                }
                              >
                                <option value="">Assign to SKU…</option>
                                {form.batch.rows.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.sku ? `${r.sku} · ${r.title}` : r.title}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              className="nw-icon-close"
                              aria-label={`Remove ${f.name}`}
                              onClick={() => removeFile(f)}
                            >
                              <X size={15} />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {/* Single-SKU or Batch link controls */}
                {!isBatch ? (
                  <div className="nw-group">
                    <label htmlFor="nw-proof-link" className="nw-label">
                      {isRevisionProof
                        ? 'Revised Digital Proof link (or upload file above) *'
                        : 'External proof link (optional)'}
                    </label>
                    <div className="nw-search-wrap">
                      <Link2 size={15} className="nw-search-icon" aria-hidden="true" />
                      <input
                        id="nw-proof-link"
                        type="url"
                        placeholder="https://drive.google.com/..."
                        value={form.attachmentLink}
                        onChange={(e) =>
                          updateField('attachmentLink', e.target.value)
                        }
                      />
                    </div>
                  </div>
                ) : (
                  form.batch && (
                    <div className="nw-group">
                      <span className="nw-label">SKU proof assignment</span>
                      <ul className="nw-rows">
                        {form.batch.rows.map((r) => {
                          const hasMappedFile = r.files.length > 0
                          return (
                            <li key={r.id} className="nw-batch-proof-row">
                              <div className="nw-row-main">
                                <strong>{r.title}</strong>
                                <small>
                                  {[
                                    r.sku || 'Code pending',
                                    hasMappedFile
                                      ? `${r.files.length} file${r.files.length === 1 ? '' : 's'} matched`
                                      : r.link
                                        ? 'Link attached'
                                        : isRevisionProof
                                          ? 'Requires revised file or https:// link'
                                          : 'Awaiting supplier upload',
                                  ].join(' · ')}
                                </small>
                              </div>
                              <div className="nw-batch-proof-controls">
                                <input
                                  type="url"
                                  placeholder="https:// proof link"
                                  aria-label={`Proof link for ${r.title}`}
                                  value={r.link}
                                  onChange={(e) =>
                                    updateBatchRow(r.id, { link: e.target.value })
                                  }
                                />
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                )}
              </>
            )}

            <div className="nw-group">
              <label htmlFor="nw-remarks" className="nw-label">
                Brief &amp; instructions {isModifyArtwork ? '*' : '(optional)'}
              </label>
              <textarea
                id="nw-remarks"
                rows={4}
                required={isModifyArtwork}
                placeholder={
                  isModifyArtwork
                    ? 'Specify exact copy edits, nutrition table updates, barcode changes, or layout adjustments…'
                    : 'Pantone references, nutrition claims, pack dimensions, or design instructions…'
                }
                value={form.remarks}
                onChange={(e) => updateField('remarks', e.target.value)}
              />
            </div>
          </div>
        )}

        {/* SLIDE 5: REVIEW GATES & LAUNCH */}
        {step === 4 && (
          <div className="nw-slide">
            <div className="nw-slide-head">
              <h2>Review Gates &amp; Launch</h2>
              <p>
                {awaitingDesign
                  ? `Routes to Design Studio (${form.approvers.Design?.userName || 'Nazir Abbas'}) first, then fans out to selected departments.`
                  : awaitingSupplier ? 'Awaiting supplier proof. Upload it in Project Details to begin review.'
                  : `Starts parallel review immediately across ${form.selectedDepts.length} selected department${form.selectedDepts.length === 1 ? '' : 's'}.`}
              </p>
            </div>

            <div className="nw-group">
              <span className="nw-label">
                {awaitingDesign
                  ? 'Review departments (after Design upload)'
                  : awaitingSupplier ? 'Review departments (after proof upload)' : 'Parallel review departments'}
              </span>
              <div className="nw-dept-grid">
                {REVIEWABLE_DEPTS.map((dept) => {
                  const active = form.selectedDepts.includes(dept)
                  return (
                    <button
                      key={dept}
                      type="button"
                      aria-pressed={active}
                      className={`nw-dept-btn ${active ? 'is-selected' : ''}`}
                      onClick={() => toggleDept(dept)}
                    >
                      <strong>{dept}</strong>
                      <small>{form.approvers[dept]?.userName || 'Unassigned'}</small>
                    </button>
                  )
                })}
              </div>

              <details className="nw-disclosure nw-disclosure-compact">
                <summary>
                  <span>Edit assigned reviewers ({reviewers.length})</span>
                  <ChevronDown size={15} />
                </summary>
                <div className="nw-disclosure-body nw-grid-2">
                  {reviewers.map((owner) => (
                    <div className="nw-field" key={owner}>
                      <label htmlFor={`nw-rev-${owner}`}>{owner}</label>
                      <input
                        id={`nw-rev-${owner}`}
                        type="text"
                        value={form.approvers[owner]?.userName || ''}
                        onChange={(e) =>
                          updateField('approvers', {
                            ...form.approvers,
                            [owner]: {
                              ...(form.approvers[owner] ||
                                DEFAULT_APPROVERS[owner]),
                              userName: e.target.value,
                            },
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              </details>
            </div>

            {/* Clean receipt / summary */}
            <div className="nw-receipt">
              <div className="nw-receipt-head">
                <strong>
                  {isBatch
                    ? `Batch Summary · ${selectedEntries.length} SKUs`
                    : form.title.trim() || 'Workflow Summary'}
                </strong>
                <span className="nw-tabular">
                  {isBatch && form.batch ? form.batch.id : effectiveVersion}
                </span>
              </div>

              {!isBatch ? (
                <>
                  <dl className="nw-facts">
                    <div>
                      <dt>Channel</dt>
                      <dd>{form.artworkChannel}</dd>
                    </div>
                    <div>
                      <dt>Type</dt>
                      <dd>
                        {activeType.label}
                        {form.workflowType === 'artwork'
                          ? ` · ${form.artworkSubtype}`
                          : form.workflowType === 'digital_proof'
                            ? ` · ${form.proofSubtype}`
                            : ''}
                      </dd>
                    </div>
                    {isLabels && (
                      <div>
                        <dt>SKU</dt>
                        <dd className="nw-tabular">
                          {matched
                            ? productLabel(matched)
                            : pending
                              ? 'Code pending (assign later)'
                              : `${form.sku} · New`}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Brand / Pack</dt>
                      <dd>
                        {[form.brand, form.packSize, form.company]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>{isArtwork ? 'First-stage Owner' : 'Supplier'}</dt>
                      <dd>
                        {isArtwork
                          ? `${INTERNAL_DESIGN_OWNER} (Internal)`
                          : form.supplier.trim() || 'Not assigned'}
                      </dd>
                    </div>
                    <div>
                      <dt>Priority &amp; Due</dt>
                      <dd className="nw-tabular">
                        {form.priority} · {dueDisplay} AST
                      </dd>
                    </div>
                    <div>
                      <dt>Version</dt>
                      <dd className="nw-tabular">
                        {effectiveVersion}
                        {selectedPreviewSource
                          ? ` · Based on ${formatVersionCode(selectedPreviewSource.versionNumber)} (${selectedPreviewSource.status})`
                          : ''}
                      </dd>
                    </div>
                    <div>
                      <dt>{isArtwork ? 'Routing' : 'Attachments'}</dt>
                      <dd>
                        {isArtwork
                          ? isModifyArtwork && selectedSources[0]?.source
                            ? `Design Studio · Based on Master Artwork ${formatVersionCode(selectedSources[0].source.versionNumber)}`
                            : 'Internal Brief → Design Studio'
                          : media.length
                            ? media.map((f) => f.name).join(', ')
                            : form.attachmentLink.trim() || 'None'}
                      </dd>
                    </div>
                    {form.remarks.trim() && (
                      <div className="nw-fact-full">
                        <dt>Brief</dt>
                        <dd>{form.remarks.trim()}</dd>
                      </div>
                    )}
                  </dl>

                  {needsModifyArtworkSwitch && (
                    <div className="nw-smart-banner nw-smart-warn" role="alert">
                      <div className="nw-smart-copy">
                        <strong>Master Artwork already exists for this SKU</strong>
                        <small className="nw-tabular">
                          {masterRangeSummary}. Switch to Modify Artwork before launching.
                        </small>
                      </div>
                      <button
                        type="button"
                        className="nw-btn-primary nw-smart-action"
                        onClick={() => handleSwitchToModifyOrRevision('modify_artwork')}
                      >
                        Switch to Modify ({recommendedVersion})
                      </button>
                    </div>
                  )}
                  {needsRevisionProofSwitch && (
                    <div className="nw-smart-banner nw-smart-warn" role="alert">
                      <div className="nw-smart-copy">
                        <strong>Digital Proof already exists for {effectiveSupplier}</strong>
                        <small className="nw-tabular">
                          {proofRangeSummary}. Switch to Revision before launching.
                        </small>
                      </div>
                      <button
                        type="button"
                        className="nw-btn-primary nw-smart-action"
                        onClick={() => handleSwitchToModifyOrRevision('revision_proof')}
                      >
                        Switch to Revision ({recommendedVersion})
                      </button>
                    </div>
                  )}
                  {conflict && (
                    <div className="nw-smart-banner nw-smart-block" role="alert">
                      <div className="nw-smart-copy">
                        <strong>Active workflow is still In Review</strong>
                        <small className="nw-tabular">
                          {conflict.workflow?.referenceCode || conflict.title} must be approved, declined, closed, or cancelled before starting another.
                        </small>
                      </div>
                      {openProject && (
                        <button
                          type="button"
                          className="nw-btn-secondary nw-smart-action"
                          onClick={() => openProject(conflict)}
                        >
                          Open active workflow
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                batchReport && (
                  <>
                    <ul className="nw-rows nw-receipt-rows">
                      {batchReport.rows.map(({ r, s, conflict: rc, version, issue }) => {
                        const visibleIssues = issue
                        return (
                          <li key={r.id} className="nw-receipt-row">
                            <div className="nw-row-main">
                              <strong>{r.title}</strong>
                              <small className="nw-tabular">
                                {[
                                  r.mode === 'pending'
                                    ? 'Code pending'
                                    : r.sku || '—',
                                  s.workflowType === 'artwork'
                                    ? `${INTERNAL_DESIGN_OWNER} (Internal)`
                                    : s.supplier || 'No supplier',
                                  s.priority,
                                  version,
                                  s.workflowType === 'artwork'
                                    ? 'Design Studio'
                                    : r.files.length
                                      ? `${r.files.length} file${r.files.length === 1 ? '' : 's'}`
                                      : r.link
                                        ? 'Proof link'
                                        : 'Awaiting upload',
                                ].join(' · ')}
                              </small>
                              {visibleIssues.length > 0 && (
                                <small className="nw-bad-text">
                                  {visibleIssues.join(' · ')}
                                </small>
                              )}
                              {rc && (
                                <label className="nw-check-inline nw-warn-text">
                                  <input
                                    type="checkbox"
                                    checked={r.confirm === rc.id}
                                    onChange={(e) =>
                                      updateBatchRow(r.id, {
                                        confirm: e.target.checked
                                          ? rc.id
                                          : undefined,
                                      })
                                    }
                                  />
                                  <span>
                                    Active {rc.workflow?.referenceCode} — launch
                                    independently
                                  </span>
                                </label>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                    <label className="bt-bottom nw-check-row">
                      <input
                        type="checkbox"
                        checked={batchConfirmed}
                        onChange={(e) => setBatchConfirmed(e.target.checked)}
                      />
                      <span>
                        Confirm launching {batchReport.rows.length} independent
                        workflows atomically under {form.batch?.id}
                      </span>
                    </label>
                  </>
                )
              )}
            </div>
          </div>
        )}

        {/* Inline slide error */}
        {error && (
          <p className="nw-error" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </p>
        )}

        {/* Natural unpinned bottom action row */}
        <footer className="nw-footer">
          <button
            type="button"
            className="nw-btn-secondary"
            disabled={busy}
            onClick={() => (step === 0 ? back() : move(step - 1))}
          >
            <ArrowLeft size={15} />
            <span>{step === 0 ? 'Cancel' : 'Back'}</span>
          </button>

          {step < STEP_LABELS.length - 1 ? (
            <button
              type="button"
              className="nw-btn-primary"
              onClick={handleNext}
            >
              <span>Continue</span>
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="submit"
              className="nw-btn-primary"
              disabled={
                busy ||
                (isBatch
                  ? !batchReady || !batchConfirmed
                  : Boolean(
                      conflict ||
                        needsModifyArtworkSwitch ||
                        needsRevisionProofSwitch,
                    ))
              }
            >
              <span>
                {busy
                  ? 'Launching…'
                  : isBatch
                    ? `Launch ${selectedEntries.length} workflows`
                    : 'Launch workflow'}
              </span>
              {!busy && <Check size={15} strokeWidth={2.5} />}
            </button>
          )}
        </footer>
      </section>
    </form>
  )
}
