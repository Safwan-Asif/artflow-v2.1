import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { motion, AnimatePresence } from 'motion/react'
import {
  AlertCircle,
  Ban,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  ExternalLink,
  FileText,
  ImageOff,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  Paperclip,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import {
  actions,
  canDeleteProject,
  current,
  day,
  defaultReviewerName,
  departments,
  displayVersion,
  hour,
  INTERNAL_DESIGN_OWNER,
  stage,
  workflowStart,
  type Gate,
  type Owner,
  type Project,
  type Proof,
  type User,
  type WorkflowType,
} from './domain'
import { date, dateInput, duration } from './metrics'
import { attachment, Workflow, type Save } from './Forms'
import { Handoff } from './Handoff'
import { AssignCode } from './WorkflowTools'
import { SamplePack, samplePack } from './SamplePack'
import { usePreviewHeaders } from './ProofViewer'
import { pdfPage } from './pdfPreview'
import { Badge } from './ui'
import {
  formatVersionCode,
  resolveProjectPreviousVersions,
  type WorkflowSourceMatch,
} from './libraryData'
import './projectDetails.css'

type TabId = 'approvals' | 'overview' | 'timeline' | 'activity'

const PACKAGING_STAGES: { id: WorkflowType; label: string }[] = [
  { id: 'artwork', label: 'Artwork' },
  { id: 'digital_proof', label: 'Digital Proof' },
  { id: 'cromalin', label: 'Cromalin' },
  { id: 'cylinder_proof', label: 'Cylinder Proof' },
]

function padVersion(n: number): string {
  return formatVersionCode(n)
}

function relativeTime(at: number, now: number): string {
  const diff = Math.max(0, now - at)
  if (diff < 60_000) return 'just now'
  if (diff < hour) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < day) return `${Math.floor(diff / hour)}h ago`
  const days = Math.floor(diff / day)
  if (days < 30) return `${days}d ago`
  return date(at, true)
}

function eventTone(label: string): {
  tone: 'approval' | 'decline' | 'revision' | 'upload' | 'neutral'
  tag: string
} {
  const lower = label.toLowerCase()
  if (/reject|declin/.test(lower)) return { tone: 'decline', tag: 'Declined' }
  if (/revis|rework|correct/.test(lower))
    return { tone: 'revision', tag: 'Revision' }
  if (/approv|sign-off|closed/.test(lower))
    return { tone: 'approval', tag: 'Approved' }
  if (/supplier shared/.test(lower))
    return { tone: 'upload', tag: 'Supplier' }
  if (/procurement shared/.test(lower))
    return { tone: 'upload', tag: 'Shared' }
  if (/marketing initiated/.test(lower))
    return { tone: 'neutral', tag: 'Initiated' }
  if (/marketing requested review/.test(lower))
    return { tone: 'neutral', tag: 'Requested' }
  if (/upload|proof|submitted|started/.test(lower))
    return { tone: 'upload', tag: 'Uploaded' }
  return { tone: 'neutral', tag: 'Update' }
}

function stageToneClass(s: string): string {
  if (s === 'Rework') return 'is-decline'
  if (s === 'Sign-off' || s === 'Closed') return 'is-approval'
  if (s === 'In review') return 'is-active'
  if (s === 'On hold') return 'is-muted'
  return 'is-muted'
}

type PreviousVersionPreview = WorkflowSourceMatch & {
  kindLabel: string
}

function toPreviousPreview(match: WorkflowSourceMatch): PreviousVersionPreview {
  return {
    ...match,
    kindLabel: match.kind === 'artwork' ? 'Master Artwork' : 'Digital Proof',
  }
}

type StageNode = {
  id: WorkflowType
  label: string
  state: 'done' | 'current' | 'upcoming'
  projectId?: string
  supplier?: string
}

function buildTracker(p: Project, allProjects: Project[]): StageNode[] {
  const currentType = p.workflow?.workflowType || 'artwork'
  const currentIdx = Math.max(
    0,
    PACKAGING_STAGES.findIndex((s) => s.id === currentType),
  )

  // Map linked stages by walking previousId & nextStages
  const linked = new Map<WorkflowType, Project>()
  linked.set(currentType, p)
  const byId = new Map(allProjects.map((proj) => [proj.id, proj]))

  let cursor: Project | undefined = p
  const visited = new Set<string>([p.id])
  while (cursor?.workflow?.previousId) {
    const prev = byId.get(cursor.workflow.previousId)
    if (!prev || visited.has(prev.id)) break
    visited.add(prev.id)
    if (prev.workflow?.workflowType) linked.set(prev.workflow.workflowType, prev)
    cursor = prev
  }

  const queue: Project[] = [p]
  while (queue.length) {
    const node = queue.shift()!
    for (const next of node.workflow?.nextStages || []) {
      const target = byId.get(next.id)
      if (!target || visited.has(target.id)) continue
      visited.add(target.id)
      if (target.workflow?.workflowType && !linked.has(target.workflow.workflowType)) {
        linked.set(target.workflow.workflowType, target)
      }
      queue.push(target)
    }
  }

  return PACKAGING_STAGES.map((st, idx) => {
    const match = linked.get(st.id)
    const isCurrent = idx === currentIdx
    const isDone = idx < currentIdx || (isCurrent && (!!p.closed || !!p.signed))
    return {
      id: st.id,
      label: st.label,
      state: isCurrent && !(p.closed && idx < currentIdx)
        ? 'current'
        : isDone || (match && (match.closed || match.signed))
          ? 'done'
          : 'upcoming',
      projectId: match && match.id !== p.id ? match.id : undefined,
      supplier: match?.supplier,
    }
  })
}

/* ==========================================================================
   Inline Master Artwork Revision Form (appends v.2 / v.3 directly onto Master)
   ========================================================================== */
