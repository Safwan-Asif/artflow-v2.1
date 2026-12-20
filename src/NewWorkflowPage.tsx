import { BatchPanel } from './BatchPanel'
import { startBatch, batchCommand, inspectBatch, type Batch } from './batch'
import type { ExtractedWorkflow } from '../server/extractWorkflow'
import { officialCode } from './libraryData'
import {
  activeMatch,
  candidates,
  productLabel,
  sameProduct,
} from './productMatch'
import { DraftTools } from './WorkflowTools'
import {
  key,
  stages,
  types,
  type Directory,
  type Start,
  type ProductRow,
} from './libraryData'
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
  Upload,
  Mic,
  Square,
  RotateCcw,
  Lock,
  Check,
  AlertCircle,
  X,
  FileText,
  Film,
  Music,
  Paperclip,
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
import { mediaTypes } from './domain'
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
  getHistoryDefaults,
  inferBrandFromText,
  matchTitleHistory,
  parseFilename,
  prioritySlaHours,
  type FilenameInference,
} from './smartDefaults'
import './newWorkflow.css'

const DRAFT_KEY = 'artflow_new_workflow_draft_v2'

export type DraftState = {
  batch?: Batch
  productId?: string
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileKindLabel(mime: string, name: string): string {
  if (mime.startsWith('image/')) return 'Image'
  if (mime === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) {
    return 'PDF'
  }
  if (mime.startsWith('video/')) return 'Video'
  if (mime.startsWith('audio/')) return 'Audio'
  return 'File'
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
        <FileText size={17} />
      ) : file.type.startsWith('video/') ? (
        <Film size={17} />
      ) : file.type.startsWith('audio/') ? (
        <Music size={17} />
      ) : (
        <Paperclip size={17} />
      )}
    </span>
  )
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

type SpeechRecognitionResultItem = {
  isFinal: boolean
  0: { transcript: string }
}

type SpeechRecognitionEventLike = {
  results: ArrayLike<SpeechRecognitionResultItem>
}

type SpeechRecognitionErrorEventLike = {
  error: string
}

type SpeechRecognitionLike = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type Props = {
  directory: Directory
  start?: Start
  user: User
  projects: Project[]
  now: number
  back: () => void
  onSwitchAccount?: () => void
  extract?: (request: string) => Promise<WorkflowExtractionResult>
  save: (c: Command) => Promise<void>
}

