import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from 'react'
import { motion } from 'motion/react'
import {
  ChevronLeft,
  ChevronDown,
  X,
  Upload,
  FileCheck2,
  Link2,
  Layers,
  Tag,
  Presentation,
  Ellipsis,
  Palette,
  FileText,
  Droplets,
  Cylinder,
  Check,
  Clock3,
  ArrowRight,
  RotateCcw,
  Zap,
  SlidersHorizontal,
  Sparkles,
  Pencil,
  Trash2,
} from 'lucide-react'
import {
  hour,
  type ApproverInfo,
  type Category,
  type Command,
  type Owner,
  type PriorityLevel,
  type Project,
  type WorkflowType,
} from './domain'
import { date, dateInput } from './metrics'
import { attachment } from './Forms'

export type ComboOption = {
  value: string
  label?: string
  meta?: string
}

const DRAFT_KEY = 'artflow_new_workflow_draft_v1'

const workflowOptions: {
  id: WorkflowType
  title: string
  subtitle: string
  routeHint: string
  Icon: typeof Palette
}[] = [
  {
    id: 'artwork',
    title: 'Artwork',
    subtitle: 'Master packaging creation or structural modification',
    routeHint: 'Routes directly to Design Studio (Nazir Abbas) for v.1',
    Icon: Palette,
  },
  {
    id: 'digital_proof',
    title: 'Digital Proof',
    subtitle: 'Supplier-submitted PDF or render for pre-press check',
    routeHint: 'Starts immediately in parallel stakeholder review',
    Icon: FileText,
  },
  {
    id: 'cromalin',
    title: 'Cromalin Proof',
    subtitle: 'Hard-copy color calibration against brand pantones',
    routeHint: 'Starts immediately in parallel stakeholder review',
    Icon: Droplets,
  },
  {
    id: 'cylinder_proof',
    title: 'Cylinder Proof',
    subtitle: 'Gravure cylinder engraving, dieline & mechanical check',
    routeHint: 'Starts immediately in parallel stakeholder review',
    Icon: Cylinder,
  },
]

const channelOptions: {
  label: string
  category: Category
  desc: string
  Icon: typeof Tag
}[] = [
  {
    label: 'Packaging & Labels',
    category: 'Labels',
    desc: 'Bottles, pouches, cartons, labels',
    Icon: Tag,
  },
  {
    label: 'P.O.S.M',
    category: 'POSM',
    desc: 'Displays, wobblers, shelf strips',
    Icon: Presentation,
  },
  {
    label: 'Branding',
    category: 'Branding',
    desc: 'Guidelines, fleet livery, uniforms',
    Icon: Layers,
  },
  {
    label: 'Miscellaneous',
    category: 'Misc',
    desc: 'Holograms, tamper seals, tags',
    Icon: Ellipsis,
  },
]

const quickTemplates: {
  id: string
  title: string
  detail: string
  workflowType: WorkflowType
  artworkSubtype?: 'New' | 'Modify'
  proofSubtype?: 'New' | 'Revision'
  artworkChannel: string
  priority: PriorityLevel
  stageVersion: string
  depts: Owner[]
}[] = [
  {
    id: 'new_pack',
    title: 'New Packaging Artwork',
    detail: 'Design Studio · Labels · 48h Normal',
    workflowType: 'artwork',
    artworkSubtype: 'New',
    artworkChannel: 'Packaging & Labels',
    priority: 'Normal',
    stageVersion: 'v.1',
    depts: ['Quality', 'Arabic', 'Production', 'Marketing'],
  },
  {
    id: 'proof_rev',
    title: 'Supplier Proof Revision',
    detail: 'Digital Proof · High 24h · v.2',
    workflowType: 'digital_proof',
    proofSubtype: 'Revision',
    artworkChannel: 'Packaging & Labels',
    priority: 'High',
    stageVersion: 'v.2',
    depts: ['Quality', 'Arabic', 'Production', 'Marketing'],
  },
  {
    id: 'urgent_posm',
    title: 'Urgent POSM Rollout',
    detail: 'P.O.S.M · 12h Urgent SLA',
    workflowType: 'artwork',
    artworkSubtype: 'New',
    artworkChannel: 'P.O.S.M',
    priority: 'Urgent',
    stageVersion: 'v.1',
    depts: ['Production', 'Marketing'],
  },
]

const companyPresets = ['Zad Holding', 'QFM', 'QBake', 'Dandy', 'Al-Maha']

const companyBrandMap: Record<string, string[]> = {
  'Zad Holding': ['AL RAI', 'ZAIN', 'Zad'],
  QFM: ['QFM', 'Al Maha', 'Zad Gold'],
  QBake: ['QBake', 'QBake Brioche', 'QBake Artisanal'],
  Dandy: ['Dandy', 'Dandy Fresh', 'Dandy Gold'],
  'Al-Maha': ['Al-Maha', 'Al-Maha Dairy'],
}

const defaultProductCategories = [
  'Cooking Oil',
  'Flour & Grains',
  'Bakery & Pastries',
  'Dairy & Juice',
  'Rice & Pulses',
  'Condiments & Sauces',
  'Beverages',
  'Retail Display & POSM',
]

