import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Upload,
  FileText,
  X,
  RotateCcw,
  Lock,
  Check,
  AlertCircle,
} from 'lucide-react'
import {
  type ApproverInfo,
  type Command,
  type Owner,
  type PriorityLevel,
  type Project,
  type User,
  type WorkflowType,
  hour,
} from './domain'
import { date, dateInput } from './metrics'
import { attachment } from './Forms'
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
  collectKnownSuppliers,
  getHistoryDefaults,
  inferBrandFromText,
  matchTitleHistory,
  parseFilename,
  prioritySlaHours,
  type FilenameInference,
} from './smartDefaults'
import './newWorkflow.css'

const DRAFT_KEY = 'artflow_new_workflow_draft_v2'

type DraftState = {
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

function makeDefaultDraft(now: number): DraftState {
  return {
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

function loadDraft(now: number): DraftState {
  const base = makeDefaultDraft(now)
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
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
        Number.isFinite(deadlineMs) && deadlineMs > now + 5 * 60_000
          ? parsed.deadlineAt!
          : base.deadlineAt,
      selectedDepts: Array.isArray(parsed.selectedDepts) && parsed.selectedDepts.length
        ? parsed.selectedDepts
        : base.selectedDepts,
      approvers: { ...DEFAULT_APPROVERS, ...(parsed.approvers || {}) },
      touched: Array.isArray(parsed.touched) ? parsed.touched : [],
    }
  } catch {
    return base
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type Props = {
  user: User
  projects: Project[]
  now: number
  back: () => void
  save: (c: Command) => Promise<void>
}

export function NewWorkflowPage({
  user,
  projects,
  now,
  back,
  save,
}: Props) {
  const marketing = user.role === 'Marketing'
  const [form, setForm] = useState<DraftState>(() => loadDraft(now))
  const [moreOpen, setMoreOpen] = useState(false)
  const [titleFocused, setTitleFocused] = useState(false)
  const [brandFocused, setBrandFocused] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [fileError, setFileError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [hintNote, setHintNote] = useState<string>('')
  const [undoSnapshot, setUndoSnapshot] = useState<DraftState | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)

  const touchedSet = useMemo(() => new Set(form.touched), [form.touched])

  const knownBrands = useMemo(() => collectKnownBrands(projects), [projects])
  const knownCompanies = useMemo(
    () => collectKnownCompanies(projects),
    [projects],
  )
  const knownSuppliers = useMemo(
    () => collectKnownSuppliers(projects),
    [projects],
  )

  const titleMatches = useMemo(
    () => matchTitleHistory(form.title, projects, 5),
    [form.title, projects],
  )

  const brandMatches = useMemo(() => {
    const q = form.brand.trim().toLowerCase()
    const list = q
      ? knownBrands.filter((b) => b.toLowerCase().includes(q))
      : knownBrands
    return list.slice(0, 6)
  }, [form.brand, knownBrands])

  const hasContent =
    Boolean(form.title.trim()) ||
    Boolean(form.brand.trim()) ||
    Boolean(form.sku.trim()) ||
    Boolean(form.remarks.trim()) ||
    Boolean(form.attachmentLink.trim()) ||
    Boolean(file)

  // Autosave draft quietly (excluding binary file)
  useEffect(() => {
    if (!marketing) return
    try {
      const hasDraftData =
        form.title.trim() ||
        form.brand.trim() ||
        form.sku.trim() ||
        form.remarks.trim() ||
        form.attachmentLink.trim()
      if (hasDraftData) {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(form))
      } else {
        localStorage.removeItem(DRAFT_KEY)
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [form, marketing])

  // Manage object URL lifecycle for image previews
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Focus title on desktop mount for instant typing
  useEffect(() => {
    if (marketing && window.matchMedia('(min-width: 761px)').matches) {
      titleInputRef.current?.focus()
    }
  }, [marketing])

  function updateField<K extends keyof DraftState>(
    key: K,
    value: DraftState[K],
    markTouched = true,
  ) {
    setError('')
    setForm((prev) => {
      const nextTouched =
        markTouched && !prev.touched.includes(key)
          ? [...prev.touched, key]
          : prev.touched
      return { ...prev, [key]: value, touched: nextTouched }
    })
  }

  function applyHistoryDefaults(
    brand: string,
    workflowType: WorkflowType,
    title: string,
    currentDraft: DraftState,
  ): { next: DraftState; appliedCount: number; sourceLabel?: string } {
    const suggestion = getHistoryDefaults(projects, brand, workflowType, title)
    const locked = new Set(currentDraft.touched)
    let appliedCount = 0
    const next = { ...currentDraft }

    if (!locked.has('company') && suggestion.company && suggestion.company !== next.company) {
      next.company = suggestion.company
      appliedCount++
    }
    if (!locked.has('supplier') && suggestion.supplier && suggestion.supplier !== next.supplier) {
      next.supplier = suggestion.supplier
      appliedCount++
    }
    if (!locked.has('artworkChannel') && suggestion.artworkChannel && suggestion.artworkChannel !== next.artworkChannel) {
      next.artworkChannel = suggestion.artworkChannel
      appliedCount++
    }
    if (!locked.has('productCategory') && suggestion.productCategory && suggestion.productCategory !== next.productCategory) {
      next.productCategory = suggestion.productCategory
      appliedCount++
    }
    if (!locked.has('priority') && suggestion.priority && suggestion.priority !== next.priority) {
      next.priority = suggestion.priority
      if (!locked.has('deadlineAt')) {
        next.deadlineAt = dateInput(now + suggestion.slaHours * hour)
      }
      appliedCount++
    }
    if (!locked.has('selectedDepts') && suggestion.reviewDepts.length) {
      next.selectedDepts = suggestion.reviewDepts
    }
    next.approvers = { ...DEFAULT_APPROVERS, ...suggestion.approvers }

    return { next, appliedCount, sourceLabel: suggestion.sourceLabel }
  }

  function applyFilenameInference(parsed: FilenameInference) {
    setUndoSnapshot(form)
    setForm((prev) => {
      const locked = new Set(prev.touched)
      let next: DraftState = { ...prev }
      if (!locked.has('title') && parsed.title) next.title = parsed.title
      if (!locked.has('workflowType') && parsed.workflowType) {
        next.workflowType = parsed.workflowType
      }
      if (parsed.artworkSubtype && !locked.has('artworkSubtype')) {
        next.artworkSubtype = parsed.artworkSubtype
      }
      if (parsed.proofSubtype && !locked.has('proofSubtype')) {
        next.proofSubtype = parsed.proofSubtype
      }
      if (!locked.has('brand') && parsed.brand) next.brand = parsed.brand
      if (!locked.has('company') && parsed.company) next.company = parsed.company
      if (!locked.has('packSize') && parsed.packSize) {
        next.packSize = parsed.packSize
      }
      if (!locked.has('stageVersion') && parsed.stageVersion) {
        next.stageVersion = parsed.stageVersion
      }
      if (!locked.has('sku') && parsed.sku) next.sku = parsed.sku
      if (!locked.has('artworkChannel') && parsed.artworkChannel) {
        next.artworkChannel = parsed.artworkChannel
      }
      if (!locked.has('priority') && parsed.priority) {
        next.priority = parsed.priority
        if (!locked.has('deadlineAt')) {
          next.deadlineAt = dateInput(now + prioritySlaHours(parsed.priority) * hour)
        }
      }
      const hist = applyHistoryDefaults(
        next.brand,
        next.workflowType,
        next.title,
        next,
      )
      next = hist.next
      return next
    })

    if (parsed.matchedFrom.length) {
      setHintNote(`Pre-filled from filename · ${parsed.matchedFrom.join(' · ')}`)
    } else {
      setHintNote('Title cleaned from filename')
    }
  }

  function acceptFile(candidate: File | null | undefined) {
    if (!candidate) return
    setFileError('')
    setError('')
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]
    if (!allowed.includes(candidate.type)) {
      setFileError('Use a PDF, PNG, JPG, or WebP file.')
      return
    }
    if (candidate.size > 8 * 1024 * 1024) {
      setFileError('Maximum file size is 8 MB.')
      return
    }
    setFile(candidate)
    const parsed = parseFilename(candidate.name, projects)
    applyFilenameInference(parsed)
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    acceptFile(e.target.files?.[0])
    e.target.value = ''
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragActive(false)
    acceptFile(e.dataTransfer.files?.[0])
  }

  function handlePaste(e: ClipboardEvent<HTMLFormElement>) {
    const pasted = Array.from(e.clipboardData.files)[0]
    if (pasted) {
      acceptFile(pasted)
    }
  }

  function handleTitleChange(val: string) {
    setError('')
    setForm((prev) => {
      const nextTouched = prev.touched.includes('title')
        ? prev.touched
        : [...prev.touched, 'title']
      let next: DraftState = { ...prev, title: val, touched: nextTouched }
      if (!prev.touched.includes('brand') && val.trim().length >= 3) {
        const detectedBrand = inferBrandFromText(val, projects)
        if (detectedBrand && detectedBrand !== prev.brand) {
          next.brand = detectedBrand
          const hist = applyHistoryDefaults(
            detectedBrand,
            next.workflowType,
            val,
            next,
          )
          next = hist.next
          if (hist.sourceLabel) setHintNote(hist.sourceLabel)
        }
      }
      return next
    })
  }

  function pickTitleHistory(p: Project) {
    setTitleFocused(false)
    setUndoSnapshot(form)
    setForm((prev) => {
      const locked = new Set(prev.touched)
      const next: DraftState = {
        ...prev,
        title: p.title,
        brand: !locked.has('brand') && p.brand ? p.brand : prev.brand,
        company: !locked.has('company') && p.company ? p.company : prev.company,
        supplier:
          !locked.has('supplier') && p.supplier ? p.supplier : prev.supplier,
        artworkChannel:
          !locked.has('artworkChannel') && p.workflow?.artworkChannel
            ? p.workflow.artworkChannel
            : prev.artworkChannel,
        packSize:
          !locked.has('packSize') && p.workflow?.packSize
            ? p.workflow.packSize
            : prev.packSize,
        productCategory:
          !locked.has('productCategory') && p.workflow?.productCategory
            ? p.workflow.productCategory
            : prev.productCategory,
        workflowType:
          !locked.has('workflowType') && p.workflow?.workflowType
            ? p.workflow.workflowType
            : prev.workflowType,
        selectedDepts:
          !locked.has('selectedDepts') &&
          p.workflow?.selectedReviewDepts?.length
            ? p.workflow.selectedReviewDepts.filter((d) =>
                REVIEWABLE_DEPTS.includes(d),
              )
            : prev.selectedDepts,
        approvers: {
          ...DEFAULT_APPROVERS,
          ...(p.workflow?.assignedApprovers || {}),
        },
        touched: prev.touched.includes('title')
          ? prev.touched
          : [...prev.touched, 'title'],
      }
      return next
    })
    setHintNote(`Defaults copied from "${p.title}"`)
  }

  function handleBrandChange(val: string, lock = true) {
    setError('')
    setForm((prev) => {
      const nextTouched =
        lock && !prev.touched.includes('brand')
          ? [...prev.touched, 'brand']
          : prev.touched
      const base: DraftState = { ...prev, brand: val, touched: nextTouched }
      const hist = applyHistoryDefaults(val, base.workflowType, base.title, base)
      if (hist.sourceLabel && val.trim().length >= 2) {
        setHintNote(hist.sourceLabel)
      }
      return hist.next
    })
  }

  function selectWorkflowType(nextType: WorkflowType) {
    setError('')
    setForm((prev) => {
      const nextTouched = prev.touched.includes('workflowType')
        ? prev.touched
        : [...prev.touched, 'workflowType']
      const base: DraftState = {
        ...prev,
        workflowType: nextType,
        touched: nextTouched,
      }
      return applyHistoryDefaults(base.brand, nextType, base.title, base).next
    })
  }

  function selectPriority(level: PriorityLevel) {
    setError('')
    setForm((prev) => {
      const nextTouched = Array.from(new Set([...prev.touched, 'priority']))
      return {
        ...prev,
        priority: level,
        deadlineAt: prev.touched.includes('deadlineAt')
          ? prev.deadlineAt
          : dateInput(now + prioritySlaHours(level) * hour),
        touched: nextTouched,
      }
    })
  }

  function toggleDept(dept: Owner) {
    setError('')
    setForm((prev) => {
      const exists = prev.selectedDepts.includes(dept)
      const nextDepts = exists
        ? prev.selectedDepts.filter((d) => d !== dept)
        : [...prev.selectedDepts, dept]
      return {
        ...prev,
        selectedDepts: nextDepts,
        touched: prev.touched.includes('selectedDepts')
          ? prev.touched
          : [...prev.touched, 'selectedDepts'],
      }
    })
  }

  function handleUndoInference() {
    if (!undoSnapshot) return
    setForm(undoSnapshot)
    setUndoSnapshot(null)
    setHintNote('')
  }

  function handleResetInferred() {
    const fresh = makeDefaultDraft(now)
    const parsed = file ? parseFilename(file.name, projects) : null
    if (parsed) {
      let next: DraftState = {
        ...fresh,
        title: parsed.title || '',
        workflowType: parsed.workflowType || fresh.workflowType,
        brand: parsed.brand || '',
        company: parsed.company || '',
        packSize: parsed.packSize || '',
        stageVersion: parsed.stageVersion || fresh.stageVersion,
        sku: parsed.sku || '',
        artworkChannel: parsed.artworkChannel || fresh.artworkChannel,
        priority: parsed.priority || fresh.priority,
      }
      next = applyHistoryDefaults(
        next.brand,
        next.workflowType,
        next.title,
        next,
      ).next
      setForm(next)
      setHintNote(
        parsed.matchedFrom.length
          ? `Re-inferred from filename · ${parsed.matchedFrom.join(' · ')}`
          : 'Reset to smart defaults',
      )
    } else {
      setForm(fresh)
      setHintNote('')
    }
    setUndoSnapshot(null)
  }

  function handleDiscard() {
    localStorage.removeItem(DRAFT_KEY)
    setFile(null)
    setFileError('')
    setError('')
    setHintNote('')
    setUndoSnapshot(null)
    setForm(makeDefaultDraft(now))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!marketing || busy) return
    setError('')

    const cleanTitle = form.title.trim()
    if (!cleanTitle) {
      setError('Enter a project title to launch.')
      titleInputRef.current?.focus()
      return
    }
    if (!form.brand.trim()) {
      setError('Enter or select a brand.')
      return
    }
    if (
      form.workflowType !== 'artwork' &&
      form.selectedDepts.length === 0
    ) {
      setMoreOpen(true)
      setError('Select at least one review department under More details.')
      return
    }
    if (form.attachmentLink.trim()) {
      if (
        !URL.canParse(form.attachmentLink.trim()) ||
        new URL(form.attachmentLink.trim()).protocol !== 'https:'
      ) {
        setMoreOpen(true)
        setError('External proof link must start with https://')
        return
      }
    }

    setBusy(true)
    try {
      const files = file ? await attachment(file) : {}
      const category = categoryForChannel(form.artworkChannel)
      const assignedApprovers: Partial<Record<Owner, ApproverInfo>> = {}
      if (form.workflowType === 'artwork') {
        assignedApprovers.Design = form.approvers.Design || DEFAULT_APPROVERS.Design
      }
      for (const d of form.selectedDepts) {
        assignedApprovers[d] = form.approvers[d] || DEFAULT_APPROVERS[d]
      }
      const deliverables =
        form.deliverables.trim() ||
        (form.packSize.trim() ? `${form.packSize.trim()} Artwork` : 'Master artwork')

      // Ensure deadline is in the future when submitted
      const parsedDueMs = Date.parse(form.deadlineAt + '+03:00')
      const safeDeadline =
        Number.isFinite(parsedDueMs) && parsedDueMs > Date.now()
          ? form.deadlineAt
          : dateInput(Date.now() + prioritySlaHours(form.priority) * hour)

      await save({
        kind: 'create',
        fields: {
          title: cleanTitle,
          category,
          deliverables,
          company: form.company.trim(),
          brand: form.brand.trim(),
          sku: form.sku.trim(),
          supplier: form.supplier.trim(),
          packSize: form.packSize.trim(),
          productCategory: form.productCategory.trim(),
          received: form.receivedAt,
          deadline: safeDeadline,
          remarks: form.remarks.trim(),
          urgent:
            form.priority === 'Urgent' || form.priority === 'High' ? 'on' : '',
        },
        owners: form.selectedDepts,
        ...files,
        meta: {
          workflowType: form.workflowType,
          artworkSubtype:
            form.workflowType === 'artwork' ? form.artworkSubtype : undefined,
          proofSubtype:
            form.workflowType !== 'artwork' ? form.proofSubtype : undefined,
          priority: form.priority,
          packSize: form.packSize.trim() || undefined,
          stageVersion: form.stageVersion.trim() || 'v.1',
          productCategory: form.productCategory.trim() || undefined,
          artworkChannel: form.artworkChannel,
          selectedReviewDepts: form.selectedDepts,
          assignedApprovers,
          attachmentFileName: file?.name,
          attachmentLink: form.attachmentLink.trim() || undefined,
          remarks: form.remarks.trim() || undefined,
          initiator: user.name,
        },
      })
      localStorage.removeItem(DRAFT_KEY)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch workflow')
    } finally {
      setBusy(false)
    }
  }

  const activeType =
    WORKFLOW_OPTIONS.find((w) => w.id === form.workflowType) ||
    WORKFLOW_OPTIONS[0]
  const parsedDueMs = Date.parse(form.deadlineAt + '+03:00')
  const dueDisplay = Number.isFinite(parsedDueMs)
    ? date(parsedDueMs, true)
    : `${prioritySlaHours(form.priority)}h`
  const routeText =
    form.workflowType === 'artwork'
      ? `Design Studio · ${form.approvers.Design?.userName || 'Nazir Abbas'}`
      : form.selectedDepts.length
        ? form.selectedDepts.join(', ')
        : 'Select reviewers'
  const category = categoryForChannel(form.artworkChannel)

  // Read-only Admin state (keeps centered + navigation symmetry intact)
  if (!marketing) {
    return (
      <div className="nw-page">
        <div className="nw-topbar">
          <button type="button" className="nw-back" onClick={back}>
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <h2>New Project</h2>
          <div className="nw-topbar-right" />
        </div>
        <div className="nw-readonly">
          <Lock size={26} strokeWidth={1.6} />
          <h2>Marketing access required</h2>
          <p>
            You are currently viewing ARTFLOW in read-only {user.role} mode.
            {user.demo
              ? ' Switch to the Marketing demo to create and launch workflows.'
              : ' Ask a Marketing coordinator to launch new artwork requests.'}
          </p>
          <div className="nw-readonly-actions">
            {user.demo && (
              <button
                type="button"
                className="nw-launch-btn"
                onClick={() => {
                  sessionStorage.demoRole = 'Marketing'
                  location.reload()
                }}
              >
                Switch to Marketing demo
              </button>
            )}
            <button type="button" className="nw-ghost-btn" onClick={back}>
              Back to Home
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <form className="nw-page" onSubmit={handleSubmit} onPaste={handlePaste} noValidate>
      <div className="nw-topbar">
        <button type="button" className="nw-back" onClick={back}>
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>
        <div className="nw-title-group">
          <h2>New Project</h2>
          {hasContent && <span className="nw-draft-status">Draft saved</span>}
        </div>
        <div className="nw-topbar-right">
          {hasContent && (
            <button
              type="button"
              className="nw-text-btn"
              onClick={handleDiscard}
            >
              Discard
            </button>
          )}
        </div>
      </div>

      <div className="nw-layout">
        {/* Primary essential entry column */}
        <div className="nw-main">
          {/* 1. File drop / paste zone */}
          <div
            className={
              'nw-drop ' +
              (dragActive ? 'dragging ' : '') +
              (file ? 'has-file' : '')
            }
            role="button"
            tabIndex={0}
            aria-label={file ? `Attached file ${file.name}` : 'Drop or choose artwork file'}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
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
              accept="image/jpeg,image/png,image/webp,application/pdf"
              hidden
              onChange={handleFileChange}
            />
            {file ? (
              <div className="nw-file-row">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={file.name}
                    className="nw-file-thumb"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="nw-file-icon">
                    <FileText size={20} strokeWidth={1.7} />
                  </div>
                )}
                <div className="nw-file-meta">
                  <strong>{file.name}</strong>
                  <span>
                    {file.type === 'application/pdf' ? 'PDF' : 'Image'} ·{' '}
                    {formatBytes(file.size)} · Click to replace
                  </span>
                </div>
                <button
                  type="button"
                  className="nw-icon-clear"
                  aria-label="Remove file"
                  onClick={(e) => {
                    e.stopPropagation()
                    setFile(null)
                    setFileError('')
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="nw-drop-empty">
                <Upload size={19} strokeWidth={1.7} />
                <div>
                  <strong>Drop artwork or proof file</strong>
                  <span>
                    PDF, PNG, JPG, or paste · auto-fills details from filename
                  </span>
                </div>
              </div>
            )}
          </div>
          {fileError && (
            <p className="nw-inline-err" role="alert">
              <AlertCircle size={14} /> {fileError}
            </p>
          )}

          {/* 2. Title with smart history suggestions */}
          <div className="nw-field">
            <label htmlFor="nw-title">Title</label>
            <div className="nw-combo">
              <input
                ref={titleInputRef}
                id="nw-title"
                type="text"
                autoComplete="off"
                placeholder="e.g. Al Rai Corn Oil 1.8L Front Label"
                value={form.title}
                onChange={(e) => handleTitleChange(e.target.value)}
                onFocus={() => setTitleFocused(true)}
                onBlur={() => setTimeout(() => setTitleFocused(false), 140)}
              />
              {titleFocused && titleMatches.length > 0 && (
                <div className="nw-dropdown" role="listbox">
                  {titleMatches.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="nw-option"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        pickTitleHistory(p)
                      }}
                    >
                      <strong>{p.title}</strong>
                      <span>
                        {[p.brand, p.category, p.sku]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 3. Workflow type 4-way segmented control */}
          <div className="nw-field">
            <span className="nw-label" id="nw-type-label">
              Type
            </span>
            <div
              className="nw-segmented"
              role="radiogroup"
              aria-labelledby="nw-type-label"
            >
              {WORKFLOW_OPTIONS.map((opt) => {
                const active = form.workflowType === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={active ? 'active' : ''}
                    onClick={() => selectWorkflowType(opt.id)}
                  >
                    {opt.short}
                  </button>
                )
              })}
            </div>
            <span className="nw-field-hint">
              {activeType.hint} · {activeType.routeLabel}
            </span>
          </div>

          {/* 4. Brand combobox */}
          <div className="nw-field">
            <label htmlFor="nw-brand">Brand</label>
            <div className="nw-combo">
              <input
                id="nw-brand"
                type="text"
                autoComplete="off"
                placeholder="Select or type brand (e.g. AL RAI, ZAIN)"
                value={form.brand}
                onChange={(e) => handleBrandChange(e.target.value, true)}
                onFocus={() => setBrandFocused(true)}
                onBlur={() => setTimeout(() => setBrandFocused(false), 140)}
              />
              {brandFocused && brandMatches.length > 0 && (
                <div className="nw-dropdown" role="listbox">
                  {brandMatches.map((b) => (
                    <button
                      key={b}
                      type="button"
                      className="nw-option"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        handleBrandChange(b, true)
                        setBrandFocused(false)
                      }}
                    >
                      <strong>{b}</strong>
                      <span>
                        {projects.find(
                          (p) => p.brand.toLowerCase() === b.toLowerCase(),
                        )?.company || 'Preset brand'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Subtle attribution line (unboxed, zero pills) */}
          {hintNote && (
            <div className="nw-attribution" role="status">
              <Check size={14} />
              <span>{hintNote}</span>
              {undoSnapshot && (
                <button
                  type="button"
                  className="nw-inline-link"
                  onClick={handleUndoInference}
                >
                  Undo
                </button>
              )}
            </div>
          )}

          {/* Progressive disclosure: More details */}
          <div className="nw-disclosure">
            <button
              type="button"
              className="nw-disclosure-toggle"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span>More details</span>
              {!moreOpen && (
                <span className="nw-disclosure-preview">
                  {[
                    category,
                    form.packSize,
                    form.stageVersion,
                    form.priority,
                    form.sku,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
              <ChevronDown
                size={16}
                className={moreOpen ? 'rotated' : ''}
              />
            </button>

            {moreOpen && (
              <div className="nw-advanced">
                <div className="nw-grid-2">
                  <div className="nw-field">
                    <label htmlFor="nw-channel">Channel</label>
                    <select
                      id="nw-channel"
                      value={form.artworkChannel}
                      onChange={(e) =>
                        updateField('artworkChannel', e.target.value)
                      }
                    >
                      {CHANNEL_OPTIONS.map((c) => (
                        <option key={c.label} value={c.label}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-company">Company</label>
                    <input
                      id="nw-company"
                      list="nw-company-list"
                      placeholder="e.g. Zad Holding"
                      value={form.company}
                      onChange={(e) => updateField('company', e.target.value)}
                    />
                    <datalist id="nw-company-list">
                      {knownCompanies.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="nw-grid-3">
                  <div className="nw-field">
                    <label htmlFor="nw-sku">SKU / Code</label>
                    <input
                      id="nw-sku"
                      className="nw-tabular"
                      placeholder="Optional"
                      value={form.sku}
                      onChange={(e) => updateField('sku', e.target.value)}
                    />
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-pack">Pack size</label>
                    <input
                      id="nw-pack"
                      list="nw-pack-list"
                      placeholder="e.g. 500 ml"
                      value={form.packSize}
                      onChange={(e) => updateField('packSize', e.target.value)}
                    />
                    <datalist id="nw-pack-list">
                      {PACK_SIZE_PRESETS.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-version">Version</label>
                    <input
                      id="nw-version"
                      className="nw-tabular"
                      placeholder="v.1"
                      value={form.stageVersion}
                      onChange={(e) =>
                        updateField('stageVersion', e.target.value)
                      }
                    />
                  </div>
                </div>

                <div className="nw-grid-2">
                  <div className="nw-field">
                    <label htmlFor="nw-supplier">Supplier</label>
                    <input
                      id="nw-supplier"
                      list="nw-supplier-list"
                      placeholder="Optional"
                      value={form.supplier}
                      onChange={(e) => updateField('supplier', e.target.value)}
                    />
                    <datalist id="nw-supplier-list">
                      {knownSuppliers.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-prodcat">Product line</label>
                    <input
                      id="nw-prodcat"
                      list="nw-prodcat-list"
                      placeholder="e.g. Cooking Oil"
                      value={form.productCategory}
                      onChange={(e) =>
                        updateField('productCategory', e.target.value)
                      }
                    />
                    <datalist id="nw-prodcat-list">
                      {PRODUCT_CATEGORY_PRESETS.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="nw-field">
                  <label htmlFor="nw-deliverables">Deliverables</label>
                  <input
                    id="nw-deliverables"
                    placeholder="Comma-separated (default: Master artwork)"
                    value={form.deliverables}
                    onChange={(e) =>
                      updateField('deliverables', e.target.value)
                    }
                  />
                </div>

                <div className="nw-field">
                  <span className="nw-label">Priority & SLA</span>
                  <div className="nw-segmented nw-segmented-3">
                    {(['Normal', 'High', 'Urgent'] as PriorityLevel[]).map(
                      (lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={form.priority === lvl}
                          className={form.priority === lvl ? 'active' : ''}
                          onClick={() => selectPriority(lvl)}
                        >
                          {lvl} · {prioritySlaHours(lvl)}h
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <div className="nw-grid-2">
                  <div className="nw-field">
                    <label htmlFor="nw-received">Received</label>
                    <input
                      id="nw-received"
                      className="nw-tabular"
                      type="datetime-local"
                      step="1"
                      value={form.receivedAt}
                      onChange={(e) =>
                        updateField('receivedAt', e.target.value)
                      }
                    />
                  </div>
                  <div className="nw-field">
                    <label htmlFor="nw-deadline">Deadline</label>
                    <input
                      id="nw-deadline"
                      className="nw-tabular"
                      type="datetime-local"
                      step="1"
                      value={form.deadlineAt}
                      onChange={(e) =>
                        updateField('deadlineAt', e.target.value)
                      }
                    />
                  </div>
                </div>

                <div className="nw-field">
                  <span className="nw-label">
                    {form.workflowType === 'artwork'
                      ? 'Review departments (after Design upload)'
                      : 'Parallel review departments'}
                  </span>
                  <div className="nw-dept-grid">
                    {REVIEWABLE_DEPTS.map((dept) => {
                      const active = form.selectedDepts.includes(dept)
                      return (
                        <button
                          key={dept}
                          type="button"
                          aria-pressed={active}
                          className={active ? 'active' : ''}
                          onClick={() => toggleDept(dept)}
                        >
                          <span>{dept}</span>
                          <small>{form.approvers[dept]?.userName}</small>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="nw-field">
                  <label htmlFor="nw-link">External proof link (HTTPS)</label>
                  <input
                    id="nw-link"
                    type="url"
                    placeholder="https://..."
                    value={form.attachmentLink}
                    onChange={(e) =>
                      updateField('attachmentLink', e.target.value)
                    }
                  />
                </div>

                <div className="nw-field">
                  <label htmlFor="nw-remarks">Brief / notes</label>
                  <textarea
                    id="nw-remarks"
                    rows={3}
                    placeholder="Pantone check, barcode update, Arabic panel notes..."
                    value={form.remarks}
                    onChange={(e) => updateField('remarks', e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Secondary live summary surface */}
        <aside className="nw-summary" aria-label="Workflow summary">
          <div className="nw-summary-card">
            <div className="nw-summary-preview">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={file?.name || 'Artwork preview'}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="nw-summary-fallback">
                  <FileText size={28} strokeWidth={1.3} />
                  <span>{file ? file.name : 'No file attached'}</span>
                </div>
              )}
            </div>

            <div className="nw-summary-body">
              <h2>{form.title.trim() || 'Untitled workflow'}</h2>
              <p className="nw-summary-sub">
                {[form.brand.trim() || 'Brand not set', category, form.stageVersion]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <dl className="nw-facts">
                <div>
                  <dt>Type</dt>
                  <dd>{activeType.label}</dd>
                </div>
                <div>
                  <dt>Route</dt>
                  <dd>{routeText}</dd>
                </div>
                <div>
                  <dt>Due</dt>
                  <dd className="nw-tabular">
                    {dueDisplay} · {form.priority}
                  </dd>
                </div>
                {form.company && (
                  <div>
                    <dt>Company</dt>
                    <dd>{form.company}</dd>
                  </div>
                )}
                {form.sku && (
                  <div>
                    <dt>SKU</dt>
                    <dd className="nw-tabular">{form.sku}</dd>
                  </div>
                )}
                {form.packSize && (
                  <div>
                    <dt>Pack</dt>
                    <dd className="nw-tabular">{form.packSize}</dd>
                  </div>
                )}
                {form.supplier && (
                  <div>
                    <dt>Supplier</dt>
                    <dd>{form.supplier}</dd>
                  </div>
                )}
              </dl>

              {error && (
                <p className="nw-summary-err" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </p>
              )}

              <button
                type="submit"
                className="nw-launch-btn"
                disabled={busy}
              >
                {busy ? 'Launching…' : 'Launch workflow'}
              </button>

              {touchedSet.size > 0 && (
                <button
                  type="button"
                  className="nw-reset-btn"
                  onClick={handleResetInferred}
                >
                  <RotateCcw size={13} />
                  <span>Reset smart defaults</span>
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile sticky launch bar sitting cleanly above the 5-slot bottom nav */}
      <div className="nw-mobile-bar">
        {error && (
          <p className="nw-mobile-err" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="nw-launch-btn" disabled={busy}>
          {busy ? 'Launching…' : 'Launch workflow'}
        </button>
      </div>
    </form>
  )
}