function ReviseMasterArtworkForm({
  p,
  itemIndex,
  nextVersion,
  save,
  onDone,
}: {
  p: Project
  itemIndex: number
  nextVersion: number
  save: Save
  onDone: (msg: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [link, setLink] = useState('')
  const [remarks, setRemarks] = useState('')
  const [customTime, setCustomTime] = useState(false)
  const [pickedDate, setPickedDate] = useState(() =>
    dateInput(Date.now() - 60_000).slice(0, 10),
  )
  const [pickedTime, setPickedTime] = useState(() =>
    dateInput(Date.now() - 60_000).slice(11, 16),
  )
  const [owners, setOwners] = useState<Owner[]>(() =>
    p.items[itemIndex]?.versions.at(-1)?.gates.map((g) => g.owner) ||
    p.workflow?.selectedReviewDepts || ['Quality', 'Arabic'],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function toggleOwner(owner: Owner) {
    setOwners((prev) =>
      prev.includes(owner)
        ? prev.filter((o) => o !== owner)
        : [...prev, owner],
    )
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!file && !link.trim()) {
      setError('Attach a revised artwork file or provide an HTTPS link.')
      return
    }
    if (!owners.length) {
      setError('Select at least one review department.')
      return
    }
    let timestamp = 'auto'
    let dueValue = 'auto'
    if (customTime) {
      if (!pickedDate) {
        setError('Choose a date.')
        return
      }
      const tp = pickedTime || '12:00'
      const combined = `${pickedDate}T${tp.length === 5 ? `${tp}:00` : tp}`
      const ms = Date.parse(combined + '+03:00')
      if (!Number.isFinite(ms)) {
        setError('Enter a valid date and time.')
        return
      }
      if (ms > Date.now()) {
        setError('Date and time cannot be in the future.')
        return
      }
      const slaHours =
        p.workflow?.priority === 'Urgent'
          ? 12
          : p.workflow?.priority === 'High'
            ? 24
            : 48
      timestamp = combined
      dueValue = dateInput(ms + slaHours * hour)
    }

    setBusy(true)
    setError('')
    try {
      const encoded = file ? await attachment(file) : {}
      await save({
        kind: 'revise',
        id: p.id,
        item: itemIndex,
        revision: p.log.length,
        owners,
        fields: {
          artwork: timestamp,
          review: timestamp,
          due: dueValue,
          remarks: remarks.trim(),
        },
        ...encoded,
        meta: {
          attachmentFileName: file?.name,
          attachmentLink: link.trim() || undefined,
        },
      })
      setOpen(false)
      setFile(null)
      setLink('')
      setRemarks('')
      onDone(`Master Artwork v.${nextVersion} submitted for review`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit revision.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="pd-btn-ghost"
        onClick={() => setOpen(true)}
      >
        <Plus size={14} />
        <span>Revise Master Artwork (v.{nextVersion})</span>
      </button>
    )
  }

  return (
    <div className="pd-action-box">
      <form className="pd-wf-form" onSubmit={submit}>
        <div className="pd-wf-head">
          <h3>Revise Master Artwork · v.{nextVersion}</h3>
          <small>
            Appends v.{nextVersion} directly on this Master Artwork while keeping
            all existing v.1–v.{nextVersion - 1} files and supplier proof links intact.
          </small>
        </div>

        <div className="pd-time-toggle" role="group" aria-label="Revision timestamp">
          <button
            type="button"
            aria-pressed={!customTime}
            className={!customTime ? 'is-active' : undefined}
            onClick={() => {
              setCustomTime(false)
              setError('')
            }}
          >
            Now (Auto)
          </button>
          <button
            type="button"
            aria-pressed={customTime}
            className={customTime ? 'is-active' : undefined}
            onClick={() => {
              setCustomTime(true)
              setError('')
            }}
          >
            <CalendarClock size={12} />
            <span>Pick date &amp; time</span>
          </button>
        </div>

        {customTime && (
          <div className="pd-df-grid">
            <label className="pd-df-field">
              <span>Date</span>
              <input
                type="date"
                className="pd-tabular"
                max={dateInput(Date.now()).slice(0, 10)}
                value={pickedDate}
                onChange={(e) => setPickedDate(e.target.value)}
              />
            </label>
            <label className="pd-df-field">
              <span>Time (Qatar)</span>
              <input
                type="time"
                className="pd-tabular"
                value={pickedTime}
                onChange={(e) => setPickedTime(e.target.value)}
              />
            </label>
          </div>
        )}

        <label className="pd-df-attach">
          <Paperclip size={14} />
          <span>
            {file
              ? file.name
              : 'Upload revised Master Artwork (PNG, JPG or PDF · max 5 MB)'}
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
        </label>

        <label className="pd-df-field">
          <span>Or HTTPS artwork link (optional)</span>
          <input
            type="url"
            placeholder="https://"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>

        <label className="pd-df-field">
          <span>Revision summary (optional)</span>
          <textarea
            rows={2}
            maxLength={200}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="What changed in this revision…"
          />
        </label>

        <div className="pd-wf-depts">
          <span>Review departments</span>
          <div className="pd-dept-picks" role="group" aria-label="Review departments">
            {departments.map((o) => {
              const active = owners.includes(o)
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={active}
                  className={`pd-dept-pick ${active ? 'is-selected' : ''}`}
                  onClick={() => toggleOwner(o)}
                >
                  {active && <Check size={12} strokeWidth={2.8} />}
                  <span>{o}</span>
                </button>
              )
            })}
          </div>
        </div>

        {error && (
          <p className="pd-df-error" role="alert">
            <AlertCircle size={14} />
            <span>{error}</span>
          </p>
        )}

        <div className="pd-df-actions">
          <button
            type="button"
            className="pd-btn-ghost"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
          <button type="submit" className="pd-btn-confirm is-approve" disabled={busy}>
            {busy ? 'Submitting…' : `Submit Artwork v.${nextVersion}`}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ==========================================================================
   Inline Decision Form (preserves values on failure, never double-submits)
   ========================================================================== */
function InlineDecisionForm({
  p,
  itemIndex,
  versionLabel,
  gate,
  declined,
  cancel,
  onDone,
  save,
}: {
  p: Project
  itemIndex: number
  versionLabel: string
  gate: Gate
  declined: boolean
  cancel: () => void
  onDone: (msg: string) => void
  save: Save
}) {
  const autoReviewer = defaultReviewerName(gate.owner, p, gate)
  const [comment, setComment] = useState('')
  const [customTime, setCustomTime] = useState(() =>
    Boolean(p.workflow?.historical),
  )
  const [decisionDate, setDecisionDate] = useState(() =>
    dateInput(Math.max(gate.start, Date.now() - 60_000)).slice(0, 10),
  )
  const [decisionTime, setDecisionTime] = useState(() =>
    dateInput(Math.max(gate.start, Date.now() - 60_000)).slice(11, 16),
  )
  const [correctionOwner, setCorrectionOwner] = useState<Owner>(
    p.workflow?.workflowType === 'artwork' ? 'Design' : 'Supplier',
  )
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const cleanComment = comment.trim()
    let responseValue = 'auto'
    let sentValue = 'auto'
    let dueValue = 'auto'
    if (customTime) {
      if (!decisionDate) {
        setError('Choose a date.')
        return
      }
      const timePart = decisionTime || '12:00'
      const combined = `${decisionDate}T${timePart.length === 5 ? `${timePart}:00` : timePart}`
      const ms = Date.parse(combined + '+03:00')
      if (!Number.isFinite(ms)) {
        setError('Enter a valid date and time.')
        return
      }
      if (ms > Date.now()) {
        setError('Date and time cannot be in the future.')
        return
      }
      if (ms < gate.start) {
        setError(`Must be on or after review started (${date(gate.start)}).`)
        return
      }
      responseValue = combined
      sentValue = combined
      dueValue = dateInput(ms + 2 * day)
    }
    setBusy(true)
    setError('')
    try {
      const fields: Record<string, string> = {
        owner: gate.owner,
        status: declined ? 'Rejected' : 'Approved',
        reviewer: autoReviewer,
        comment: cleanComment,
        response: responseValue,
      }
      if (declined) {
        fields.correction = correctionOwner
        fields.sent = sentValue
        fields.due = dueValue
      }
      let encoded: { file?: string; thumb?: string } = {}
      if (evidenceFile && evidenceFile.size > 0) {
        fields.evidenceName = evidenceFile.name
        encoded = await attachment(evidenceFile)
      }
      await save({
        kind: 'decision',
        id: p.id,
        item: itemIndex,
        revision: p.log.length,
        fields,
        ...encoded,
      })
      onDone(`${gate.owner} marked ${declined ? 'Declined' : 'Approved'}`)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save decision. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.form
      ref={formRef}
      className={`pd-decision-form ${declined ? 'is-decline' : 'is-approve'}`}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.16 }}
      onSubmit={submit}
      noValidate
    >
      <div className="pd-df-head">
        <strong>
          {declined ? 'Decline' : 'Approve'} {gate.owner}
        </strong>
        <span className="pd-tabular">
          {autoReviewer} · {versionLabel}
        </span>
      </div>

      <div className="pd-time-toggle" role="group" aria-label="Decision timestamp">
        <button
          type="button"
          aria-pressed={!customTime}
          className={!customTime ? 'is-active' : undefined}
          onClick={() => {
            setCustomTime(false)
            setError('')
          }}
        >
          Now (Auto)
        </button>
        <button
          type="button"
          aria-pressed={customTime}
          className={customTime ? 'is-active' : undefined}
          onClick={() => {
            setCustomTime(true)
            setError('')
          }}
        >
          <CalendarClock size={12} />
          <span>Pick date &amp; time</span>
        </button>
      </div>

      {customTime && (
        <div className="pd-df-grid">
          <label className="pd-df-field">
            <span>Responded date</span>
            <input
              type="date"
              className="pd-tabular"
              min={dateInput(gate.start).slice(0, 10)}
              max={dateInput(Date.now()).slice(0, 10)}
              value={decisionDate}
              onChange={(e) => setDecisionDate(e.target.value)}
            />
          </label>
          <label className="pd-df-field">
            <span>Time (Qatar)</span>
            <input
              type="time"
              className="pd-tabular"
              value={decisionTime}
              onChange={(e) => setDecisionTime(e.target.value)}
            />
          </label>
        </div>
      )}

      <label className="pd-df-field">
        <span>Remarks (optional)</span>
        <textarea
          rows={2}
          maxLength={200}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={
            declined
              ? 'Optional note on what needs to change…'
              : 'Optional note…'
          }
        />
      </label>

      {declined && (
        <label className="pd-df-field">
          <span>Send correction to</span>
          <select
            value={correctionOwner}
            onChange={(e) => setCorrectionOwner(e.target.value as Owner)}
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="pd-df-attach">
        <Paperclip size={14} />
        <span>
          {evidenceFile
            ? evidenceFile.name
            : 'Attach evidence (optional · PNG, JPG or PDF, max 5 MB)'}
        </span>
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
        />
      </label>

      {declined && (
        <p className="pd-df-hint">
          Declining cancels other pending reviews on {versionLabel}.
        </p>
      )}

      {error && (
        <p className="pd-df-error" role="alert">
          <AlertCircle size={14} />
          <span>{error}</span>
        </p>
      )}

      <div className="pd-df-actions">
        <button
          type="button"
          className="pd-btn-ghost"
          disabled={busy}
          onClick={cancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={`pd-btn-confirm ${declined ? 'is-decline' : 'is-approve'}`}
          disabled={busy}
        >
          {busy ? 'Saving…' : 'Confirm decision'}
        </button>
      </div>
    </motion.form>
  )
}

/* ==========================================================================
   Inline Artwork & Multi-Page PDF Stage Viewer
   Preserves zoom & PDF page across tab switches!
   ========================================================================== */
function ProofStageViewer({
  project,
  proof,
  previousPreview,
  stageLabel,
  versionOptions,
  selectedVersion,
  onSelectVersion,
  isHistorical,
  zoom,
  onZoom,
  page,
  onPage,
  allowDownload,
  draft,
  isDrawer = false,
}: {
  project: Project
  proof?: Proof
  previousPreview?: PreviousVersionPreview
  stageLabel: string
  versionOptions: { value: string; label: string; group?: string }[]
  selectedVersion: string
  onSelectVersion: (value: string) => void
  isHistorical: boolean
  zoom: number
  onZoom: (z: number) => void
  page: number
  onPage: (p: number) => void
  draft?: File
  allowDownload: boolean
  isDrawer?: boolean
}) {
  const headers = usePreviewHeaders()
  const [imgUrl, setImgUrl] = useState('')
  const [isPdf, setIsPdf] = useState(false)
  const [pageCount, setPageCount] = useState(1)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const pdfBlobRef = useRef<Blob | null>(null)
  const loadedFileIdRef = useRef<string | undefined>(undefined)

  const showingPrevious = Boolean(!draft && previousPreview)
  const displayProject = showingPrevious ? previousPreview!.project : project
  const displayProof = showingPrevious ? previousPreview!.proof : proof
  const fileId = showingPrevious
    ? previousPreview!.fileId
    : proof?.file || project.workflow?.attachmentId
  const externalLink = showingPrevious
    ? previousPreview!.link
    : project.workflow?.attachmentLink
  const useSample = !draft && !fileId && samplePack(displayProject, displayProof)

  useEffect(() => {
    if (!fileId && !draft) {
      setImgUrl('')
      setIsPdf(false)
      setPageCount(1)
      setLoading(false)
      setFailed(false)
      pdfBlobRef.current = null
      loadedFileIdRef.current = undefined
      return
    }
    let cancelled = false
    let objectUrl = ''

    async function loadFile() {
      setLoading(true)
      setFailed(false)
      try {
        let blob: Blob
        if (draft) {
          blob = draft
        } else if (loadedFileIdRef.current === fileId && pdfBlobRef.current) {
          blob = pdfBlobRef.current
        } else {
          const res = await fetch('/api/files/' + encodeURIComponent(fileId!), {
            headers: headers(),
            signal: AbortSignal.timeout(30000),
          })
          if (!res.ok) throw new Error('File unavailable')
          blob = await res.blob()
          loadedFileIdRef.current = fileId
          if (blob.type === 'application/pdf') pdfBlobRef.current = blob
          else pdfBlobRef.current = null
        }

        if (blob.type === 'application/pdf') {
          const rendered = await pdfPage(blob, page, 1800)
          if (cancelled) return
          setIsPdf(true)
          setPageCount(rendered.pageCount)
          if (rendered.page !== page) onPage(rendered.page)
          objectUrl = URL.createObjectURL(rendered.blob)
          setImgUrl(objectUrl)
        } else if (blob.type.startsWith('image/')) {
          if (cancelled) return
          setIsPdf(false)
          setPageCount(1)
          objectUrl = URL.createObjectURL(blob)
          setImgUrl(objectUrl)
        } else {
          if (!cancelled) setFailed(true)
        }
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadFile()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [draft, fileId, headers, page])

  const clampZoom = (n: number) => onZoom(Math.min(300, Math.max(50, n)))

  return (
    <div className={`pd-viewer ${fullscreen ? 'is-fullscreen' : ''}`}>
      {/* Viewer top chrome */}
      <div className="pd-viewer-bar">
        <div className="pd-viewer-meta">
          <span className="pd-viewer-stage">{stageLabel}</span>
          {draft && <small>Preview · Unsaved</small>}
          {showingPrevious && previousPreview && (
            <span className="pd-readonly-tag">
              {previousPreview.kindLabel} {padVersion(previousPreview.versionNumber)} · Previous
            </span>
          )}
          {!draft && versionOptions.length > 0 && (() => {
            const groups: { name: string; opts: typeof versionOptions }[] = []
            for (const opt of versionOptions) {
              const name = opt.group || ''
              const existing = groups.find((g) => g.name === name)
              if (existing) existing.opts.push(opt)
              else groups.push({ name, opts: [opt] })
            }
            const showGroups =
              groups.length > 1 || (groups.length === 1 && groups[0].name !== '')
            return (
              <select
                className="pd-ver-select pd-tabular"
                aria-label="Proof version"
                value={selectedVersion}
                onChange={(e) => onSelectVersion(e.target.value)}
              >
                {showGroups
                  ? groups.map((g) =>
                      g.name ? (
                        <optgroup key={g.name} label={g.name}>
                          {g.opts.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </optgroup>
                      ) : (
                        g.opts.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))
                      ),
                    )
                  : versionOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
              </select>
            )
          })()}
          {isHistorical && (
            <span className="pd-readonly-tag">Read-only</span>
          )}
        </div>

        <div className="pd-viewer-actions">
          {!draft && allowDownload && fileId && (
            <a
              className="pd-icon-btn"
              href={'/api/files/' + encodeURIComponent(fileId)}
              download={
                showingPrevious
                  ? previousPreview?.fileName || true
                  : fileId === project.workflow?.attachmentId
                    ? project.workflow?.attachmentFileName || true
                    : true
              }
              aria-label={
                showingPrevious ? 'Download previous version' : 'Download proof'
              }
              title={
                showingPrevious ? 'Download previous version' : 'Download proof'
              }
            >
              <Download size={16} />
            </a>
          )}
          {!draft && allowDownload && externalLink?.startsWith('https://') && (
            <a
              className="pd-icon-btn"
              href={externalLink}
              target="_blank"
              rel="noreferrer"
              aria-label={
                showingPrevious
                  ? 'Open previous external link'
                  : 'Open external link'
              }
              title={
                showingPrevious
                  ? 'Open previous version link'
                  : 'Open external proof link'
              }
            >
              <ExternalLink size={16} />
            </a>
          )}
          <button
            type="button"
            className="pd-icon-btn"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            title={fullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            onClick={() => setFullscreen((v) => !v)}
          >
            {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      {/* Viewport */}
      <div
        className="pd-viewport"
        title={isDrawer && !fullscreen ? 'Double-click for fullscreen' : undefined}
        onDoubleClick={() => {
          if (isDrawer && !fullscreen) {
            if (imgUrl || useSample) setFullscreen(true)
          } else {
            clampZoom(zoom === 100 ? 175 : 100)
          }
        }}
      >
        {useSample ? (
          <div
            className="pd-canvas"
            style={{ transform: `scale(${zoom / 100})` }}
          >
            <SamplePack project={displayProject} />
          </div>
        ) : !fileId && !draft ? (
          <div className="pd-viewer-empty">
            <FileText size={28} strokeWidth={1.5} />
            <strong>
              {showingPrevious && externalLink?.startsWith('https://')
                ? `Previous Master Artwork (${padVersion(previousPreview!.versionNumber)})`
                : 'Awaiting artwork'}
            </strong>
            <small>
              {showingPrevious && externalLink?.startsWith('https://')
                ? 'Previous master artwork is stored as an external link while Design prepares the updated version.'
                : 'No image or PDF has been attached to this version yet.'}
            </small>
            {showingPrevious &&
              allowDownload &&
              externalLink?.startsWith('https://') && (
                <a
                  className="pd-btn-ghost"
                  href={externalLink}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open previous artwork ↗
                </a>
              )}
          </div>
        ) : failed ? (
          <div className="pd-viewer-empty">
            <ImageOff size={28} strokeWidth={1.5} />
            <strong>Preview unavailable</strong>
            <small>This file could not be rendered inline.</small>
            {!draft && fileId && allowDownload && (
              <a
                className="pd-btn-ghost"
                href={'/api/files/' + encodeURIComponent(fileId)}
                target="_blank"
                rel="noreferrer"
              >
                Open original
              </a>
            )}
          </div>
        ) : !imgUrl ? (
          <div className="pd-viewer-empty">
            <div className="pd-shimmer" aria-label="Loading artwork" />
          </div>
        ) : (
          <div
            className="pd-canvas"
            style={isDrawer && !fullscreen ? undefined : { width: `${zoom}%` }}
          >
            <img
              src={imgUrl}
              alt={`${displayProject.title} · ${showingPrevious ? `Previous ${padVersion(previousPreview!.versionNumber)}` : stageLabel}`}
              draggable={false}
            />
          </div>
        )}
      </div>

      {/* Floating frosted iOS bottom zoom/page control (hidden in compact drawer until fullscreen) */}
      {(imgUrl || useSample) && (!isDrawer || fullscreen) && (
        <div className="pd-viewer-controls">
          {isPdf && pageCount > 1 && (
            <div className="pd-pill-group">
              <button
                type="button"
                aria-label="Previous PDF page"
                disabled={page <= 1}
                onClick={() => onPage(Math.max(1, page - 1))}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="pd-tabular">
                {page} / {pageCount}
              </span>
              <button
                type="button"
                aria-label="Next PDF page"
                disabled={page >= pageCount}
                onClick={() => onPage(Math.min(pageCount, page + 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          <div className="pd-pill-group">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom <= 50}
              onClick={() => clampZoom(zoom - 25)}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              className="pd-zoom-readout pd-tabular"
              title="Reset zoom to 100%"
              onClick={() => clampZoom(100)}
            >
              {zoom}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom >= 300}
              onClick={() => clampZoom(zoom + 25)}
            >
              <Plus size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ==========================================================================
   Main Full-Screen iOS-Vibe Project Details Component
   ========================================================================== */
export function ProjectDetails({
  p,
  projects,
  now,
  user,
  suppliers,
  initialProof,
  variant = 'full',
  expand,
  visit,
  close,
  save,
  remove,
}: {
  p: Project
  projects: Project[]
  now: number
  user: User
  suppliers: string[]
  initialProof?: { item?: number; version?: number }
  variant?: 'full' | 'drawer'
  expand?: () => void
  visit: (id: string) => void
  close: () => void
  save: Save
  remove?: (id: string) => Promise<void>
}) {
  const isDrawer = variant === 'drawer'
  const isMarketing = user.role === 'Marketing'
  const isAdmin = user.role === 'Admin'
  const isGuest = user.role === 'Guest'
  const dialogRef = useRef<HTMLDialogElement>(null)

  const [tab, setTab] = useState<TabId>(isMarketing ? 'approvals' : 'overview')
  const pendingActions = actions(p)

  const [itemIdx, setItemIdx] = useState(() =>
    initialProof?.item !== undefined
      ? Math.min(Math.max(0, initialProof.item), Math.max(0, p.items.length - 1))
      : Math.max(0, p.items.findIndex((i) => i === pendingActions[0]?.item)),
  )
  const item = p.items[itemIdx] || p.items[0]

  const [versionIdx, setVersionIdx] = useState(() => {
    if (initialProof?.version && initialProof.version > 0) {
      return Math.min(initialProof.version - 1, Math.max(0, item.versions.length - 1))
    }
    return Math.max(0, item.versions.length - 1)
  })
  const [selectedPrevIdx, setSelectedPrevIdx] = useState<number | null>(null)

  // Preserved across tab switches!
  const [draft, setDraft] = useState<File>()
  const [zoom, setZoom] = useState(100)
  const [pdfPageNum, setPdfPageNum] = useState(1)

  const [activeDecision, setActiveDecision] = useState<{
    owner: Owner
    declined: boolean
  } | null>(null)
  const [notice, setNotice] = useState('')
  const [expandedActivity, setExpandedActivity] = useState<number | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [dangerMode, setDangerMode] = useState<'cancel' | 'delete' | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [deleteTyped, setDeleteTyped] = useState('')
  const [dangerBusy, setDangerBusy] = useState(false)
  const [dangerError, setDangerError] = useState('')
  const moreRef = useRef<HTMLDivElement>(null)

  const previousPreviews = useMemo(
    () => resolveProjectPreviousVersions(p, projects).map(toPreviousPreview),
    [p, projects],
  )
  const safeVersionIdx = Math.min(
    Math.max(0, versionIdx),
    Math.max(0, item.versions.length - 1),
  )
  const proof: Proof | undefined = item.versions[safeVersionIdx]
  const isLatestVersion = !item.versions.length || safeVersionIdx === item.versions.length - 1
  const validSelectedPrev =
    selectedPrevIdx !== null && Boolean(previousPreviews[selectedPrevIdx])
  const viewingPriorReadOnly = item.versions.length > 0 && validSelectedPrev
  const activePreviousPreview = validSelectedPrev
    ? previousPreviews[selectedPrevIdx!]
    : !proof && !p.workflow?.attachmentId && previousPreviews.length > 0
      ? previousPreviews[0]
      : undefined
  const selectedVersionValue = validSelectedPrev
    ? `prev:${selectedPrevIdx}`
    : item.versions.length > 0
      ? `cur:${safeVersionIdx}`
      : previousPreviews.length > 0
        ? 'prev:0'
        : ''

  const versionNumber = item.versions.length ? safeVersionIdx + 1 : 1
  const versionLabel = padVersion(displayVersion(p, versionNumber))

  const stageText = p.signed && !p.closed ? 'Ready to communicate' : stage(p)
  const gates = proof?.gates ?? []
  const approvedCount = gates.filter((g) => g.status === 'Approved').length
  const totalGates = gates.length
  const progressPct = totalGates
    ? Math.round((approvedCount / totalGates) * 100)
    : 0
  const pendingGates = gates.filter((g) => g.status === 'Pending')
  const overdueGates = pendingGates.filter((g) => g.due < now)
  const projectAge = duration(Math.max(0, (p.closed ?? now) - workflowStart(p)))
  const revisionCount = Math.max(0, item.versions.length - 1)
  const canEdit =
    isMarketing &&
    !p.closed &&
    !p.state &&
    isLatestVersion &&
    !viewingPriorReadOnly

  const needsUpload =
    isMarketing &&
    !p.closed &&
    !p.state &&
    isLatestVersion &&
    (!proof || proof.correction?.status === 'Pending')
  const completed = Boolean(p.closed)
  const tabs: { id: TabId; label: string }[] = [
    {
      id: isMarketing ? 'approvals' : 'overview',
      label: completed ? 'Summary' : !isMarketing ? 'Overview' : needsUpload ? 'Upload' : 'Approvals',
    },
    { id: 'timeline', label: 'Timeline' },
    { id: 'activity', label: 'Activity' },
  ]

  const stageName =
    PACKAGING_STAGES.find((s) => s.id === p.workflow?.workflowType)?.label ||
    proof?.type ||
    'Artwork'

  const tracker = useMemo(
    () => (p.category === 'Labels' ? buildTracker(p, projects) : []),
    [p, projects],
  )
  const previousPreview = activePreviousPreview

  const versionOptions: { value: string; label: string; group?: string }[] = [
    ...item.versions.map((v, idx) => ({
      value: `cur:${idx}`,
      label: `${padVersion(displayVersion(p, idx + 1))} · ${v.type}${idx === item.versions.length - 1 ? ' · Current' : ''}`,
      group: previousPreviews.length > 0 ? 'This workflow' : undefined,
    })),
    ...previousPreviews.map((prev, idx) => ({
      value: `prev:${idx}`,
      label: `${padVersion(prev.versionNumber)} · ${prev.status} · ${date(prev.at)}`,
      group:
        prev.kind === 'artwork'
          ? 'Master Artwork'
          : `Digital Proof${prev.supplier ? ` · ${prev.supplier}` : ''}`,
    })),
  ]

  // Grouped chronological timeline across all versions
  const timelineGroups = useMemo(() => {
    const groups: {
      key: string
      title: string
      gates: Gate[]
      start: number
      end: number
    }[] = []
    item.versions.forEach((v, idx) => {
      const list = [...v.gates, ...(v.correction ? [v.correction] : [])]
        .slice()
        .sort((a, b) => a.start - b.start)
      if (!list.length) return
      const minStart = Math.min(...list.map((g) => g.start))
      const maxEnd = Math.max(
        minStart + 1,
        ...list.map((g) => g.end ?? (g.status === 'Pending' ? now : g.start)),
      )
      groups.push({
        key: `${idx}-${v.at}`,
        title: `${v.type} · ${padVersion(displayVersion(p, idx + 1))}`,
        gates: list,
        start: minStart,
        end: maxEnd,
      })
    })
    return groups
  }, [item.versions, now, p])

  // Newest-at-top / oldest-at-bottom activity stream with deterministic tie-breaking
  const activities = useMemo(
    () =>
      p.log
        .map((entry, idx) => ({ entry, idx }))
        .sort((a, b) => b.entry.at - a.entry.at || b.idx - a.idx)
        .map((x) => x.entry),
    [p.log],
  )

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    const wide = matchMedia('(min-width:1260px)')
    const sync = () => {
      if (d.open) d.close()
      if (isDrawer && wide.matches) {
        d.show()
      } else {
        d.showModal()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (
        isDrawer &&
        wide.matches &&
        e.key === 'Escape' &&
        !document.querySelector('dialog:modal')
      ) {
        d.dispatchEvent(new Event('cancel', { cancelable: true }))
      }
    }
    sync()
    if (isDrawer) {
      wide.addEventListener('change', sync)
      window.addEventListener('keydown', onKey)
    }
    return () => {
      if (isDrawer) {
        wide.removeEventListener('change', sync)
        window.removeEventListener('keydown', onKey)
      }
      if (d.open) d.close()
    }
  }, [isDrawer])

  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 2800)
    return () => clearTimeout(id)
  }, [notice])

  useEffect(() => {
    if (!moreOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [moreOpen])

  useEffect(() => {
    setMoreOpen(false)
    setDangerMode(null)
    setCancelReason('')
    setDeleteTyped('')
    setDangerError('')
    setSelectedPrevIdx(null)
  }, [p.id])

  const deleteEligibility = useMemo(
    () => canDeleteProject(p, projects),
    [p, projects],
  )
  const confirmPhrase = p.sku.trim() || 'DELETE'
  const canSubmitDelete =
    deleteTyped.trim().toLowerCase() === confirmPhrase.toLowerCase()
  const showSecondaryMenu = isMarketing && !isDrawer && (Boolean(remove) || (!p.closed && !p.state))

  const ownerLabel =
    p.supplier ||
    (p.workflow?.workflowType === 'artwork'
      ? `${INTERNAL_DESIGN_OWNER}${!isGuest && p.workflow.intendedSupplier ? ` · Intended: ${p.workflow.intendedSupplier}` : ''}`
      : '')

  const metaParts = isDrawer
    ? [p.sku || 'Item code pending', stageName, versionLabel].filter(Boolean)
    : [
        p.sku || 'Item code pending',
        p.company,
        p.workflow?.packaging || p.workflow?.packSize || p.category,
        ownerLabel,
        versionLabel,
      ].filter(Boolean)

  return (
    <dialog
      ref={dialogRef}
      className={isDrawer ? 'pd-dialog is-drawer drawer' : 'pd-dialog'}
      aria-label={`${isDrawer ? 'Project inspector' : 'Project details'}: ${p.title}`}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="pd-shell">
        {/* Top app bar */}
        <header className="pd-topbar">
          <div className="pd-topbar-actions">
            {showSecondaryMenu && (
              <div className="pd-more-wrap" ref={moreRef}>
                <button
                  type="button"
                  className="pd-close-btn"
                  aria-label="Workflow actions"
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  title="Workflow actions"
                  onClick={() => setMoreOpen((v) => !v)}
                >
                  <MoreHorizontal size={16} />
                </button>
                {moreOpen && (
                  <div className="pd-more-menu" role="menu" aria-label="Workflow options">
                    {!p.closed && !p.state && (
                      <button
                        type="button"
                        role="menuitem"
                        className="pd-more-item"
                        onClick={() => {
                          setMoreOpen(false)
                          setDangerError('')
                          setCancelReason('')
                          setDangerMode('cancel')
                        }}
                      >
                        <Ban size={15} />
                        <div>
                          <strong>Cancel workflow</strong>
                          <small>Stop active review &amp; keep audit trail</small>
                        </div>
                      </button>
                    )}
                    {remove && (
                      <button
                        type="button"
                        role="menuitem"
                        className="pd-more-item is-danger"
                        disabled={!deleteEligibility.ok}
                        onClick={() => {
                          if (!deleteEligibility.ok) return
                          setMoreOpen(false)
                          setDangerError('')
                          setDeleteTyped('')
                          setDangerMode('delete')
                        }}
                      >
                        <Trash2 size={15} />
                        <div>
                          <strong>Delete workflow</strong>
                          <small>
                            {deleteEligibility.ok
                              ? 'Remove accidental or duplicate entry'
                              : deleteEligibility.reason}
                          </small>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {isDrawer && expand && (
              <button
                type="button"
                className="pd-close-btn"
                aria-label="Open full project details"
                title="Expand to full view"
                onClick={expand}
              >
                <Maximize2 size={15} />
              </button>
            )}
            <button
              type="button"
              className="pd-close-btn"
              aria-label={isDrawer ? 'Close inspector' : 'Close project details'}
              onClick={close}
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Inline secondary confirmation banner (never adjacent to Approve/Decline) */}
        <AnimatePresence initial={false}>
          {dangerMode && isMarketing && !isDrawer && (
            <motion.form
              className="pd-danger-sheet"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={async (e) => {
                e.preventDefault()
                if (dangerBusy) return
                setDangerBusy(true)
                setDangerError('')
                try {
                  if (dangerMode === 'cancel') {
                    await save({
                      kind: 'cancel',
                      id: p.id,
                      revision: p.log.length,
                      fields: { reason: cancelReason.trim() },
                    })
                    setDangerMode(null)
                    setNotice('Workflow cancelled')
                  } else if (dangerMode === 'delete' && remove) {
                    if (!canSubmitDelete) {
                      setDangerError(`Type ${confirmPhrase} to confirm deletion.`)
                      setDangerBusy(false)
                      return
                    }
                    await remove(p.id)
                  }
                } catch (err) {
                  setDangerError(
                    err instanceof Error ? err.message : 'Action failed. Try again.',
                  )
                } finally {
                  setDangerBusy(false)
                }
              }}
            >
              <div className="pd-danger-copy">
                <strong>
                  {dangerMode === 'delete'
                    ? 'Delete this workflow permanently?'
                    : 'Cancel this workflow?'}
                </strong>
                <small>
                  {dangerMode === 'delete'
                    ? `This removes the workflow and its unshared draft files from the board. Type ${confirmPhrase} to confirm.`
                    : 'Pending reviews will close as Cancelled while keeping the full audit history intact.'}
                </small>
              </div>
              <div className="pd-danger-controls">
                {dangerMode === 'delete' ? (
                  <input
                    type="text"
                    className="pd-tabular"
                    aria-label={`Type ${confirmPhrase} to confirm deletion`}
                    placeholder={`Type ${confirmPhrase}`}
                    value={deleteTyped}
                    onChange={(e) => setDeleteTyped(e.target.value)}
                    autoFocus
                  />
                ) : (
                  <input
                    type="text"
                    aria-label="Cancellation reason (optional)"
                    placeholder="Reason for cancellation (optional)"
                    maxLength={160}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    autoFocus
                  />
                )}
                <div className="pd-danger-btns">
                  <button
                    type="button"
                    className="pd-btn-ghost"
                    disabled={dangerBusy}
                    onClick={() => {
                      setDangerMode(null)
                      setDangerError('')
                    }}
                  >
                    Keep workflow
                  </button>
                  <button
                    type="submit"
                    className="pd-btn-confirm is-decline"
                    disabled={
                      dangerBusy || (dangerMode === 'delete' && !canSubmitDelete)
                    }
                  >
                    {dangerBusy
                      ? dangerMode === 'delete'
                        ? 'Deleting…'
                        : 'Cancelling…'
                      : dangerMode === 'delete'
                        ? 'Delete permanently'
                        : 'Confirm cancel'}
                  </button>
                </div>
              </div>
              {dangerError && (
                <p className="pd-df-error" role="alert">
                  <AlertCircle size={14} />
                  <span>{dangerError}</span>
                </p>
              )}
            </motion.form>
          )}
        </AnimatePresence>

        {/* Title, status & compact metadata */}
        <div
          className="pd-head"
          onDoubleClick={(e) => {
            if (!isDrawer || !expand) return
            if ((e.target as HTMLElement).closest('button, input, a')) return
            expand()
          }}
        >
          <div className="pd-head-row">
            <h1>{p.title}</h1>
            <span className={`pd-status ${stageToneClass(stageText)}`}>
              {stageText}
            </span>
          </div>
          <div className="pd-meta-line">
            <span className="pd-tabular">{metaParts.join(' · ')}</span>
            {p.productId && !p.sku && isMarketing && (
              <AssignCode id={p.productId} />
            )}
            {p.workflow?.sharedFrom && !isGuest && (
              <button
                type="button"
                className="pd-inline-chip"
                onClick={() => visit(p.workflow!.sharedFrom!.artworkId)}
              >
                Linked to Master Artwork v.{p.workflow.sharedFrom.artworkVersion} ↗
              </button>
            )}
          </div>
          {!isGuest &&
            p.workflow?.workflowType === 'artwork' &&
            (p.workflow.nextStages?.length || 0) > 0 && (
              <div className="pd-branch-links">
                <span>Shared with:</span>
                {p.workflow.nextStages!.map((ns) => (
                  <button
                    key={ns.id}
                    type="button"
                    className="pd-inline-chip"
                    onClick={() => visit(ns.id)}
                  >
                    {ns.supplier}
                    {ns.artworkVersion ? ` (v.${ns.artworkVersion})` : ''} ↗
                  </button>
                ))}
              </div>
            )}
          {p.items.length > 1 && (
            <div className="pd-deliverable-switch">
              {p.items.map((it, idx) => (
                <button
                  key={it.name}
                  type="button"
                  aria-pressed={idx === itemIdx}
                  onClick={() => {
                    setItemIdx(idx)
                    setDraft(undefined)
                    setVersionIdx(Math.max(0, it.versions.length - 1))
                    setSelectedPrevIdx(null)
                    setPdfPageNum(1)
                    setActiveDecision(null)
                  }}
                >
                  {it.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Connected packaging production tracker (shown in full view only; drawer stays minimal) */}
        {!isDrawer && tracker.length > 0 && (
          <nav className="pd-tracker" aria-label="Production stages">
            {tracker.map((node, idx) => {
              const clickable = !!node.projectId
              const inner = (
                <>
                  <span className={`pd-node-dot is-${node.state}`} aria-hidden="true">
                    {node.state === 'done' ? (
                      <Check size={11} strokeWidth={3} />
                    ) : node.state === 'current' ? (
                      <span className="pd-node-core" />
                    ) : null}
                  </span>
                  <span className={`pd-node-label is-${node.state}`}>
                    {node.label}
                  </span>
                </>
              )
              return (
                <div className="pd-tracker-step" key={node.id}>
                  {idx > 0 && (
                    <span
                      className={`pd-tracker-line ${
                        tracker[idx - 1].state === 'done' ? 'is-done' : ''
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {clickable ? (
                    <button
                      type="button"
                      className="pd-node-btn"
                      title={
                        node.supplier
                          ? `Open ${node.label} · ${node.supplier}`
                          : `Open ${node.label}`
                      }
                      onClick={() => visit(node.projectId!)}
                    >
                      {inner}
                    </button>
                  ) : (
                    <span className="pd-node-btn is-static">{inner}</span>
                  )}
                </div>
              )
            })}
          </nav>
        )}

        {/* Main 2-column aligned desktop grid (vertical stack on mobile) */}
        <div className={`pd-body ${isGuest ? 'is-guest-layout' : ''}`}>
          {/* Left: Artwork Viewer (or Guest read-only summary card) */}
          {isGuest ? (
            <aside className="pd-guest-card">
              <span className="pd-guest-eyebrow">Read-only summary</span>
              <strong>{p.title}</strong>
              <dl className="pd-guest-facts">
                <div>
                  <dt>Item code</dt>
                  <dd className="pd-tabular">{p.sku || 'Item code pending'}</dd>
                </div>
                <div>
                  <dt>Channel</dt>
                  <dd>{p.workflow?.artworkChannel || p.category}</dd>
                </div>
                <div>
                  <dt>Current stage</dt>
                  <dd>
                    {stageName} · {versionLabel}
                  </dd>
                </div>
                {p.brand && (
                  <div>
                    <dt>Brand</dt>
                    <dd>{p.brand}</dd>
                  </div>
                )}
              </dl>
              <small>
                Artwork previews and internal review files require Marketing or
                Admin authorization.
              </small>
            </aside>
          ) : (
            <ProofStageViewer
              project={p}
              proof={proof}
              previousPreview={previousPreview}
              draft={needsUpload ? draft : undefined}
              stageLabel={stageName}
              versionOptions={versionOptions}
              selectedVersion={selectedVersionValue}
              onSelectVersion={(val) => {
                if (val.startsWith('prev:')) {
                  setSelectedPrevIdx(Number(val.slice(5)))
                } else if (val.startsWith('cur:')) {
                  setSelectedPrevIdx(null)
                  setVersionIdx(Number(val.slice(4)))
                }
                setPdfPageNum(1)
                setActiveDecision(null)
              }}
              isHistorical={!isLatestVersion || viewingPriorReadOnly}
              zoom={zoom}
              onZoom={setZoom}
              page={pdfPageNum}
              onPage={setPdfPageNum}
              allowDownload={isMarketing || isAdmin}
              isDrawer={isDrawer}
            />
          )}

          {/* Right: Information Panel with sticky iOS segmented control */}
          <section className="pd-panel">
            <div className="pd-seg-wrap">
              <div className="pd-segmented" role="tablist" aria-label="Project panel">
                {tabs.map((t) => {
                  const active = tab === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={active ? 'is-active' : undefined}
                      onClick={() => setTab(t.id)}
                    >
                      {active && (
                        <motion.span
                          className="pd-seg-pill"
                          layoutId={isDrawer ? 'pd-role-seg-drawer' : 'pd-role-seg-full'}
                          transition={{
                            type: 'spring',
                            stiffness: 420,
                            damping: 34,
                          }}
                        />
                      )}
                      <span className="pd-seg-text">{t.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pd-panel-scroll">
              {notice && (
                <div className="pd-toast" role="status">
                  <Check size={15} />
                  <span>{notice}</span>
                </div>
              )}

              {/* MARKETING · APPROVALS */}
              {isMarketing && (tab === 'approvals' || needsUpload) && (
                <div className="pd-section" style={tab !== 'approvals' ? {display:'none'} : undefined}>
                  {p.workflow?.remarks && (
                    <div className="pd-notes-block">
                      <span className="pd-block-label">
                        {p.workflow.workflowType === 'artwork' &&
                        p.workflow.artworkSubtype === 'Modify'
                          ? 'Modification brief'
                          : p.workflow.workflowType === 'artwork'
                            ? 'Artwork brief'
                            : 'Workflow brief'}
                      </span>
                      <p>{p.workflow.remarks}</p>
                      {needsUpload &&
                        p.workflow.workflowType === 'artwork' &&
                        p.workflow.artworkSubtype === 'Modify' &&
                        previousPreview && (
                          <small className="pd-brief-hint">
                            Previewing previous Master Artwork{' '}
                            {padVersion(previousPreview.versionNumber)} until
                            the updated file is attached.
                          </small>
                        )}
                    </div>
                  )}
                  {needsUpload ? (
                    <Workflow
                      key={p.id + '-' + itemIdx + '-' + p.log.length}
                      onPreview={file => { setDraft(file); setPdfPageNum(1) }}
                      p={p}
                      item={itemIdx}
                      save={async (command) => {
                        await save(command)
                        setDraft(undefined)
                        setSelectedPrevIdx(null)
                        setVersionIdx(item.versions.length)
                        setActiveDecision(null)
                        setNotice('Review started · ' + command.owners?.join(', '))
                      }}
                    />
                  ) : completed ? (
                    <div className="pd-focus-card">
                      <strong>{stageName} · {versionLabel} · Completed</strong>
                      <p>{approvedCount} of {totalGates} departments approved</p>
                      <small>Closed {date(p.closed!, true)} · {revisionCount} revisions</small>
                    </div>
                  ) : totalGates > 0 ? (
                    <div className="pd-progress-block">
                      <div className="pd-progress-head">
                        <span>
                          {approvedCount} of {totalGates} approved
                        </span>
                        <strong className="pd-tabular">{progressPct}%</strong>
                      </div>
                      <div className="pd-progress-track">
                        <div
                          className="pd-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="pd-empty-inline">
                      <strong>Review not started</strong>
                      <small>
                        Upload artwork or start a review to request department
                        approvals.
                      </small>
                    </div>
                  )}

                  {!needsUpload && <>
                  {(!isLatestVersion || viewingPriorReadOnly) && (
                    <div className="pd-history-banner">
                      {viewingPriorReadOnly && activePreviousPreview
                        ? `Viewing ${activePreviousPreview.kindLabel} ${padVersion(activePreviousPreview.versionNumber)}${activePreviousPreview.supplier ? ` · ${activePreviousPreview.supplier}` : ''} · ${activePreviousPreview.status} · ${date(activePreviousPreview.at)} · Read-only reference`
                        : `Viewing historical ${versionLabel} · Read-only record`}
                    </div>
                  )}

                  {gates.length > 0 && (
                    <ul className="pd-dept-list">
                      {gates.map((g) => {
                        const isPending = g.status === 'Pending'
                        const isApproved = g.status === 'Approved'
                        const isRejected = g.status === 'Rejected'
                        const isOverdue = isPending && g.due < now
                        const elapsed =
                          g.end && g.end >= g.start
                            ? duration(g.end - g.start)
                            : isPending && now >= g.start
                              ? duration(now - g.start)
                              : '—'
                        const reviewerName = isPending
                          ? defaultReviewerName(g.owner, p, g)
                          : g.reviewer || defaultReviewerName(g.owner, p, g)
                        const selectedChoice =
                          activeDecision?.owner === g.owner
                            ? activeDecision.declined
                              ? 'decline'
                              : 'approve'
                            : 'pending'

                        return (
                          <li key={g.owner} className="pd-dept-item">
                            <div className="pd-dept-row">
                              <div className="pd-dept-id">
                                <Badge name={g.owner} />
                                <div className="pd-dept-copy">
                                  <strong>{g.owner}</strong>
                                  {(!isDrawer || reviewerName || g.end) && (
                                    <small>
                                      {reviewerName || (isDrawer ? '' : 'Assigned reviewer')}
                                      {g.end
                                        ? `${reviewerName ? ' · ' : ''}${date(g.end, true)}`
                                        : ''}
                                    </small>
                                  )}
                                </div>
                              </div>

                              <div className="pd-dept-status">
                                {isPending ? (
                                  <span
                                    className={`pd-wait pd-tabular ${isOverdue ? 'is-late' : ''}`}
                                  >
                                    {elapsed}
                                    {isOverdue
                                      ? ` · ${duration(now - g.due)} late`
                                      : ''}
                                  </span>
                                ) : (
                                  <span
                                    className={`pd-decision-label ${
                                      isApproved
                                        ? 'is-approval'
                                        : isRejected
                                          ? 'is-decline'
                                          : 'is-muted'
                                    }`}
                                  >
                                    {isApproved ? (
                                      <Check size={13} strokeWidth={2.6} />
                                    ) : isRejected ? (
                                      <X size={13} strokeWidth={2.6} />
                                    ) : null}
                                    <span>{g.status}</span>
                                    <span className="pd-tabular">{elapsed}</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            {g.comment && (
                              <p className="pd-dept-note">{g.comment}</p>
                            )}

                            {g.evidence && (
                              <a
                                className="pd-evidence-link"
                                href={'/api/files/' + encodeURIComponent(g.evidence.id)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <Paperclip size={13} />
                                <span>{g.evidence.name}</span>
                              </a>
                            )}

                            {/* 3-position iOS Approve · Pending · Decline control */}
                            {canEdit && isPending && (
                              <div
                                className="pd-tri-seg"
                                role="group"
                                aria-label={`Decision for ${g.owner}`}
                              >
                                <button
                                  type="button"
                                  aria-pressed={selectedChoice === 'approve'}
                                  className={
                                    selectedChoice === 'approve'
                                      ? 'is-approve'
                                      : undefined
                                  }
                                  onClick={() =>
                                    setActiveDecision({
                                      owner: g.owner,
                                      declined: false,
                                    })
                                  }
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={selectedChoice === 'pending'}
                                  className={
                                    selectedChoice === 'pending'
                                      ? 'is-pending'
                                      : undefined
                                  }
                                  onClick={() => setActiveDecision(null)}
                                >
                                  Pending
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={selectedChoice === 'decline'}
                                  className={
                                    selectedChoice === 'decline'
                                      ? 'is-decline'
                                      : undefined
                                  }
                                  onClick={() =>
                                    setActiveDecision({
                                      owner: g.owner,
                                      declined: true,
                                    })
                                  }
                                >
                                  Decline
                                </button>
                              </div>
                            )}

                            <AnimatePresence initial={false}>
                              {canEdit &&
                                isPending &&
                                activeDecision?.owner === g.owner && (
                                  <InlineDecisionForm
                                    p={p}
                                    itemIndex={itemIdx}
                                    versionLabel={versionLabel}
                                    gate={g}
                                    declined={activeDecision.declined}
                                    cancel={() => setActiveDecision(null)}
                                    onDone={(msg) => {
                                      setActiveDecision(null)
                                      setNotice(msg)
                                    }}
                                    save={save}
                                  />
                                )}
                            </AnimatePresence>
                          </li>
                        )
                      })}
                    </ul>
                  )}

                  </>}

                  {/* Contextual workflow actions (only when permitted, separate from dept approval) */}
                  {isLatestVersion && (
                    <div className="pd-inline-workflows">
                      {p.signed && (
                        <Handoff
                          key={p.id + p.log.length}
                          p={p}
                          save={save}
                          suppliers={suppliers}
                        />
                      )}
                      {p.workflow?.workflowType === 'artwork' &&
                        !!p.signed &&
                        !p.state &&
                        proof?.correction?.status !== 'Pending' &&
                        gates.every((g) => g.status === 'Approved') && (
                          <ReviseMasterArtworkForm
                            key={p.id + '-revise-' + itemIdx + '-' + item.versions.length}
                            p={p}
                            itemIndex={itemIdx}
                            nextVersion={displayVersion(p, item.versions.length + 1)}
                            save={async (c) => {
                              await save(c)
                              setSelectedPrevIdx(null)
                              setVersionIdx(item.versions.length)
                            }}
                            onDone={(msg) => setNotice(msg)}
                          />
                        )}
                      {stage(p) === 'Sign-off' && (
                        <div className="pd-action-box">
                          <Workflow
                            key={itemIdx + '-' + p.log.length}
                            p={p}
                            item={itemIdx}
                            save={async (command) => {
                              const saved = await save(command)
                              setNotice(
                                command.kind === 'close'
                                  ? 'Project closed'
                                  : command.kind === 'sign'
                                    ? 'Final sign-off recorded'
                                    : 'Workflow updated',
                              )
                              return saved
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ADMIN & GUEST · OVERVIEW */}
              {tab === 'overview' && !isMarketing && (
                <div className="pd-section">
                  <div className="pd-kpi-grid">
                    <div className="pd-kpi">
                      <strong className="pd-tabular">
                        {totalGates ? `${progressPct}%` : '—'}
                      </strong>
                      <span>
                        {totalGates ? 'Progress' : 'Review not started'}
                      </span>
                    </div>
                    <div className="pd-kpi">
                      <strong className="pd-tabular">{projectAge}</strong>
                      <span>Project age</span>
                    </div>
                    <div className="pd-kpi">
                      <strong className="pd-tabular">{revisionCount}</strong>
                      <span>Revisions</span>
                    </div>
                  </div>

                  <div className="pd-focus-card">
                    <div className="pd-focus-top">
                      <strong>
                        {stageName} · {versionLabel}
                      </strong>
                      <span className={`pd-status ${stageToneClass(stageText)}`}>
                        {stageText}
                      </span>
                    </div>
                    <p>
                      {totalGates
                        ? `${approvedCount} of ${totalGates} required departments approved`
                        : 'Review has not started for this version.'}
                    </p>
                    {pendingGates.length > 0 && (
                      <small>
                        Waiting for{' '}
                        {pendingGates.map((g) => g.owner).join(' and ')}
                      </small>
                    )}
                  </div>

                  {/* Admin-only overdue breakdown */}
                  {isAdmin && overdueGates.length > 0 && (
                    <div className="pd-overdue-block">
                      <span className="pd-block-label">Overdue reviews</span>
                      <ul className="pd-dept-list">
                        {overdueGates.map((g) => (
                          <li key={g.owner} className="pd-overdue-row">
                            <div>
                              <strong>{g.owner}</strong>
                              <small>Due {date(g.due)}</small>
                            </div>
                            <span className="pd-wait is-late pd-tabular">
                              {duration(now - g.due)} overdue
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {isAdmin && p.workflow?.remarks && (
                    <div className="pd-notes-block">
                      <span className="pd-block-label">
                        {p.workflow.workflowType === 'artwork' &&
                        p.workflow.artworkSubtype === 'Modify'
                          ? 'Modification brief'
                          : p.workflow.workflowType === 'artwork'
                            ? 'Artwork brief'
                            : 'Workflow brief'}
                      </span>
                      <p>{p.workflow.remarks}</p>
                    </div>
                  )}
                </div>
              )}

              {/* ALL ROLES · TIMELINE */}
              {tab === 'timeline' && (
                <div className="pd-section">
                  {timelineGroups.length === 0 ? (
                    <div className="pd-empty-inline">
                      <strong>No review intervals yet</strong>
                      <small>
                        Department review timelines appear once a proof is sent
                        for review.
                      </small>
                    </div>
                  ) : (
                    timelineGroups.map((group) => {
                      const span = Math.max(1, group.end - group.start)
                      return (
                        <div className="pd-tl-group" key={group.key}>
                          <div className="pd-tl-head">
                            <strong>{group.title}</strong>
                            <span className="pd-tabular">
                              {date(group.start, true)}
                            </span>
                          </div>
                          <ul className="pd-tl-list">
                            {group.gates.map((g, i) => {
                              const stop =
                                g.end ?? (g.status === 'Pending' ? now : undefined)
                              const durText =
                                stop && stop >= g.start
                                  ? duration(stop - g.start)
                                  : '—'
                              const leftPct = Math.max(
                                0,
                                (100 * (g.start - group.start)) / span,
                              )
                              const widthPct = stop
                                ? Math.max(
                                    3,
                                    (100 * Math.max(0, stop - g.start)) / span,
                                  )
                                : 0
                              const toneClass =
                                g.status === 'Approved'
                                  ? 'is-approval'
                                  : g.status === 'Rejected'
                                    ? 'is-decline'
                                    : g.status === 'Pending'
                                      ? 'is-active'
                                      : 'is-muted'
                              return (
                                <li
                                  key={`${g.owner}-${g.start}-${i}`}
                                  className="pd-tl-row"
                                >
                                  <div className="pd-tl-meta">
                                    <strong>{g.owner}</strong>
                                    <span className={`pd-tl-status ${toneClass}`}>
                                      {g.status}
                                    </span>
                                    <span className="pd-tabular pd-tl-dur">
                                      {durText}
                                    </span>
                                  </div>
                                  <div className="pd-tl-track" aria-hidden="true">
                                    <span
                                      className={`pd-tl-bar ${toneClass}`}
                                      style={{
                                        left: `${leftPct}%`,
                                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="pd-tl-times pd-tabular">
                                    <span>Req {date(g.start)}</span>
                                    <span>
                                      {g.end
                                        ? `Resp ${date(g.end)}`
                                        : g.status === 'Pending'
                                          ? 'Pending response'
                                          : '—'}
                                    </span>
                                  </div>
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )
                    })
                  )}
                </div>
              )}

              {/* ALL ROLES · ACTIVITY */}
              {tab === 'activity' && (
                <div className="pd-section">
                  {activities.length === 0 ? (
                    <div className="pd-empty-inline">
                      <strong>No activity recorded yet</strong>
                      <small>Updates and review events will appear here.</small>
                    </div>
                  ) : (
                    <ul className="pd-activity-list">
                      {activities.map((entry, idx) => {
                        const info = eventTone(entry.label)
                        const expanded = expandedActivity === idx
                        const suffix =
                          !isGuest && entry.item !== undefined && p.items[entry.item]
                            ? ` · ${p.items[entry.item].name}${entry.version ? ' ' + padVersion(entry.version) : ''}`
                            : ''
                        return (
                          <li key={`${entry.at}-${idx}`}>
                            <button
                              type="button"
                              className="pd-activity-row"
                              onClick={() =>
                                setExpandedActivity(expanded ? null : idx)
                              }
                            >
                              <span
                                className={`pd-act-dot is-${info.tone}`}
                                aria-hidden="true"
                              />
                              <div className="pd-act-copy">
                                <span className="pd-act-title">
                                  {entry.label}
                                  {suffix}
                                </span>
                                <small className="pd-act-sub">
                                  <span className={`pd-act-tag is-${info.tone}`}>
                                    {info.tag}
                                  </span>
                                  {!isGuest && entry.operator
                                    ? ` · ${entry.operator}`
                                    : ''}
                                </small>
                                {expanded && (
                                  <small className="pd-act-exact pd-tabular">
                                    {date(entry.at)} AST
                                    {!isGuest && entry.at !== entry.recorded
                                      ? ` · Recorded ${date(entry.recorded)} AST`
                                      : ''}
                                  </small>
                                )}
                              </div>
                              <span
                                className="pd-act-time pd-tabular"
                                title={date(entry.at) + ' AST'}
                              >
                                {relativeTime(entry.at, now)}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </dialog>
  )
}