const packSizePresets = [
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

const defaultSuppliers = [
  'Gulf Packaging & Printing Co.',
  'Qatar Flexible Packaging',
  'Al Raya Print & Pack',
  'Doha Corrugated Boxes',
  'Oryx Labels & Sleeves',
]

const deliverablePresets = [
  'Master artwork',
  'Front label',
  'Back label',
  'Master carton',
  'Shrink sleeve',
  'Neck collar',
  'Display stand',
]

const briefQuickNotes = [
  'Verify Arabic nutrition & ingredients panel.',
  'Confirm GS1 barcode & QR scannability.',
  'Match Pantone swatches against master standard.',
  'Priority launch batch — expedite review.',
]

const defaultApprovers: Record<Owner, ApproverInfo> = {
  Design: {
    userId: 'usr_des_nazir',
    userName: 'Nazir Abbas',
    email: 'nazir@zad.qa',
  },
  Quality: {
    userId: 'usr_qa_qfi',
    userName: 'Hariharan Narayana',
    email: 'hariharan@qfi.qa',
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

const reviewableDepts: Owner[] = [
  'Quality',
  'Arabic',
  'Production',
  'Marketing',
  'Design',
  'Procurement',
]

const gatePresets: { label: string; depts: Owner[] }[] = [
  {
    label: 'Standard Pack',
    depts: ['Quality', 'Arabic', 'Production', 'Marketing'],
  },
  {
    label: 'QA + Arabic',
    depts: ['Quality', 'Arabic'],
  },
  {
    label: 'Full 6-Dept',
    depts: ['Quality', 'Arabic', 'Production', 'Marketing', 'Design', 'Procurement'],
  },
  {
    label: 'Marketing Only',
    depts: ['Marketing'],
  },
]

const stepTitles = [
  'Type & Channel',
  'Product & SKU',
  'Priority & SLA',
  'Review Gates',
  'Files & Launch',
] as const

function uniqueStrings(list: (string | undefined)[]) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const val = (raw || '').trim()
    if (!val) continue
    const key = val.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(val)
    }
  }
  return out
}