export function NewWorkflowPage({
  directory,
  start,
  user,
  projects,
  now,
  back,
  onSwitchAccount,
  extract,
  save,
}: Props) {
  const marketing = user.role === 'Marketing'
  const draftKey = start
    ? DRAFT_KEY +
      JSON.stringify([start.product.id, start.supplier, start.component])
    : DRAFT_KEY
  function productFields(p: ProductRow) {
    return {
      productId: p.productId,
      productMode: 'existing' as const,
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
  const [form, setForm] = useState<DraftState>(() => {
    const draft = loadDraft(now, draftKey)
    if (!start || draft.title || draft.request || draft.sku) return draft
    const fields = {
      ...productFields(start.product),
      supplier: start.supplier,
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
  function findProducts(sku: string) {
    return sku.trim()
      ? directory.products.filter((p) => key(p.sku) === key(sku))
      : []
  }

  const [step, setStep] = useState(0)
  const [media, setMedia] = useState<File[]>([])
  const file = media[0]
  const hasArtwork =
    form.workflowType === 'artwork' && !!(file || form.attachmentLink.trim())
  const awaitingDesign =
    form.workflowType === 'artwork' && (!hasArtwork || form.designFirst)
  const [notice, setNotice] = useState('')
  const [recording, setRecording] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const baseRequestRef = useRef('')
  const captureInputRef = useRef<HTMLTextAreaElement>(null)

  function stopRecording() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore stop errors when already inactive
      }
      recognitionRef.current = null
    }
    setRecording(false)
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop()
    }
  }, [])

  function toggleRecording() {
    if (recording) {
      stopRecording()
      setNotice('Voice recording stopped.')
      return
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition
    if (!RecognitionCtor) {
      setNotice(
        'Voice recording is unavailable in this browser. Type or paste your request instead.',
      )
      captureInputRef.current?.focus()
      return
    }

    setNotice('')
    setError('')
    baseRequestRef.current = form.request.trimEnd()

    const recognition = new RecognitionCtor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = navigator.language || 'en-US'

    recognition.onresult = (ev) => {
      let finalChunk = ''
      let interimChunk = ''
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i]
        const transcript = res[0]?.transcript || ''
        if (res.isFinal) finalChunk += transcript
        else interimChunk += transcript
      }
      const spoken = [finalChunk.trim(), interimChunk.trim()]
        .filter(Boolean)
        .join(' ')
      const prefix = baseRequestRef.current
      const joined =
        prefix && spoken ? `${prefix}\n${spoken}` : prefix || spoken
      updateField('request', joined)
    }

    recognition.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setNotice(
          'Microphone permission denied. Allow microphone access or type your request.',
        )
      } else if (ev.error === 'audio-capture') {
        setNotice(
          'No microphone detected. Check your audio input or type your request.',
        )
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setNotice(
          'Voice recognition interrupted. You can continue typing or record again.',
        )
      }
      recognitionRef.current = null
      setRecording(false)
    }

    recognition.onend = () => {
      recognitionRef.current = null
      setRecording(false)
    }

    try {
      recognition.start()
      recognitionRef.current = recognition
      setRecording(true)
    } catch {
      recognitionRef.current = null
      setRecording(false)
      setNotice(
        'Could not start voice recording. Type or paste your request instead.',
      )
    }
  }

  function move(n: number) {
    if (n !== 0) stopRecording()
    setError('')
    setStep(n)
    requestAnimationFrame(() =>
      document.querySelector('.nw-page')?.scrollIntoView({ block: 'start' }),
    )
  }

  async function identify() {
    stopRecording()
    const rawText = form.request.trim()
    if (!rawText) {
      if (form.title.trim() || form.sku.trim() || file) {
        move(1)
        return
      }
      setNotice('Paste an email, scribble a note, or tap Record first.')
      captureInputRef.current?.focus()
      return
    }

    setExtracting(true)
    setNotice('')
    setError('')
    try {
      const result: WorkflowExtractionResult = extract
        ? await extract(rawText)
        : await (async () => {
            const res = await fetch('/api/workflow/extract', {
              method: 'POST',
              headers: {
                'X-Artflow': '1',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ request: rawText }),
            })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw Error(body.error || 'Extraction failed')
            return body as WorkflowExtractionResult
          })()

      const ext = result.extracted || {}
      const attribution =
        result.source === 'deepseek'
          ? 'DeepSeek · ' + (result.model || 'extracted')
          : 'Local rules · DeepSeek ' + (result.diagnostic || 'unavailable')
      if (
        result.products &&
        result.products.length > 1 &&
        category === 'Labels' &&
        !form.batch
      ) {
        const base = {
          ...form,
          workflowType: form.touched.includes('workflowType')
            ? form.workflowType
            : ext.workflowType || form.workflowType,
          supplier: form.supplier || ext.supplier || '',
          priority: ext.priority || form.priority,
          selectedDepts: ext.selectedDepts?.length
            ? ext.selectedDepts
            : form.selectedDepts,
          remarks: ext.remarks || form.request,
          proofSubtype: ext.proofSubtype || form.proofSubtype,
          artworkSubtype: ext.artworkSubtype || form.artworkSubtype,
          deadlineAt: dateInput(
            now +
              (ext.deadlineHours ??
                prioritySlaHours(ext.priority || form.priority)) *
                hour,
          ),
        }
        const batch = startBatch(
          base,
          directory,
          media,
          result.products,
          attribution,
        )
        setForm({ ...base, batch })
        move(1)
        return
      }
      const locked = new Set(form.touched)
      const nextSku = !locked.has('sku') && ext.sku ? ext.sku : form.sku
      if (
        locked.has('sku') &&
        form.sku &&
        ext.sku &&
        key(form.sku) !== key(ext.sku)
      ) {
        throw Error(
          'The request and selected Itemcode differ. Check both before continuing.',
        )
      }
      const libMatches = pending
        ? []
        : form.productId
          ? matches
          : nextSku
            ? findProducts(nextSku)
            : []
      const product = libMatches.length === 1 ? libMatches[0] : undefined

      setUndoSnapshot(form)
      setForm((prev) => {
        const next: DraftState = { ...prev }
        const applyStr = (field: keyof DraftState, val: string | undefined) => {
          if (val && !locked.has(field)) {
            ;(next as Record<string, unknown>)[field] = val
          }
        }

        if (!pending && !form.productId)
          applyStr('sku', ext.sku || product?.sku)
        if (product && !prev.productId)
          Object.assign(next, productFields(product))
        if (!pending && !product && !locked.has('sku') && ext.sku)
          next.productMode = 'new'
        applyStr('title', product?.title || ext.title)
        applyStr('brand', product?.brand || ext.brand)
        applyStr('company', product?.company || ext.company)
        applyStr('packSize', product?.pack || ext.packSize)
        applyStr('productCategory', product?.category || ext.productCategory)
        applyStr('deliverables', ext.deliverables || product?.packaging)
        applyStr('supplier', ext.supplier)
        applyStr('stageVersion', ext.stageVersion)
        applyStr('artworkChannel', ext.artworkChannel)
        applyStr('remarks', ext.remarks || rawText)

        if (ext.workflowType && !locked.has('workflowType')) {
          next.workflowType = ext.workflowType
        }
        if (ext.artworkSubtype && !locked.has('artworkSubtype')) {
          next.artworkSubtype = ext.artworkSubtype
        }
        if (ext.proofSubtype && !locked.has('proofSubtype')) {
          next.proofSubtype = ext.proofSubtype
        }
        if (ext.priority && !locked.has('priority')) {
          next.priority = ext.priority
        }
        if (ext.selectedDepts?.length && !locked.has('selectedDepts')) {
          next.selectedDepts = ext.selectedDepts
        }

        const withHistory = applyHistoryDefaults(
          next.brand,
          next.workflowType,
          next.title,
          {
            ...next,
            touched: [
              ...next.touched,
              ...Object.keys(ext),
              ...(product ? Object.keys(productFields(product)) : []),
            ],
          },
        ).next
        withHistory.touched = next.touched

        if (!locked.has('deadlineAt')) {
          const hrs =
            ext.deadlineHours ?? prioritySlaHours(withHistory.priority)
          withHistory.deadlineAt = dateInput(now + hrs * hour)
        }

        if (ext.supplier && !locked.has('supplier'))
          withHistory.supplier =
            knownSuppliers.find((s) => key(s) === key(ext.supplier!)) ||
            ext.supplier
        if (ext.selectedDepts?.length && !locked.has('selectedDepts'))
          withHistory.selectedDepts = ext.selectedDepts
        return withHistory
      })

      setHintNote(attribution)
      move(1)
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Could not extract request details. Try again or enter manually.',
      )
    } finally {
      setExtracting(false)
    }
  }
  const pending =
    categoryForChannel(form.artworkChannel) === 'Labels' &&
    form.productMode === 'pending'
  const matches = form.productId
    ? directory.products.filter((p) => p.productId === form.productId)
    : findProducts(form.sku)
  const matched = matches.length === 1 ? matches[0] : undefined
  const supplierHistory = (matched?.journeys || [])
    .filter(
      (j) =>
        form.workflowType === 'artwork' ||
        key(j.supplier) === key(form.supplier),
    )
    .flatMap((j) => j.history)
    .sort((a, b) => b.at - a.at)
  const stageIndex = types.indexOf(form.workflowType)
  const previousVersion = Math.max(
    0,
    ...(matched?.journeys || [])
      .filter((j) => stageIndex === 1 || key(j.supplier) === key(form.supplier))
      .flatMap((j) => j.history)
      .filter((h) => h.approved && h.stage === stageIndex - 1)
      .map((h) => h.number),
  )
  const lastVersion = Math.max(
    0,
    ...supplierHistory
      .filter((s) => s.stage === types.indexOf(form.workflowType))
      .map((s) => s.number),
  )
  const description = {
    title: form.title,
    brand: form.brand,
    company: form.company,
    pack: form.packSize,
    variant: form.variant,
    packaging: form.packaging || '',
  }
  const duplicate = matched
    ? undefined
    : directory.products.find((p) => sameProduct(description, p))
  const suggestions = matched
    ? []
    : duplicate
      ? [duplicate]
      : candidates(description, directory.products)
  const conflict =
    categoryForChannel(form.artworkChannel) === 'Labels' &&
    matched &&
    activeMatch(projects, matched, form.supplier, form.workflowType)
  const [confirmed, confirm] = useState('')
  const [lookup, setLookup] = useState('')
  const [draftId, setDraftId] = useState(form.draftId)
  const [titleFocused, setTitleFocused] = useState(false)
  const [brandFocused, setBrandFocused] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [fileError, setFileError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [hintNote, setHintNote] = useState<string>('')
  const [undoSnapshot, setUndoSnapshot] = useState<DraftState | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)

  const touchedSet = useMemo(() => new Set(form.touched), [form.touched])

  const knownBrands = [
    ...new Set([
      ...collectKnownBrands(projects),
      ...directory.products.map((p) => p.brand).filter(Boolean),
    ]),
  ]
  const knownCompanies = [
    ...new Set([
      ...collectKnownCompanies(projects),
      ...directory.products.map((p) => p.company).filter(Boolean),
    ]),
  ]
  const knownSuppliers = directory.suppliers.map((s) => s.name)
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
    !!form.batch ||
    Boolean(form.request.trim()) ||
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
        form.request.trim() ||
        form.title.trim() ||
        form.brand.trim() ||
        form.sku.trim() ||
        form.remarks.trim() ||
        form.attachmentLink.trim()
      if (form.batch || hasDraftData || media.length) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            ...form,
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
  }, [form, marketing, draftKey, draftId, media])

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

    if (
      !locked.has('company') &&
      suggestion.company &&
      suggestion.company !== next.company
    ) {
      next.company = suggestion.company
      appliedCount++
    }
    if (
      !locked.has('supplier') &&
      suggestion.supplier &&
      suggestion.supplier !== next.supplier
    ) {
      next.supplier = suggestion.supplier
      appliedCount++
    }
    if (
      !locked.has('artworkChannel') &&
      suggestion.artworkChannel &&
      suggestion.artworkChannel !== next.artworkChannel
    ) {
      next.artworkChannel = suggestion.artworkChannel
      appliedCount++
    }
    if (
      !locked.has('productCategory') &&
      suggestion.productCategory &&
      suggestion.productCategory !== next.productCategory
    ) {
      next.productCategory = suggestion.productCategory
      appliedCount++
    }
    if (
      !locked.has('priority') &&
      suggestion.priority &&
      suggestion.priority !== next.priority
    ) {
      next.priority = suggestion.priority
      if (!locked.has('deadlineAt')) {
        next.deadlineAt = dateInput(now + suggestion.slaHours * hour)
      }
      appliedCount++
    }
    if (!locked.has('selectedDepts') && suggestion.reviewDepts.length) {
      next.selectedDepts = suggestion.reviewDepts
    }
    if (!locked.has('approvers'))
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
      if (!locked.has('company') && parsed.company)
        next.company = parsed.company
      if (!locked.has('packSize') && parsed.packSize) {
        next.packSize = parsed.packSize
      }
      if (!locked.has('stageVersion') && parsed.stageVersion) {
        next.stageVersion = parsed.stageVersion
      }
      if (!pending && !prev.productId && !locked.has('sku') && parsed.sku) {
        next.sku = parsed.sku
        next.productMode = findProducts(parsed.sku).length ? 'existing' : 'new'
      }
      if (!locked.has('artworkChannel') && parsed.artworkChannel) {
        next.artworkChannel = parsed.artworkChannel
      }
      if (!locked.has('priority') && parsed.priority) {
        next.priority = parsed.priority
        if (!locked.has('deadlineAt')) {
          next.deadlineAt = dateInput(
            now + prioritySlaHours(parsed.priority) * hour,
          )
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
      setHintNote(
        `Pre-filled from filename · ${parsed.matchedFrom.join(' · ')}`,
      )
    } else {
      setHintNote('Title cleaned from filename')
    }
  }

  async function acceptFiles(list: FileList | null) {
    if (!list?.length) return
    if (Array.from(list).some((f) => f.size > 5 * 1024 * 1024)) {
      setFileError('Use the external proof link for files over 5 MB.')
      return
    }
    const incoming = Array.from(list)
    const emails = incoming.filter((f) => /\.(msg|eml)$/i.test(f.name))
    if (emails.length) {
      try {
        if (emails.length > 1)
          throw Error('Choose one email for this workflow.')
        const { mailText } = await import('./mailIntake')
        const text = await mailText(emails[0])
        updateField('request', [form.request, text].filter(Boolean).join('\n'))
        setNotice(
          'Email text imported. Review before extraction and attach proof files separately.',
        )
        setFileError('')
      } catch (e) {
        setFileError(String(e))
        return
      }
    }
    const added = incoming.filter((f) => !emails.includes(f))
    if (!added.length) return
    const next = [...media, ...added]
    if (
      next.length > 10 ||
      next.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024 ||
      next.some((f) => !f.size || !mediaTypes.includes(f.type))
    ) {
      setFileError('Choose up to 10 non-empty supported files, 8 MB total.')
      return
    }
    updateField('missingFiles', undefined, false)
    setMedia(next)
    setFileError('')
    if (!file && !form.batch)
      applyFilenameInference(parseFilename(next[0].name, projects))
  }
  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    acceptFiles(e.target.files)
    e.target.value = ''
  }
  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragActive(false)
    acceptFiles(e.dataTransfer.files)
  }
  function handlePaste(e: ClipboardEvent<HTMLFormElement>) {
    if (step === 0) acceptFiles(e.clipboardData.files)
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
        approvers: locked.has('approvers')
          ? prev.approvers
          : {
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
      const hist = applyHistoryDefaults(
        val,
        base.workflowType,
        base.title,
        base,
      )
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
    setLookup('')
    setForm(undoSnapshot)
    setUndoSnapshot(null)
    setHintNote('')
  }

  function handleResetInferred() {
    setLookup('')
    confirm('')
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
        productMode:
          parsed.sku && !findProducts(parsed.sku).length ? 'new' : 'existing',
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
    stopRecording()
    localStorage.removeItem(draftKey)
    setMedia([])
    setNotice('')
    move(0)
    setFileError('')
    setError('')
    setHintNote('')
    setUndoSnapshot(null)
    setDraftId(undefined)
    setLookup('')
    confirm('')
    setForm(makeDefaultDraft(now))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (step !== 2 || !marketing || busy) return
    setError('')

    if (form.batch) {
      if (
        !e.currentTarget.querySelector<HTMLInputElement>('.bt-bottom input')
          ?.checked
      ) {
        setError('Confirm the batch before launching.')
        return
      }
      setBusy(true)
      try {
        await save(
          await batchCommand(
            form.batch,
            directory,
            projects,
            media,
            attachment,
            draftId,
          ),
        )
        localStorage.removeItem(draftKey)
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : 'Unable to launch batch. Retry from this draft.',
        )
      } finally {
        setBusy(false)
      }
      return
    }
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
    if (form.missingFiles?.length && !file) {
      setError('Return to Capture to restore or remove missing attachments.')
      return
    }
    if (!readyForReview) {
      setError('Check product details on Identify.')
      return
    }
    if (conflict && confirmed !== conflict.id) {
      setError('Acknowledge the active workflow before continuing.')
      return
    }
    if (!awaitingDesign && form.selectedDepts.length === 0) {
      setError('Select at least one review department for this proof.')
      return
    }
    if (reviewers.some((owner) => !form.approvers[owner]?.userName.trim())) {
      setError(
        'Enter a name for each selected department under Assign reviewers.',
      )
      return
    }
    if (form.attachmentLink.trim()) {
      if (
        !URL.canParse(form.attachmentLink.trim()) ||
        new URL(form.attachmentLink.trim()).protocol !== 'https:'
      ) {
        setError(
          'External proof link must start with https://. Edit in Capture.',
        )
        return
      }
    }

    setBusy(true)
    try {
      const files = file ? await attachment(file) : {}
      const category = categoryForChannel(form.artworkChannel)
      const assignedApprovers: Partial<Record<Owner, ApproverInfo>> = {}
      if (form.workflowType === 'artwork') {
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

      const received = Date.parse(form.receivedAt + '+03:00')
      const review =
        form.historical && !awaitingDesign && form.reviewAt
          ? Date.parse(form.reviewAt + '+03:00')
          : received
      if (!Number.isFinite(received) || received > Date.now()) {
        setError('Choose a received date up to now in Qatar time.')
        return
      }
      if (
        !Number.isFinite(review) ||
        review < received ||
        review > Date.now() ||
        parsedDueMs <= review
      ) {
        setError(
          'Review must start on or after receipt, no later than now and before the deadline.',
        )
        return
      }
      if (
        !Number.isFinite(parsedDueMs) ||
        (!form.historical && parsedDueMs <= Date.now())
      ) {
        setError('Choose a future deadline in Qatar time.')
        return
      }

      await save({
        kind: 'create',
        draftId,
        productId: category === 'Labels' ? matched?.productId : undefined,
        fields: {
          productMode: pending ? 'pending' : matched ? 'existing' : 'new',
          variant: form.variant || '',
          confirmActive: confirmed,
          title: cleanTitle,
          category,
          deliverables,
          company: form.company.trim(),
          brand: form.brand.trim(),
          sku:
            category === 'Labels'
              ? (matched?.sku ?? (pending ? '' : form.sku.trim()))
              : '',
          subcategory: matched?.subcategory || form.subcategory || '',
          packaging: matched?.packaging || form.packaging || '',
          supplier: form.supplier.trim(),
          packSize: form.packSize.trim(),
          productCategory: form.productCategory.trim(),
          received: form.receivedAt,
          review: form.reviewAt || form.receivedAt,
          deadline: form.deadlineAt,
          remarks: form.remarks.trim(),
          urgent:
            form.priority === 'Urgent' || form.priority === 'High' ? 'on' : '',
        },
        owners: form.selectedDepts,
        ...files,
        additionalFiles: await Promise.all(
          media.slice(1).map(async (f) => ({
            name: f.name,
            data: (await attachment(f)).file,
          })),
        ),
        meta: {
          historical: !!form.historical,
          designFirst: !!form.designFirst,
          workflowType: form.workflowType,
          artworkSubtype:
            form.workflowType === 'artwork' ? form.artworkSubtype : undefined,
          proofSubtype:
            form.workflowType !== 'artwork' ? form.proofSubtype : undefined,
          priority: form.priority,
          packSize: form.packSize.trim() || undefined,
          stageVersion: effectiveVersion,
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
      localStorage.removeItem(draftKey)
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
  const routeText = awaitingDesign
    ? `Design Studio · ${form.approvers.Design?.userName || 'Nazir Abbas'}`
    : form.selectedDepts.length
      ? form.selectedDepts.join(', ')
      : 'Select reviewers'
  const category = categoryForChannel(form.artworkChannel)

  // Read-only state (Admin / Guest)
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
              ? ' Sign in with the Marketing PIN to create and launch workflows.'
              : ' Ask a Marketing coordinator to launch new artwork requests.'}
          </p>
          <div className="nw-readonly-actions">
            {onSwitchAccount && (
              <button
                type="button"
                className="nw-launch-btn"
                onClick={onSwitchAccount}
              >
                Sign in as Marketing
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

  const reviewers = [
    ...new Set<Owner>([
      ...(awaitingDesign ? ['Design' as const] : []),
      ...form.selectedDepts,
    ]),
  ]
  const totalMediaBytes = media.reduce((sum, item) => sum + item.size, 0)
  const missingCode =
    category === 'Labels' &&
    !pending &&
    !matched &&
    (!officialCode(form.sku) || form.productMode !== 'new')
  const missingSpecs =
    category === 'Labels' &&
    pending &&
    (!form.packSize.trim() || !form.company.trim())
  const readyForReview = Boolean(
    !missingCode &&
    !missingSpecs &&
    form.title.trim() &&
    form.brand.trim() &&
    !(matched && form.productMode === 'new') &&
    (category !== 'Labels' || (!duplicate && (!form.productId || matched))),
  )
  const recommendedVersion = Math.max(lastVersion + 1, previousVersion)
  const effectiveVersion =
    !touchedSet.has('stageVersion') && form.stageVersion === 'v.1'
      ? 'v.' + recommendedVersion
      : form.stageVersion.trim() || 'v.1'
  function chooseProduct(p: ProductRow) {
    setLookup('')
    confirm('')
    setForm((prev) => ({
      ...prev,
      ...productFields(p),
      supplier: prev.touched.includes('supplier')
        ? prev.supplier
        : p.supplier || '',
      stageVersion: 'v.1',
      touched: [
        ...new Set([
          ...prev.touched.filter((k) => k !== 'stageVersion'),
          ...Object.keys(productFields(p)),
        ]),
      ],
    }))
  }
  const itemcodeField = (
    <div className="nw-field wf-products">
      {category === 'Labels' && (
        <div className="wf-options">
          {(['existing', 'new', 'pending'] as const).map((mode, i) => (
            <button
              type="button"
              key={mode}
              aria-pressed={(form.productMode || 'existing') === mode}
              onClick={() => {
                if ((form.productMode || 'existing') === mode) return
                setLookup('')
                confirm('')
                setForm((prev) => ({
                  ...prev,
                  productMode: mode,
                  productId: undefined,
                  sku: mode === 'new' && !matched ? lookup : '',
                  ...(matched
                    ? {
                        title: '',
                        company: '',
                        brand: '',
                        variant: '',
                        packSize: '',
                        packaging: '',
                        subcategory: '',
                        productCategory: '',
                        supplier: '',
                        deliverables: '',
                        stageVersion: 'v.1',
                      }
                    : {}),
                  touched: [
                    ...prev.touched.filter(
                      (k) =>
                        k !== 'sku' &&
                        (!matched || !(k in productFields(matched))),
                    ),
                    ...(mode === 'pending' || (mode === 'new' && lookup)
                      ? ['sku']
                      : []),
                  ],
                }))
              }}
            >
              {['Existing', 'New code', 'Code pending'][i]}
            </button>
          ))}
        </div>
      )}
      {pending ? (
        <small className="wf-pending">
          Item code pending · assign later in the project or Library
        </small>
      ) : (
        <>
          <label htmlFor="nw-sku">
            {form.productMode === 'new'
              ? 'New item code'
              : 'Item code or product name'}
          </label>
          <input
            id="nw-sku"
            autoComplete="off"
            placeholder="Search SKU, brand or description"
            value={lookup || (matched ? productLabel(matched) : form.sku)}
            onChange={(e) => {
              const value = e.target.value
              const found = findProducts(value)[0]
              if (found && form.productMode !== 'new') {
                chooseProduct(found)
                return
              }
              setLookup(value)
              setForm((prev) => ({
                ...prev,
                ...(matched && prev.productId
                  ? {
                      title: '',
                      company: '',
                      brand: '',
                      packSize: '',
                      packaging: '',
                      subcategory: '',
                      variant: '',
                      productCategory: '',
                      deliverables: '',
                    }
                  : {}),
                sku: prev.productMode === 'new' ? value : '',
                productId: undefined,
                touched: [
                  ...prev.touched.filter(
                    (k) =>
                      k !== 'sku' &&
                      (!matched || !(k in productFields(matched))),
                  ),
                  ...(value ? ['sku'] : []),
                ],
              }))
            }}
          />
          {lookup &&
            form.productMode !== 'new' &&
            directory.products
              .filter((p) =>
                key(
                  [p.title, p.brand, p.sku, productLabel(p)].join(' '),
                ).includes(key(lookup)),
              )
              .slice(0, 5)
              .map((p) => (
                <button
                  className="wf-match"
                  type="button"
                  key={p.id}
                  onClick={() => chooseProduct(p)}
                >
                  {productLabel(p)} · {p.title} · {p.company}
                </button>
              ))}
          {category === 'Labels' &&
            lookup &&
            form.productMode !== 'new' &&
            !matched && (
              <small>
                Select a match or choose New code to register this item.
              </small>
            )}
          {matched && form.productMode === 'new' && (
            <small className="wf-pending">
              This code exists.{' '}
              <button type="button" onClick={() => chooseProduct(matched)}>
                Use existing product
              </button>
            </small>
          )}
        </>
      )}
    </div>
  )
  return (
    <form
      className="nw-page"
      inert={busy}
      onSubmit={handleSubmit}
      onPaste={handlePaste}
      noValidate
    >
      <div className="nw-topbar">
        <div className="nw-title-group">
          <h2>New Project</h2>
          <p className="nw-subtitle">
            Capture a brief, attach proofs and launch
          </p>
        </div>

        <div
          className="nw-step-switch"
          role="tablist"
          aria-label="Project steps"
        >
          {['Capture', 'Identify', 'Review & Launch'].map((label, i) => {
            const disabled =
              busy ||
              (i === 2 &&
                (form.batch
                  ? !inspectBatch(form.batch, directory, projects, media).ready
                  : !readyForReview) &&
                step < 2)
            return (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={step === i}
                disabled={disabled}
                className={
                  step === i ? 'active' : step > i ? 'done' : undefined
                }
                onClick={() => {
                  if (!disabled) move(i)
                }}
              >
                <span className="nw-step-index">0{i + 1}</span>
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        <div className="nw-topbar-right">
          <DraftTools
            title={
              form.batch
                ? 'Batch · ' +
                  form.batch.rows.length +
                  ' SKUs · ' +
                  (form.batch.rows[0].title || form.batch.id)
                : undefined
            }
            form={form}
            files={media}
            activeId={draftId}
            hasContent={!!hasContent}
            saveId={setDraftId}
            restore={(draft, files, id) => {
              setForm({ ...makeDefaultDraft(now), ...draft, draftId: id })
              setMedia(files)
              setDraftId(id)
              confirm('')
              setLookup('')
              setHintNote('Marketing draft restored')
              move(0)
            }}
          />
          {hasContent && (
            <>
              <button
                type="button"
                className="nw-text-btn"
                onClick={handleDiscard}
              >
                Discard
              </button>
            </>
          )}
        </div>
      </div>

      {step === 0 && (
        <div className="nw-studio nw-studio-capture">
          <section className="nw-card">
            <div className="nw-card-head">
              <div>
                <h3>Brief &amp; Category</h3>
                <p>Choose a workflow channel and paste or record your notes.</p>
              </div>
            </div>
            <div className="nw-card-body">
              {start && form.sku && (
                <div className="nw-history-inline">
                  <strong>{form.sku}</strong>
                  <span aria-hidden="true">·</span>
                  <span>{form.title}</span>
                  <span aria-hidden="true">·</span>
                  <span>{form.supplier || 'Supplier unassigned'}</span>
                </div>
              )}
              <div className="nw-segmented" role="group" aria-label="Category">
                {CHANNEL_OPTIONS.map((o) => (
                  <button
                    disabled={!!form.batch}
                    key={o.label}
                    type="button"
                    aria-pressed={category === o.category}
                    className={category === o.category ? 'active' : ''}
                    onClick={() => updateField('artworkChannel', o.label)}
                  >
                    {o.category === 'Misc' ? o.label : o.category}
                  </button>
                ))}
              </div>
              <div className="wf-options">
                {WORKFLOW_OPTIONS.map((opt) => (
                  <button
                    disabled={!!form.batch}
                    key={opt.id}
                    type="button"
                    aria-pressed={form.workflowType === opt.id}
                    onClick={() => selectWorkflowType(opt.id)}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
              {category === 'Labels' && !form.batch && itemcodeField}
              {category === 'Labels' && !form.batch && matched && (
                <div className="nw-history-inline">
                  {matched.title} · {matched.journeys.length} supplier journeys
                </div>
              )}
              {form.batch && (
                <small className="wf-pending">
                  {form.batch.rows.length} SKUs · Adjust shared settings on
                  Identify. Attach more files here.
                </small>
              )}
              <div className="nw-field nw-field-grow">
                <div className="nw-label-row">
                  <label htmlFor="capture">Request brief</label>
                  {notice && (
                    <small className="nw-capture-note" role="status">
                      {notice}
                    </small>
                  )}
                </div>
                <div
                  className={
                    'nw-capture-box' + (recording ? ' is-recording' : '')
                  }
                >
                  <textarea
                    ref={captureInputRef}
                    id="capture"
                    rows={5}
                    placeholder="Paste a procurement email, scribble rough notes, or tap Record…"
                    readOnly={!!form.batch}
                    value={form.request}
                    onChange={(e) => updateField('request', e.target.value)}
                  />
                  <button
                    type="button"
                    className={
                      'nw-record-btn' + (recording ? ' is-recording' : '')
                    }
                    aria-pressed={recording}
                    onClick={toggleRecording}
                  >
                    {recording ? <Square size={12} /> : <Mic size={14} />}
                    <span>{recording ? 'Stop' : 'Record'}</span>
                  </button>
                </div>
              </div>
            </div>
            <div className="nw-card-foot">
              <button
                type="button"
                className="nw-ghost-btn"
                onClick={() => move(1)}
              >
                {form.batch ? 'Resume batch →' : 'Enter manually →'}
              </button>
              {form.batch && (
                <button
                  type="button"
                  className="nw-ghost-btn"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Remove the batch rows and keep the original brief and files?',
                      )
                    ) {
                      updateField('batch', undefined, false)
                      setDraftId(undefined)
                    }
                  }}
                >
                  Return to single SKU
                </button>
              )}
              {category === 'Labels' && !form.batch && (
                <button
                  className="nw-ghost-btn"
                  type="button"
                  disabled={extracting}
                  onClick={() => {
                    updateField(
                      'batch',
                      startBatch(form, directory, media),
                      false,
                    )
                    move(1)
                  }}
                >
                  + Add another SKU
                </button>
              )}
              {!form.batch && (
                <button
                  type="button"
                  className="nw-launch-btn"
                  disabled={extracting}
                  onClick={identify}
                >
                  {extracting ? 'Extracting…' : 'Extract details →'}
                </button>
              )}
            </div>
          </section>

          <section className="nw-card nw-card-attachments">
            <div className="nw-card-head">
              <div>
                <h3>Attachments &amp; Proof Links</h3>
                <p>Keep artwork proofs, briefs, and external links together.</p>
              </div>
              <span className="nw-meta-count nw-tabular">
                {media.length}/10 · {formatBytes(totalMediaBytes)} / 8 MB
              </span>
            </div>
            <div className="nw-card-body">
              <div
                className={
                  'nw-drop ' +
                  (dragActive ? 'dragging ' : '') +
                  (file ? 'has-file' : '')
                }
                role="button"
                tabIndex={0}
                aria-label={
                  file
                    ? `Attached file ${file.name}`
                    : 'Drop or choose artwork file'
                }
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
                  multiple
                  accept={[...mediaTypes, '.eml', '.msg'].join(',')}
                  hidden
                  onChange={handleFileChange}
                />
                <div className="nw-drop-empty">
                  <span className="nw-drop-badge" aria-hidden="true">
                    <Upload size={18} strokeWidth={1.8} />
                  </span>
                  <div>
                    <strong>Drop files, paste image, or browse</strong>
                    <span>
                      PDF, JPG, PNG, WebP, MP4, WebM, MP3, WAV · 5 MB each, 8 MB
                      total
                    </span>
                  </div>
                </div>
              </div>

              {form.missingFiles?.length && !file ? (
                <div className="wf-warning">
                  Reattach {form.missingFiles.join(', ')} or resume a saved
                  Marketing copy.
                  <button
                    type="button"
                    className="wf-link"
                    onClick={() =>
                      updateField('missingFiles', undefined, false)
                    }
                  >
                    Continue without files
                  </button>
                </div>
              ) : null}
              {fileError && (
                <p className="nw-inline-err" role="alert">
                  <AlertCircle size={14} />
                  <span>{fileError}</span>
                </p>
              )}

              <div className="nw-media-tray">
                {media.length === 0 ? (
                  <p className="nw-media-empty">
                    No files attached yet. Drag proofs above or press Ctrl+V to
                    paste artwork from your clipboard.
                  </p>
                ) : (
                  <div className="nw-media-list">
                    {media.map((f, i) => (
                      <div
                        className="nw-media-row"
                        key={`${f.name}-${f.size}-${i}`}
                      >
                        <AttachmentThumb file={f} />
                        <div className="nw-media-meta">
                          <strong>{f.name}</strong>
                          <span className="nw-tabular">
                            {fileKindLabel(f.type, f.name)} ·{' '}
                            {formatBytes(f.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="nw-icon-clear"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => {
                            setMedia(media.filter((_, j) => j !== i))
                            setFileError('')
                          }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="nw-card-foot nw-card-foot-stack">
              <div className="nw-field">
                <label htmlFor="nw-link">External proof link (HTTPS)</label>
                <input
                  id="nw-link"
                  type="url"
                  placeholder="https://drive.google.com/…"
                  value={form.attachmentLink}
                  onChange={(e) =>
                    updateField('attachmentLink', e.target.value)
                  }
                />
              </div>
              <small className="nw-field-hint">
                Drop .eml or .msg to import text. Save a copy to resume with
                files on another device.
              </small>
            </div>
          </section>
        </div>
      )}

      {step > 0 && form.batch && (
        <BatchPanel
          key={step}
          b={form.batch}
          dir={directory}
          files={media}
          projects={projects}
          review={step === 2}
          change={(batch) => {
            setError('')
            updateField('batch', batch, false)
          }}
          move={move}
          busy={busy}
          error={error}
        />
      )}
      {step === 1 && !form.batch && (
        <div className="nw-studio nw-studio-identify">
          <section className="nw-card">
            <div className="nw-card-head">
              <div>
                <h3>Project Identity</h3>
                <p>
                  {!readyForReview
                    ? 'Required: ' +
                      [
                        missingCode &&
                          'Select a product, New code or Code pending',
                        matched &&
                          form.productMode === 'new' &&
                          'Use the existing product',
                        missingSpecs && 'Company and pack size',
                        duplicate && 'Resolve Library match',
                        !form.title.trim() && 'Title',
                        !form.brand.trim() && 'Brand',
                      ]
                        .filter(Boolean)
                        .join(' and ')
                    : 'Confirm core title, workflow path, and brand.'}
                </p>
              </div>
            </div>
            <div className="nw-card-body">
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

              <div className="nw-field">
                <span className="nw-label" id="nw-type-label">
                  Workflow type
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
                  {activeType.hint} ·{' '}
                  {hasArtwork && !awaitingDesign
                    ? 'Starts department review'
                    : activeType.routeLabel}
                </span>
              </div>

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

              {hintNote && (
                <div
                  className="nw-attribution"
                  style={
                    hintNote.startsWith('Local rules')
                      ? { color: 'var(--pending)' }
                      : undefined
                  }
                  role="status"
                >
                  {hintNote.startsWith('Local rules') ? (
                    <AlertCircle size={14} />
                  ) : (
                    <Check size={14} />
                  )}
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
                  <label htmlFor="submission">Submission type</label>
                  {form.workflowType === 'artwork' ? (
                    <select
                      id="submission"
                      value={form.artworkSubtype}
                      onChange={(e) =>
                        updateField(
                          'artworkSubtype',
                          e.target.value as DraftState['artworkSubtype'],
                        )
                      }
                    >
                      <option>New</option>
                      <option>Modify</option>
                    </select>
                  ) : (
                    <select
                      id="submission"
                      value={form.proofSubtype}
                      onChange={(e) =>
                        updateField(
                          'proofSubtype',
                          e.target.value as DraftState['proofSubtype'],
                        )
                      }
                    >
                      <option>New</option>
                      <option>Revision</option>
                    </select>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="nw-card">
            <div className="nw-card-head">
              <div>
                <h3>Production Specs &amp; Supplier</h3>
                <p>SKU, pack size, supplier, and deliverable details.</p>
              </div>
              {touchedSet.size > 0 && (
                <button
                  type="button"
                  className="nw-reset-btn"
                  onClick={handleResetInferred}
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
            <div className="nw-card-body">
              {category === 'Labels' && !form.batch && itemcodeField}
              {category === 'Labels' && !matched && suggestions.length > 0 && (
                <div className="nw-history">
                  <strong>
                    {duplicate
                      ? 'Matching product exists · select it to continue'
                      : 'Possible Library matches'}
                  </strong>
                  {suggestions.map((p) => (
                    <button
                      type="button"
                      className="wf-match"
                      key={p.id}
                      onClick={() => chooseProduct(p)}
                    >
                      {productLabel(p)} · {p.title} · {p.pack}
                    </button>
                  ))}
                </div>
              )}
              {(form.sku || matched) && (
                <div className="nw-history">
                  <div className="nw-history-top">
                    {matched ? (
                      <>
                        <strong>
                          Library match · {matched.company} · {matched.title}
                        </strong>
                        <button
                          type="button"
                          className="nw-inline-link"
                          onClick={() =>
                            setForm({ ...form, ...productFields(matched) })
                          }
                        >
                          Use product details
                        </button>
                      </>
                    ) : matches.length > 1 ? (
                      <span>Select a company to match this SKU</span>
                    ) : (
                      <span>New Itemcode · Registered on launch</span>
                    )}
                  </div>
                  {form.supplier && (
                    <p>
                      {form.supplier} ·{' '}
                      {supplierHistory.length
                        ? 'Recent submissions'
                        : 'No previous submissions for this SKU'}
                    </p>
                  )}
                  {supplierHistory.slice(0, 3).map((s) => (
                    <p key={s.p.id + '-' + s.item}>
                      {stages[s.stage]} · V{s.number} · {date(s.at)} ·{' '}
                      {s.status}
                    </p>
                  ))}
                  {recommendedVersion > 1 && (
                    <button
                      type="button"
                      className="nw-inline-link"
                      onClick={() =>
                        updateField('stageVersion', 'v.' + recommendedVersion)
                      }
                    >
                      Use next version · v.{recommendedVersion}
                    </button>
                  )}
                </div>
              )}

              <div className="nw-grid-2">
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

              <div className="nw-grid-2">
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
                    value={effectiveVersion}
                    onChange={(e) =>
                      updateField('stageVersion', e.target.value)
                    }
                  />
                </div>
              </div>

              {category === 'Labels' && (
                <div className="nw-grid-3">
                  {(['subcategory', 'variant', 'packaging'] as const).map(
                    (k) => (
                      <div className="nw-field" key={k}>
                        <label htmlFor={'nw-' + k}>
                          {k === 'packaging'
                            ? 'Packaging type'
                            : k === 'variant'
                              ? 'Variant'
                              : 'Subcategory'}
                        </label>
                        <input
                          id={'nw-' + k}
                          value={form[k] || ''}
                          readOnly={!!matched?.[k]}
                          onChange={(e) => updateField(k, e.target.value)}
                        />
                      </div>
                    ),
                  )}
                </div>
              )}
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
                  <label htmlFor="nw-deliverables">Deliverables</label>
                  <input
                    id="nw-deliverables"
                    placeholder="Default: Master artwork"
                    value={form.deliverables}
                    onChange={(e) =>
                      updateField('deliverables', e.target.value)
                    }
                  />
                </div>
              </div>
            </div>
            <div className="nw-card-foot">
              <button
                type="button"
                className="nw-ghost-btn"
                onClick={() => move(0)}
              >
                ← Back
              </button>
              <button
                type="button"
                className="nw-launch-btn"
                disabled={!readyForReview}
                onClick={() => move(2)}
              >
                Continue →
              </button>
            </div>
          </section>
        </div>
      )}

      {step === 2 && !form.batch && (
        <div className="nw-studio nw-studio-review">
          <section className="nw-card">
            <div className="nw-card-head">
              <div>
                <h3>Schedule, Reviewers &amp; Notes</h3>
                <p>Set SLA urgency, target deadline, and review departments.</p>
              </div>
            </div>
            <div className="nw-card-body">
              <div className="nw-field">
                <span className="nw-label">Workflow timing · Qatar</span>
                <div
                  className="nw-segmented"
                  style={{ gridTemplateColumns: '1fr 1fr' }}
                >
                  {[false, true].map((historical) => (
                    <button
                      key={String(historical)}
                      type="button"
                      className={
                        !!form.historical === historical ? 'active' : ''
                      }
                      aria-pressed={!!form.historical === historical}
                      onClick={() => updateField('historical', historical)}
                    >
                      {historical ? 'Historical' : 'Live'}
                    </button>
                  ))}
                </div>
                {hasArtwork && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!form.designFirst}
                      onChange={(e) =>
                        updateField('designFirst', e.target.checked)
                      }
                    />{' '}
                    Attachment is a brief only · wait for Design
                  </label>
                )}
                <small>
                  {awaitingDesign
                    ? 'Review starts when Design supplies the artwork.'
                    : form.historical
                      ? 'Enter the original review dates, including past deadlines.'
                      : 'Selected departments will start review on launch.'}
                </small>
              </div>
              <div className="nw-field">
                <span className="nw-label">Priority &amp; SLA</span>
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
                    onChange={(e) => updateField('receivedAt', e.target.value)}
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
                    onChange={(e) => updateField('deadlineAt', e.target.value)}
                  />
                </div>
              </div>

              {form.historical && !awaitingDesign && (
                <div className="nw-field">
                  <label htmlFor="nw-review-time">Review requested</label>
                  <input
                    id="nw-review-time"
                    type="datetime-local"
                    step="1"
                    value={form.reviewAt || form.receivedAt}
                    onChange={(e) => updateField('reviewAt', e.target.value)}
                  />
                </div>
              )}
              <div className="nw-field">
                <span className="nw-label">
                  {awaitingDesign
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

              <details className="wf-reviewers">
                <summary>
                  Assign reviewers · {reviewers.length} departments
                </summary>
                <div className="nw-grid-2">
                  {reviewers.map((owner) => (
                    <label key={owner}>
                      {owner} reviewer
                      <input
                        value={form.approvers[owner]?.userName || ''}
                        onChange={(e) =>
                          updateField('approvers', {
                            ...form.approvers,
                            [owner]: { userName: e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </details>
              <div className="nw-field nw-field-grow">
                <label htmlFor="nw-remarks">Brief / notes</label>
                <textarea
                  id="nw-remarks"
                  rows={2}
                  placeholder="Pantone check, barcode update, Arabic panel notes..."
                  value={form.remarks}
                  onChange={(e) => updateField('remarks', e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="nw-card nw-summary-card">
            <div className="nw-summary-preview">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={file?.name || 'Attached proof'}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="nw-summary-fallback">
                  <Paperclip size={22} strokeWidth={1.6} />
                  <span>
                    {media.length
                      ? `${media.length} ${media.length === 1 ? 'file' : 'files'} ready to attach`
                      : 'No visual artwork preview attached'}
                  </span>
                </div>
              )}
            </div>
            <div className="nw-card-body">
              <div className="nw-summary-title">
                <h3>{form.title.trim() || 'Untitled project'}</h3>
                <p>
                  {[
                    matched
                      ? productLabel(matched)
                      : pending
                        ? 'Item code pending'
                        : form.sku.trim(),
                    form.brand.trim(),
                    category,
                    activeType.short,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {conflict && (
                <label className="wf-warning">
                  An active {activeType.short} workflow exists ·{' '}
                  {conflict.workflow?.referenceCode}
                  <span>
                    <input
                      type="checkbox"
                      checked={confirmed === conflict.id}
                      onChange={(e) =>
                        confirm(e.target.checked ? conflict.id : '')
                      }
                    />{' '}
                    Launch another independent workflow
                  </span>
                </label>
              )}
              <dl className="nw-facts">
                <div>
                  <dt>Route</dt>
                  <dd>{routeText}</dd>
                </div>
                <div>
                  <dt>Due (Qatar)</dt>
                  <dd className="nw-tabular">{dueDisplay}</dd>
                </div>
                <div>
                  <dt>Version</dt>
                  <dd className="nw-tabular">{effectiveVersion}</dd>
                </div>
                {form.supplier.trim() && (
                  <div>
                    <dt>Supplier</dt>
                    <dd>{form.supplier.trim()}</dd>
                  </div>
                )}
                <div>
                  <dt>Attachments</dt>
                  <dd>
                    {media.length
                      ? media.map((f) => f.name).join(', ')
                      : 'None'}
                  </dd>
                </div>
                {form.attachmentLink.trim() && (
                  <div>
                    <dt>Proof link</dt>
                    <dd>{form.attachmentLink.trim()}</dd>
                  </div>
                )}
              </dl>
              {error && (
                <p className="nw-summary-err" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </p>
              )}
            </div>
            <div className="nw-card-foot">
              <button
                type="button"
                disabled={busy}
                className="nw-ghost-btn"
                onClick={() => move(1)}
              >
                ← Back
              </button>
              <button
                type="submit"
                className="nw-launch-btn"
                disabled={busy || (!!conflict && confirmed !== conflict.id)}
              >
                {busy ? 'Launching…' : 'Launch workflow'}
              </button>
            </div>
          </section>
        </div>
      )}
    </form>
  )
}