function SmartCombo({
  label,
  value,
  onChange,
  options,
  placeholder,
  required = false,
  autoFocus = false,
  maxLength = 200,
  onPickOption,
}: {
  label: string
  value: string
  onChange: (val: string) => void
  options: ComboOption[]
  placeholder?: string
  required?: boolean
  autoFocus?: boolean
  maxLength?: number
  onPickOption?: (opt: ComboOption) => void
}) {
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase()
    if (!q) return options.slice(0, 12)
    return options
      .filter(
        (o) =>
          o.value.toLowerCase().includes(q) ||
          (o.label && o.label.toLowerCase().includes(q)) ||
          (o.meta && o.meta.toLowerCase().includes(q)),
      )
      .slice(0, 12)
  }, [options, value])

  useEffect(() => {
    setActiveIdx(0)
  }, [value, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  function selectOption(opt: ComboOption) {
    onChange(opt.value)
    onPickOption?.(opt)
    setOpen(false)
  }

  return (
    <div ref={wrapRef} className={'ios-combo' + (open ? ' open' : '')}>
      <label className="ios-combo-label">
        <span>{label}</span>
        <div className="ios-combo-input-wrap">
          <input
            data-focus={autoFocus ? '' : undefined}
            required={required}
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onChange(e.target.value)
              setOpen(true)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setOpen(true)
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIdx((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter' && open && filtered[activeIdx]) {
                e.preventDefault()
                selectOption(filtered[activeIdx])
              } else if (e.key === 'Escape') {
                setOpen(false)
              }
            }}
          />
          {value && (
            <button
              type="button"
              className="ios-combo-clear"
              aria-label={`Clear ${label}`}
              onClick={() => {
                onChange('')
                setOpen(true)
              }}
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            className="ios-combo-toggle"
            aria-label={`Toggle ${label} suggestions`}
            onClick={() => setOpen((v) => !v)}
          >
            <ChevronDown size={15} />
          </button>
        </div>
      </label>
      {open && filtered.length > 0 && (
        <div className="ios-combo-menu" role="listbox">
          {filtered.map((opt, idx) => (
            <button
              key={opt.value + (opt.meta || '') + idx}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              className={
                'ios-combo-opt' +
                (idx === activeIdx ? ' active' : '') +
                (opt.value.toLowerCase() === value.trim().toLowerCase()
                  ? ' chosen'
                  : '')
              }
              onMouseDown={(e) => {
                e.preventDefault()
                selectOption(opt)
              }}
            >
              <span>{opt.label || opt.value}</span>
              {opt.meta && <small>{opt.meta}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type SavedDraft = {
  workflowType: WorkflowType
  artworkSubtype: 'New' | 'Modify'
  proofSubtype: 'New' | 'Revision'
  artworkChannel: string
  company: string
  brand: string
  productCategory: string
  itemCode: string
  itemDescription: string
  packSize: string
  supplierName: string
  deliverables: string
  priority: PriorityLevel
  stageVersion: string
  selectedDepts: Owner[]
  attachmentLink: string
  remarks: string
}

function readDraft(): Partial<SavedDraft> {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function NewProjectWizard({
  save,
  close,
  userName,
  projects = [],
}: {
  save: (c: Command) => Promise<void>
  close: () => void
  userName: string
  projects?: Project[]
}) {
  const initialDraft = useMemo(() => readDraft(), [])
  const hasSavedDraft = Boolean(
    initialDraft.itemDescription ||
      initialDraft.brand ||
      initialDraft.itemCode ||
      initialDraft.supplierName,
  )

  const [step, setStep] = useState(1)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(
    hasSavedDraft ? 'Restored your unsaved draft.' : '',
  )
  const [busy, setBusy] = useState(false)

  // Step 1
  const [workflowType, setWorkflowType] = useState<WorkflowType>(
    initialDraft.workflowType || 'digital_proof',
  )
  const [artworkSubtype, setArtworkSubtype] = useState<'New' | 'Modify'>(
    initialDraft.artworkSubtype || 'New',
  )
  const [proofSubtype, setProofSubtype] = useState<'New' | 'Revision'>(
    initialDraft.proofSubtype || 'New',
  )
  const [artworkChannel, setArtworkChannel] = useState(
    initialDraft.artworkChannel || channelOptions[0].label,
  )
  const [cloneQuery, setCloneQuery] = useState('')

  // Step 2
  const [company, setCompany] = useState(initialDraft.company || 'Zad Holding')
  const [brand, setBrand] = useState(initialDraft.brand || '')
  const [productCategory, setProductCategory] = useState(
    initialDraft.productCategory || '',
  )
  const [itemCode, setItemCode] = useState(initialDraft.itemCode || '')
  const [itemDescription, setItemDescription] = useState(
    initialDraft.itemDescription || '',
  )
  const [packSize, setPackSize] = useState(initialDraft.packSize || '')
  const [supplierName, setSupplierName] = useState(
    initialDraft.supplierName || '',
  )
  const [deliverables, setDeliverables] = useState(
    initialDraft.deliverables || '',
  )
  const [showDeliverables, setShowDeliverables] = useState(
    Boolean(initialDraft.deliverables),
  )

  // Step 3
  const [priority, setPriority] = useState<PriorityLevel>(
    initialDraft.priority || 'Normal',
  )
  const [stageVersion, setStageVersion] = useState(
    initialDraft.stageVersion || 'v.1',
  )
  const [receivedAt, setReceivedAt] = useState(() => dateInput(Date.now()))
  const [deadlineAt, setDeadlineAt] = useState(() =>
    dateInput(
      Date.now() +
        ((initialDraft.priority || 'Normal') === 'Urgent'
          ? 12
          : (initialDraft.priority || 'Normal') === 'High'
            ? 24
            : 48) *
          hour,
    ),
  )
  const [showExactDates, setShowExactDates] = useState(false)

  // Step 4
  const [selectedDepts, setSelectedDepts] = useState<Owner[]>(
    initialDraft.selectedDepts?.length
      ? initialDraft.selectedDepts
      : ['Quality', 'Arabic', 'Production', 'Marketing'],
  )
  const [approvers, setApprovers] = useState<Record<Owner, ApproverInfo>>(() =>
    structuredClone(defaultApprovers),
  )
  const [editingDept, setEditingDept] = useState<Owner | null>(null)

  // Step 5
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [attachmentLink, setAttachmentLink] = useState(
    initialDraft.attachmentLink || '',
  )
  const [remarks, setRemarks] = useState(initialDraft.remarks || '')

  // Auto-save draft
  useEffect(() => {
    try {
      const payload: SavedDraft = {
        workflowType,
        artworkSubtype,
        proofSubtype,
        artworkChannel,
        company,
        brand,
        productCategory,
        itemCode,
        itemDescription,
        packSize,
        supplierName,
        deliverables,
        priority,
        stageVersion,
        selectedDepts,
        attachmentLink,
        remarks,
      }
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
    } catch {
      // Ignore storage quota issues
    }
  }, [
    workflowType,
    artworkSubtype,
    proofSubtype,
    artworkChannel,
    company,
    brand,
    productCategory,
    itemCode,
    itemDescription,
    packSize,
    supplierName,
    deliverables,
    priority,
    stageVersion,
    selectedDepts,
    attachmentLink,
    remarks,
  ])

  // Manage local thumbnail preview URL safely
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Dynamic suggestion catalogs derived from recorded projects + curated defaults
  const catalogs = useMemo(() => {
    const cleanProjects = projects.filter(
      (p) => !p.id.startsWith('DEMO-') || projects.length < 40,
    )
    const source = cleanProjects.length ? cleanProjects : projects

    const companyList = uniqueStrings([
      ...companyPresets,
      ...source.map((p) => (p.company === 'Demo company' ? '' : p.company)),
    ])

    const companyBrands = companyBrandMap[company] || []
    const allBrands = uniqueStrings([
      ...companyBrands,
      ...Object.values(companyBrandMap).flat(),
      ...source.map((p) => (p.brand === 'Sample range' ? '' : p.brand)),
    ])

    const productCategories = uniqueStrings([
      ...source.map((p) => p.workflow?.productCategory),
      ...defaultProductCategories,
    ])

    const packSizes = uniqueStrings([
      ...source.map((p) => p.workflow?.packSize),
      ...packSizePresets,
    ])

    const suppliers = uniqueStrings([
      ...source.map((p) => (p.supplier === 'Example supplier' ? '' : p.supplier)),
      ...defaultSuppliers,
    ])

    const uniqueSkus = new Map<string, Project>()
    for (const p of projects) {
      if (!p.sku) continue
      const key = p.sku.toLowerCase()
      if (!uniqueSkus.has(key) || !p.id.startsWith('DEMO-')) {
        uniqueSkus.set(key, p)
      }
    }

    const skuOptions: ComboOption[] = [...uniqueSkus.values()]
      .slice(0, 60)
      .map((p) => ({
        value: p.sku,
        label: p.sku,
        meta: `${p.title}${p.brand && p.brand !== 'Sample range' ? ` · ${p.brand}` : ''}`,
      }))

    const cloneOptions: (ComboOption & { project: Project })[] = []
    const seenTitle = new Set<string>()
    for (const p of projects) {
      const k = `${p.sku}|${p.title}`.toLowerCase()
      if (seenTitle.has(k)) continue
      seenTitle.add(k)
      cloneOptions.push({
        value: p.title,
        label: p.title,
        meta: [
          p.sku || undefined,
          p.brand && p.brand !== 'Sample range' ? p.brand : undefined,
          p.category,
        ]
          .filter(Boolean)
          .join(' · '),
        project: p,
      })
      if (cloneOptions.length >= 40) break
    }

    return {
      companyOptions: companyList.map((v) => ({ value: v })),
      brandOptions: allBrands.map((v) => ({
        value: v,
        meta: companyBrands.includes(v) ? company : undefined,
      })),
      productCategoryOptions: productCategories.map((v) => ({ value: v })),
      packSizeOptions: packSizes.map((v) => ({ value: v })),
      supplierOptions: suppliers.map((v) => ({ value: v })),
      skuOptions,
      cloneOptions,
    }
  }, [projects, company])

  const selectedChannel =
    channelOptions.find((c) => c.label === artworkChannel) || channelOptions[0]
  const selectedWorkflow =
    workflowOptions.find((w) => w.id === workflowType) || workflowOptions[0]
  const slaHours =
    priority === 'Urgent' ? 12 : priority === 'High' ? 24 : 48

  const isDirty = Boolean(
    itemDescription ||
      brand ||
      itemCode ||
      packSize ||
      supplierName ||
      deliverables ||
      attachmentLink ||
      remarks ||
      file,
  )

  function updatePriority(next: PriorityLevel) {
    setPriority(next)
    const hrs = next === 'Urgent' ? 12 : next === 'High' ? 24 : 48
    setDeadlineAt(dateInput(Date.now() + hrs * hour))
  }

  function applyTemplate(t: (typeof quickTemplates)[number]) {
    setWorkflowType(t.workflowType)
    if (t.artworkSubtype) setArtworkSubtype(t.artworkSubtype)
    if (t.proofSubtype) setProofSubtype(t.proofSubtype)
    setArtworkChannel(t.artworkChannel)
    updatePriority(t.priority)
    setStageVersion(t.stageVersion)
    setSelectedDepts(t.depts)
    setNotice(`Applied "${t.title}" template.`)
  }

  function cloneProject(p: Project) {
    const matchingChannel = channelOptions.find((c) => c.category === p.category)
    if (matchingChannel) setArtworkChannel(matchingChannel.label)
    if (p.company && p.company !== 'Demo company') setCompany(p.company)
    if (p.brand && p.brand !== 'Sample range') setBrand(p.brand)
    if (p.sku) setItemCode(p.sku)
    if (p.title) setItemDescription(p.title)
    if (p.supplier && p.supplier !== 'Example supplier') {
      setSupplierName(p.supplier)
    }
    if (p.workflow) {
      setWorkflowType(p.workflow.workflowType)
      if (p.workflow.artworkSubtype) setArtworkSubtype(p.workflow.artworkSubtype)
      if (p.workflow.proofSubtype) setProofSubtype(p.workflow.proofSubtype)
      if (p.workflow.productCategory) {
        setProductCategory(p.workflow.productCategory)
      }
      if (p.workflow.packSize) setPackSize(p.workflow.packSize)
      if (p.workflow.selectedReviewDepts?.length) {
        setSelectedDepts(p.workflow.selectedReviewDepts)
      }
      updatePriority(p.workflow.priority || (p.urgent ? 'High' : 'Normal'))
    } else if (p.urgent) {
      updatePriority('High')
    }
    const existingDeliverables = p.items.map((i) => i.name).join(', ')
    if (existingDeliverables && existingDeliverables !== 'Master artwork') {
      setDeliverables(existingDeliverables)
      setShowDeliverables(true)
    }
    setCloneQuery(p.title)
    setNotice(`Cloned details from ${p.sku ? `${p.sku} · ` : ''}${p.title}.`)
  }

  function resetDraft() {
    localStorage.removeItem(DRAFT_KEY)
    setStep(1)
    setWorkflowType('digital_proof')
    setArtworkSubtype('New')
    setProofSubtype('New')
    setArtworkChannel(channelOptions[0].label)
    setCloneQuery('')
    setCompany('Zad Holding')
    setBrand('')
    setProductCategory('')
    setItemCode('')
    setItemDescription('')
    setPackSize('')
    setSupplierName('')
    setDeliverables('')
    setShowDeliverables(false)
    updatePriority('Normal')
    setStageVersion('v.1')
    setSelectedDepts(['Quality', 'Arabic', 'Production', 'Marketing'])
    setFile(null)
    setAttachmentLink('')
    setRemarks('')
    setError('')
    setNotice('Draft cleared.')
  }

  function composeTitle() {
    const built = [brand.trim(), productCategory.trim(), packSize.trim()]
      .filter(Boolean)
      .join(' ')
    if (built) setItemDescription(built)
  }

  function toggleDeliverableChip(chip: string) {
    const currentList = deliverables
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const exists = currentList.some(
      (x) => x.toLowerCase() === chip.toLowerCase(),
    )
    const next = exists
      ? currentList.filter((x) => x.toLowerCase() !== chip.toLowerCase())
      : [...currentList, chip]
    setDeliverables(next.join(', '))
  }

  function toggleDept(dept: Owner) {
    setSelectedDepts((prev) =>
      prev.includes(dept) ? prev.filter((d) => d !== dept) : [...prev, dept],
    )
  }

  function updateApprover(dept: Owner, field: 'userName' | 'email', val: string) {
    setApprovers((prev) => ({
      ...prev,
      [dept]: { ...prev[dept], [field]: val },
    }))
  }

  function acceptFile(picked: File | null) {
    if (!picked) return
    const okType =
      picked.type === 'application/pdf' ||
      picked.type === 'image/png' ||
      picked.type === 'image/jpeg' ||
      picked.type === 'image/webp'
    if (!okType) {
      setError('Supported formats: PNG, JPEG, WebP or PDF')
      return
    }
    if (picked.size > 8 * 1024 * 1024) {
      setError('Maximum attachment size is 8 MB')
      return
    }
    setError('')
    setFile(picked)
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    acceptFile(e.target.files?.[0] || null)
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setDragActive(false)
    acceptFile(e.dataTransfer.files?.[0] || null)
  }

  function handlePaste(e: ClipboardEvent<HTMLDivElement>) {
    const pastedFile = e.clipboardData.files?.[0]
    if (pastedFile) {
      acceptFile(pastedFile)
      setNotice(`Attached pasted file: ${pastedFile.name || 'clipboard image'}`)
    }
  }

  function validateStep(currentStep: number): string {
    if (currentStep === 2) {
      if (!itemDescription.trim()) return 'Enter item description / project title'
      const rawDeliv =
        deliverables.trim() ||
        (packSize.trim() ? `${packSize.trim()} Artwork` : 'Master artwork')
      const parts = rawDeliv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (!parts.length || new Set(parts).size !== parts.length)
        return 'Enter distinct deliverable names separated by commas'
    }
    if (currentStep === 3) {
      const recMs = Date.parse(receivedAt + '+03:00')
      const dueMs = Date.parse(deadlineAt + '+03:00')
      if (!Number.isFinite(recMs) || recMs > Date.now() + 60000)
        return 'Check procurement received time in Qatar'
      if (!Number.isFinite(dueMs) || dueMs <= Date.now())
        return 'Target deadline must be in the future'
    }
    if (currentStep === 4) {
      if (workflowType !== 'artwork' && !selectedDepts.length)
        return 'Select at least one review department'
    }
    return ''
  }

  const canQuickLaunch =
    Boolean(itemDescription.trim()) &&
    !validateStep(2) &&
    !validateStep(3) &&
    !validateStep(4)

  function nextStep() {
    const msg = validateStep(step)
    if (msg) {
      setError(msg)
      return
    }
    setError('')
    setStep((s) => Math.min(5, s + 1))
  }

  async function handleSubmit() {
    for (let s = 1; s <= 4; s++) {
      const msg = validateStep(s)
      if (msg) {
        setStep(s)
        setError(msg)
        return
      }
    }
    setBusy(true)
    setError('')
    try {
      const files = file ? await attachment(file) : {}
      const assignedApprovers: Partial<Record<Owner, ApproverInfo>> = {}
      if (workflowType === 'artwork') {
        assignedApprovers.Design = approvers.Design
      }
      for (const d of selectedDepts) {
        assignedApprovers[d] = approvers[d]
      }
      const computedDeliverables =
        deliverables.trim() ||
        (packSize.trim() ? `${packSize.trim()} Artwork` : 'Master artwork')

      await save({
        kind: 'create',
        fields: {
          title: itemDescription.trim(),
          category: selectedChannel.category,
          deliverables: computedDeliverables,
          company: company.trim(),
          brand: brand.trim(),
          sku: itemCode.trim(),
          supplier: supplierName.trim(),
          packSize: packSize.trim(),
          productCategory: productCategory.trim(),
          received: receivedAt,
          deadline: deadlineAt,
          remarks: remarks.trim(),
          urgent: priority === 'Urgent' || priority === 'High' ? 'on' : '',
        },
        owners: selectedDepts,
        ...files,
        meta: {
          workflowType,
          artworkSubtype: workflowType === 'artwork' ? artworkSubtype : undefined,
          proofSubtype:
            workflowType === 'digital_proof' ? proofSubtype : undefined,
          priority,
          packSize: packSize.trim() || undefined,
          stageVersion: stageVersion.trim() || 'v.1',
          productCategory: productCategory.trim() || undefined,
          artworkChannel,
          selectedReviewDepts: selectedDepts,
          assignedApprovers,
          attachmentFileName: file?.name,
          attachmentLink: attachmentLink.trim() || undefined,
          remarks: remarks.trim() || undefined,
          initiator: userName,
        },
      })
      localStorage.removeItem(DRAFT_KEY)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const parsedDueMs = Date.parse(deadlineAt + '+03:00')
  const dueDisplay = Number.isFinite(parsedDueMs) ? date(parsedDueMs) : '—'

  return (
    <div className="ios-wizard" onPaste={handlePaste}>
      <div className="ios-grabber" aria-hidden="true" />
      <header className="ios-nav">
        <button
          type="button"
          className="ios-nav-btn"
          onClick={() => {
            setError('')
            if (step > 1) setStep((s) => s - 1)
            else close()
          }}
        >
          {step > 1 ? (
            <>
              <ChevronLeft size={18} />
              <span>Back</span>
            </>
          ) : (
            <span>Cancel</span>
          )}
        </button>

        <div className="ios-nav-title">
          <strong>New Workflow Studio</strong>
          <small>
            Step {step} of 5 · {stepTitles[step - 1]}
          </small>
        </div>

        <div className="ios-nav-right">
          {isDirty && (
            <button
              type="button"
              className="ios-reset-btn"
              title="Reset draft"
              onClick={resetDraft}
            >
              <RotateCcw size={14} />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            className="ios-close-btn"
            aria-label="Close"
            onClick={close}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <nav className="ios-stepper" aria-label="Workflow steps">
        {stepTitles.map((title, idx) => {
          const n = idx + 1
          const active = n === step
          const visited = n < step || Boolean(itemDescription.trim())
          return (
            <button
              key={title}
              type="button"
              aria-current={active ? 'step' : undefined}
              disabled={!visited && n > step}
              className={
                'ios-step-pill' +
                (active ? ' active' : n < step ? ' done' : '')
              }
              onClick={() => {
                if (visited || n <= step) {
                  setError('')
                  setStep(n)
                }
              }}
            >
              <span className="ios-step-num">{n < step ? <Check size={12} /> : n}</span>
              <span>{title}</span>
            </button>
          )
        })}
      </nav>

      <div className="ios-studio-grid">
        <div className="ios-body">
          {notice && (
            <div className="ios-notice">
              <span>{notice}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setNotice('')}
              >
                <X size={13} />
              </button>
            </div>
          )}

          <motion.div
            key={step}
            initial={{ opacity: 0.01, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="ios-step"
          >
            {step === 1 && (
              <>
                <div className="ios-section-head">
                  <span className="ios-section-label">Quick start</span>
                  <small>1-tap preset or clone existing SKU</small>
                </div>

                <div className="ios-templates">
                  {quickTemplates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="ios-template-card"
                      onClick={() => applyTemplate(t)}
                    >
                      <Zap size={14} />
                      <strong>{t.title}</strong>
                      <small>{t.detail}</small>
                    </button>
                  ))}
                </div>

                {catalogs.cloneOptions.length > 0 && (
                  <div className="ios-group ios-combo-group">
                    <div className="ios-combo-row">
                      <SmartCombo
                        label="Clone SKU / Project"
                        value={cloneQuery}
                        onChange={setCloneQuery}
                        options={catalogs.cloneOptions}
                        placeholder="Search by SKU, brand or item title..."
                        onPickOption={(opt) => {
                          const match = catalogs.cloneOptions.find(
                            (o) =>
                              o.value === opt.value && o.meta === opt.meta,
                          )
                          if (match) cloneProject(match.project)
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="ios-section-label">Workflow type</div>
                <div className="ios-type-grid">
                  {workflowOptions.map(({ id, title, subtitle, routeHint, Icon }) => {
                    const active = workflowType === id
                    return (
                      <div
                        key={id}
                        className={'ios-choice-card' + (active ? ' active' : '')}
                      >
                        <button
                          type="button"
                          className="ios-choice"
                          aria-pressed={active}
                          onClick={() => {
                            setWorkflowType(id)
                            if (id === 'artwork' && artworkSubtype === 'New') {
                              setStageVersion('v.1')
                            }
                          }}
                        >
                          <span className="ios-icon-box">
                            <Icon size={18} />
                          </span>
                          <span className="ios-choice-text">
                            <strong>{title}</strong>
                            <small>{subtitle}</small>
                          </span>
                          <span className="ios-radio">
                            {active && <Check size={13} />}
                          </span>
                        </button>
                        {active && id === 'artwork' && (
                          <div className="ios-subrow">
                            <span>Subtype</span>
                            <div className="ios-segmented">
                              {(['New', 'Modify'] as const).map((sub) => (
                                <button
                                  key={sub}
                                  type="button"
                                  aria-pressed={artworkSubtype === sub}
                                  onClick={() => {
                                    setArtworkSubtype(sub)
                                    setStageVersion(sub === 'Modify' ? 'v.2' : 'v.1')
                                  }}
                                >
                                  {sub}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {active && id === 'digital_proof' && (
                          <div className="ios-subrow">
                            <span>Subtype</span>
                            <div className="ios-segmented">
                              {(['New', 'Revision'] as const).map((sub) => (
                                <button
                                  key={sub}
                                  type="button"
                                  aria-pressed={proofSubtype === sub}
                                  onClick={() => {
                                    setProofSubtype(sub)
                                    setStageVersion(
                                      sub === 'Revision' ? 'v.2' : 'v.1',
                                    )
                                  }}
                                >
                                  {sub}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {active && (
                          <div className="ios-route-note">{routeHint}</div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="ios-section-label">Artwork channel</div>
                <div className="ios-channel-grid">
                  {channelOptions.map(({ label, desc, Icon }) => {
                    const active = artworkChannel === label
                    return (
                      <button
                        key={label}
                        type="button"
                        className={'ios-channel-card' + (active ? ' active' : '')}
                        aria-pressed={active}
                        onClick={() => setArtworkChannel(label)}
                      >
                        <Icon size={18} />
                        <strong>{label}</strong>
                        <small>{desc}</small>
                      </button>
                    )
                  })}
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="ios-section-head">
                  <span className="ios-section-label">Company & brand</span>
                  <small>Pick or type to auto-suggest</small>
                </div>

                <div className="ios-group ios-combo-group">
                  <div className="ios-field-row ios-presets-row">
                    <span>Quick Entity</span>
                    <div className="ios-preset-chips">
                      {companyPresets.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={company === c}
                          onClick={() => setCompany(c)}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ios-combo-two-col">
                    <SmartCombo
                      label="Company"
                      value={company}
                      onChange={setCompany}
                      options={catalogs.companyOptions}
                      placeholder="Select or type company"
                      autoFocus
                    />
                    <SmartCombo
                      label="Brand"
                      value={brand}
                      onChange={setBrand}
                      options={catalogs.brandOptions}
                      placeholder="e.g. AL RAI, ZAIN, QFM"
                    />
                  </div>
                  <div className="ios-combo-two-col">
                    <SmartCombo
                      label="Product Category"
                      value={productCategory}
                      onChange={setProductCategory}
                      options={catalogs.productCategoryOptions}
                      placeholder="e.g. Cooking Oil, Flour"
                    />
                    <SmartCombo
                      label="SKU Item Code"
                      value={itemCode}
                      onChange={setItemCode}
                      options={catalogs.skuOptions}
                      placeholder="e.g. FGOFR118"
                      onPickOption={(opt) => {
                        const hit = projects.find(
                          (p) =>
                            p.sku.toLowerCase() === opt.value.toLowerCase(),
                        )
                        if (hit) {
                          if (!itemDescription) setItemDescription(hit.title)
                          if (!brand && hit.brand !== 'Sample range')
                            setBrand(hit.brand)
                          if (!supplierName && hit.supplier !== 'Example supplier')
                            setSupplierName(hit.supplier)
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="ios-section-head">
                  <span className="ios-section-label">Item & packaging specs</span>
                  {(brand || productCategory || packSize) && (
                    <button
                      type="button"
                      className="ios-inline-action"
                      onClick={composeTitle}
                    >
                      <Sparkles size={13} />
                      <span>Auto-fill title</span>
                    </button>
                  )}
                </div>

                <div className="ios-group ios-combo-group">
                  <div className="ios-field-row ios-title-row">
                    <span>Item Description *</span>
                    <input
                      required
                      value={itemDescription}
                      maxLength={200}
                      placeholder="e.g. AL RAI CANOLA OIL 6 X 1.8 L"
                      onChange={(e) => setItemDescription(e.target.value)}
                    />
                  </div>
                  <div className="ios-combo-two-col">
                    <SmartCombo
                      label="Pack Size"
                      value={packSize}
                      onChange={setPackSize}
                      options={catalogs.packSizeOptions}
                      placeholder="e.g. 1.8 L, 750 ml, 5 Kg"
                    />
                    <SmartCombo
                      label="Supplier Name"
                      value={supplierName}
                      onChange={setSupplierName}
                      options={catalogs.supplierOptions}
                      placeholder="Select or type supplier"
                    />
                  </div>

                  <div className="ios-disclosure-row">
                    <button
                      type="button"
                      className="ios-disclosure-btn"
                      aria-expanded={showDeliverables}
                      onClick={() => setShowDeliverables((v) => !v)}
                    >
                      <SlidersHorizontal size={14} />
                      <span>
                        Deliverables:{' '}
                        <strong>
                          {deliverables.trim() ||
                            (packSize.trim()
                              ? `${packSize.trim()} Artwork`
                              : 'Master artwork')}
                        </strong>
                      </span>
                      <ChevronDown size={14} />
                    </button>
                    {showDeliverables && (
                      <div className="ios-deliverables-drawer">
                        <div className="ios-preset-chips start">
                          {deliverablePresets.map((chip) => {
                            const active = deliverables
                              .split(',')
                              .map((s) => s.trim().toLowerCase())
                              .includes(chip.toLowerCase())
                            return (
                              <button
                                key={chip}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleDeliverableChip(chip)}
                              >
                                {chip}
                              </button>
                            )
                          })}
                        </div>
                        <input
                          value={deliverables}
                          maxLength={200}
                          placeholder="Comma-separated deliverables (e.g. Front label, Carton)"
                          onChange={(e) => setDeliverables(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="ios-section-label">Priority & target SLA</div>
                <div className="ios-group ios-padded">
                  <div className="ios-segmented full">
                    {(
                      [
                        ['Normal', '48h SLA'],
                        ['High', '24h SLA'],
                        ['Urgent', '12h SLA'],
                      ] as const
                    ).map(([level, sla]) => (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={priority === level}
                        onClick={() => updatePriority(level)}
                      >
                        <strong>{level}</strong>
                        <small>{sla}</small>
                      </button>
                    ))}
                  </div>
                  <div className="ios-sla-banner">
                    <Clock3 size={16} />
                    <span>
                      Target turnaround: <strong>{slaHours} hours</strong> · Due{' '}
                      <strong>{dueDisplay} AST</strong>
                    </span>
                  </div>
                </div>

                <div className="ios-section-label">Stage version</div>
                <div className="ios-group ios-padded">
                  <div className="ios-version-bar">
                    <div className="ios-segmented">
                      {(['v.1', 'v.2', 'v.3', 'v.4'] as const).map((ver) => (
                        <button
                          key={ver}
                          type="button"
                          aria-pressed={stageVersion === ver}
                          onClick={() => setStageVersion(ver)}
                        >
                          {ver}
                        </button>
                      ))}
                    </div>
                    <input
                      aria-label="Custom stage version"
                      value={stageVersion}
                      maxLength={40}
                      placeholder="Custom (e.g. v.1)"
                      onChange={(e) => setStageVersion(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ios-group">
                  <button
                    type="button"
                    className="ios-disclosure-btn fullrow"
                    aria-expanded={showExactDates}
                    onClick={() => setShowExactDates((v) => !v)}
                  >
                    <SlidersHorizontal size={14} />
                    <span>Customize exact received & deadline timestamps</span>
                    <ChevronDown size={14} />
                  </button>
                  {showExactDates && (
                    <>
                      <label className="ios-field-row">
                        <span>Request received</span>
                        <input
                          type="datetime-local"
                          step="1"
                          value={receivedAt}
                          onChange={(e) => setReceivedAt(e.target.value)}
                        />
                      </label>
                      <label className="ios-field-row">
                        <span>Review SLA deadline</span>
                        <input
                          type="datetime-local"
                          step="1"
                          value={deadlineAt}
                          onChange={(e) => setDeadlineAt(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <div className="ios-group ios-padded">
                  <div className="ios-route-callout">
                    <strong>
                      {workflowType === 'artwork'
                        ? 'Starts at Awaiting Design Upload'
                        : 'Starts at In Parallel Review'}
                    </strong>
                    <small>
                      {workflowType === 'artwork'
                        ? `Routes directly to Design Studio (${approvers.Design.userName}). Enabled stakeholder gates below receive ${stageVersion || 'v.1'} once Design uploads.`
                        : 'Dispatches simultaneously to all enabled review departments upon launch.'}
                    </small>
                  </div>
                  {workflowType === 'artwork' && (
                    <div className="ios-approver-inline">
                      <label>
                        <span>Lead designer</span>
                        <input
                          value={approvers.Design.userName}
                          onChange={(e) =>
                            updateApprover('Design', 'userName', e.target.value)
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="ios-section-head">
                  <span className="ios-section-label">
                    {workflowType === 'artwork'
                      ? 'Stakeholder review gates'
                      : 'Parallel review departments'}
                  </span>
                  <div className="ios-preset-chips">
                    {gatePresets.map((gp) => {
                      const matches =
                        gp.depts.length === selectedDepts.length &&
                        gp.depts.every((d) => selectedDepts.includes(d))
                      return (
                        <button
                          key={gp.label}
                          type="button"
                          aria-pressed={matches}
                          onClick={() => setSelectedDepts(gp.depts)}
                        >
                          {gp.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="ios-group">
                  {reviewableDepts
                    .filter((d) => !(workflowType === 'artwork' && d === 'Design'))
                    .map((dept) => {
                      const enabled = selectedDepts.includes(dept)
                      const info = approvers[dept]
                      const editing = editingDept === dept
                      return (
                        <div key={dept} className="ios-dept-item">
                          <div className="ios-dept-row">
                            <div className="ios-dept-info">
                              <strong>{dept}</strong>
                              <small>
                                {info.userName}
                                {info.email ? ` · ${info.email}` : ''}
                              </small>
                            </div>
                            <div className="ios-dept-actions">
                              {enabled && (
                                <button
                                  type="button"
                                  className="ios-edit-btn"
                                  aria-label={`Edit ${dept} approver`}
                                  aria-expanded={editing}
                                  onClick={() =>
                                    setEditingDept(editing ? null : dept)
                                  }
                                >
                                  <Pencil size={13} />
                                  <span>{editing ? 'Done' : 'Edit'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                role="switch"
                                aria-checked={enabled}
                                aria-label={`Toggle ${dept} review`}
                                className={'ios-switch' + (enabled ? ' on' : '')}
                                onClick={() => toggleDept(dept)}
                              >
                                <span />
                              </button>
                            </div>
                          </div>
                          {enabled && editing && (
                            <div className="ios-dept-edit">
                              <input
                                aria-label={`${dept} approver name`}
                                placeholder="Approver name"
                                value={info.userName}
                                onChange={(e) =>
                                  updateApprover(dept, 'userName', e.target.value)
                                }
                              />
                              <input
                                aria-label={`${dept} approver email`}
                                placeholder="Approver email"
                                value={info.email || ''}
                                onChange={(e) =>
                                  updateApprover(dept, 'email', e.target.value)
                                }
                              />
                            </div>
                          )}
                        </div>
                      )
                    })}
                </div>
              </>
            )}

            {step === 5 && (
              <>
                <div className="ios-section-label">Proof file & briefing</div>
                <div className="ios-group">
                  <label
                    className={'ios-dropzone' + (dragActive ? ' dragging' : '')}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setDragActive(true)
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                  >
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={file?.name || 'Proof preview'}
                        className="ios-file-thumb"
                      />
                    ) : (
                      <span className="ios-drop-icon">
                        {file ? <FileCheck2 size={22} /> : <Upload size={22} />}
                      </span>
                    )}
                    <span className="ios-upload-text">
                      <strong>
                        {file
                          ? file.name
                          : 'Drop file, paste screenshot (Ctrl/Cmd+V), or browse'}
                      </strong>
                      <small>
                        {file
                          ? `${Math.max(1, Math.round(file.size / 1024))} KB · Ready to attach`
                          : 'PNG, JPEG, WebP or PDF up to 8 MB'}
                      </small>
                    </span>
                    {file ? (
                      <button
                        type="button"
                        className="ios-remove-file"
                        aria-label="Remove attached file"
                        onClick={(e) => {
                          e.preventDefault()
                          setFile(null)
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : (
                      <span className="ios-browse">Choose</span>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={handleFileChange}
                    />
                  </label>

                  <label className="ios-field-row">
                    <span>
                      <Link2 size={14} /> SharePoint link
                    </span>
                    <input
                      type="url"
                      value={attachmentLink}
                      placeholder="https://zadholding.sharepoint.com/proofs/..."
                      onChange={(e) => setAttachmentLink(e.target.value)}
                    />
                  </label>

                  <div className="ios-textarea-row">
                    <span>Briefing notes</span>
                    <div className="ios-preset-chips start">
                      {briefQuickNotes.map((note) => (
                        <button
                          key={note}
                          type="button"
                          onClick={() =>
                            setRemarks((prev) =>
                              prev
                                ? `${prev.trim()} ${note}`.slice(0, 200)
                                : note,
                            )
                          }
                        >
                          + {note.replace(/\.$/, '')}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      maxLength={200}
                      value={remarks}
                      placeholder="Initial briefing notes for review gates."
                      onChange={(e) => setRemarks(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </div>

        <div className="ios-rail" aria-label="Live workflow preview">
          <div className="ios-rail-card">
            <div className="ios-rail-top">
              <small>Live Preview</small>
              <span className={'ios-priority-tag ' + priority}>
                {priority} · {slaHours}h
              </span>
            </div>

            {previewUrl && (
              <div className="ios-rail-thumb">
                <img src={previewUrl} alt="Attached artwork preview" />
              </div>
            )}

            <div className="ios-rail-title">
              <strong>
                {itemDescription.trim() || 'Untitled Packaging Workflow'}
              </strong>
              <small>
                {[
                  company || 'Zad Holding',
                  brand || 'Brand',
                  itemCode || 'SKU',
                  packSize,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>

            <div className="ios-rail-specs">
              <div>
                <span>Type</span>
                <strong>
                  {selectedWorkflow.title}
                  {workflowType === 'artwork'
                    ? ` (${artworkSubtype})`
                    : workflowType === 'digital_proof'
                      ? ` (${proofSubtype})`
                      : ''}{' '}
                  · {stageVersion || 'v.1'}
                </strong>
              </div>
              <div>
                <span>Channel</span>
                <strong>{artworkChannel}</strong>
              </div>
              {supplierName && (
                <div>
                  <span>Supplier</span>
                  <strong>{supplierName}</strong>
                </div>
              )}
              <div>
                <span>Due (AST)</span>
                <strong>{dueDisplay}</strong>
              </div>
            </div>

            <div className="ios-rail-route">
              <small>Routing Path</small>
              <div className="ios-route-steps">
                <span>1. {userName} (Marketing)</span>
                {workflowType === 'artwork' ? (
                  <span>
                    2. Design Studio ({approvers.Design.userName}) →{' '}
                    {selectedDepts.length} Gates
                  </span>
                ) : (
                  <span>
                    2. Parallel Gates ({selectedDepts.join(', ') || 'None'})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="ios-rail-checks">
            <small>Readiness</small>
            <div className={workflowType && artworkChannel ? 'ok' : ''}>
              <Check size={13} />
              <span>Type & channel selected</span>
            </div>
            <div className={itemDescription.trim() ? 'ok' : ''}>
              <Check size={13} />
              <span>
                {itemDescription.trim()
                  ? 'Item title & specs ready'
                  : 'Add item description (Step 2)'}
              </span>
            </div>
            <div
              className={
                workflowType === 'artwork' || selectedDepts.length > 0 ? 'ok' : ''
              }
            >
              <Check size={13} />
              <span>
                {workflowType === 'artwork'
                  ? `Routed to ${approvers.Design.userName}`
                  : `${selectedDepts.length} parallel gates enabled`}
              </span>
            </div>
            {canQuickLaunch && step < 5 && (
              <button
                type="button"
                className="ios-quick-launch"
                disabled={busy}
                onClick={handleSubmit}
              >
                <Zap size={15} />
                <span>{busy ? 'Launching…' : 'Quick Launch Now'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <footer className="ios-footer">
        {error && (
          <p role="alert" className="bad ios-error">
            {error}
          </p>
        )}
        <div className="ios-footer-actions">
          {step > 1 && (
            <button
              type="button"
              className="outline ios-back-footer"
              onClick={() => {
                setError('')
                setStep((s) => s - 1)
              }}
            >
              Back
            </button>
          )}
          {step < 5 ? (
            <button type="button" className="primary ios-cta" onClick={nextStep}>
              <span>
                {step === 4 ? 'Review & Attach Files' : 'Continue'}
              </span>
              <ArrowRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="primary ios-cta"
              disabled={busy}
              onClick={handleSubmit}
            >
              {busy ? 'Launching workflow…' : 'Launch Workflow'}
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}
