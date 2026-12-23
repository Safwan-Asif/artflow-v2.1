import { useState, type FormEvent } from 'react'
import { Paperclip, Check, CalendarClock, Link2 } from 'lucide-react'
import {
  categories,
  current,
  day,
  defaultReviewerName,
  displayVersion,
  departments,
  hour,
  stage,
  type Command,
  type Project,
  type Owner,
} from './domain'
import { dateInput } from './metrics'
export type Save = (c: Command) => Promise<void>
export async function attachment(file: File) {
  if (file.size > 5 * 1024 * 1024)
    throw Error('Maximum attachment size is 5 MB')
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Cannot read attachment'))
    reader.readAsDataURL(file)
  })
  if (!file.type.startsWith('image/')) return { file: data }
  const img = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 160 / Math.max(img.width, img.height))
  canvas.width = img.width * scale
  canvas.height = img.height * scale
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  img.close()
  return { file: data, thumb: canvas.toDataURL('image/jpeg', 0.85) }
}
export function DateField({
  name,
  label,
  offset = 0,
}: {
  name: string
  label: string
  offset?: number
}) {
  return (
    <label>
      {label}
      <input
        type="datetime-local"
        step="1"
        required
        name={name}
        defaultValue={dateInput(Date.now() + offset)}
      />
    </label>
  )
}
export function Workflow({
  p,
  item = 0,
  save,
  decision,
  onPreview,
}: {
  onPreview?: (file?: File) => void
  decision?: { owner: Owner; declined: boolean; cancel: () => void }
  p?: Project
  item?: number
  save: Save
}) {
  const rejected = !!decision?.declined
  const [file, setFile] = useState<File>()
  const [artworkLink, setArtworkLink] = useState('')
  const [reuse, setReuse] = useState(false)
  const [received, setReceived] = useState('')
  const [review, setReview] = useState('')
  const [deadline, setDeadline] = useState('')
  const ready = !!file || reuse
  const sla = p?.workflow?.priority === 'Urgent' ? 12 : p?.workflow?.priority === 'High' ? 24 : 48
  const reviewStart = review || received
  const startMs = Date.parse(reviewStart + '+03:00')
  const due = deadline || (Number.isFinite(startMs) ? dateInput(startMs + sla * hour) : '')
  function selectFile(next?: File) {
    setError('')
    setReuse(false)
    setFile(undefined)
    onPreview?.()
    if (!next) return
    if (!next.size || next.size > 5 * 1024 * 1024 ||
        !['application/pdf','image/png','image/jpeg'].includes(next.type)) {
      setError('Choose a PNG, JPG or PDF up to 5 MB.')
      return
    }
    setFile(next)
    onPreview?.(next)
    setReceived(dateInput(Date.now()))
    setReview('')
    setDeadline('')
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [selectedFileName, setSelectedFileName] = useState(''),
    [customTime, setCustomTime] = useState(() => Boolean(p?.workflow?.historical)),
    [pickedDate, setPickedDate] = useState(() =>
      dateInput(Date.now() - 60_000).slice(0, 10),
    ),
    [pickedTime, setPickedTime] = useState(() =>
      dateInput(Date.now() - 60_000).slice(11, 16),
    )
  const proof = p && current(p.items[item])
  const pending = proof?.gates.filter((g) => g.status === 'Pending')
  const kind = !p
    ? 'create'
    : stage(p) === 'Sign-off'
      ? p.signed
        ? 'close'
        : 'sign'
      : !proof || proof.correction?.status === 'Pending'
        ? 'upload'
        : 'decision'
  const stageType = p?.workflow?.workflowType
  const proofName = proof?.type || (stageType === 'digital_proof' ? 'Digital Proof' :
    stageType === 'cromalin' ? 'Cromalin' : stageType === 'cylinder_proof' ? 'Cylinder Proof' : 'Artwork')
  const initialOwners = (() => {
    if (proof?.gates.length) return proof.gates.map((g) => g.owner)
    if (p?.workflow?.selectedReviewDepts)
      return p.workflow.selectedReviewDepts
    return ['Quality', 'Arabic'] as Owner[]
  })()
  const [selectedOwners, setSelectedOwners] = useState<Owner[]>(initialOwners)
  const title = {
    create: 'Create project',
    sign: 'Record final sign-off',
    close: 'Close ticket',
    decision: rejected ? 'Confirm decline' : 'Confirm approval',
    upload: 'Start Review · ' + selectedOwners.length + (selectedOwners.length === 1 ? ' Department' : ' Departments'),
  }[kind]
  if (p && (p.closed || p.state || (kind === 'decision' && !pending?.length)))
    return null
  if (kind === 'decision' && !decision) return null
  function toggleOwner(owner: Owner) {
    setSelectedOwners((prev) =>
      prev.includes(owner)
        ? prev.filter((o) => o !== owner)
        : [...prev, owner],
    )
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (kind === 'upload' && !ready) {
      setError('Attach a proof before requesting review.')
      return
    }
    if (kind === 'upload' && !selectedOwners.length) {
      setError('Select at least one review department.')
      return
    }
    const cleanUploadLink = artworkLink.trim()
    if (kind === 'upload' && stageType === 'artwork' && cleanUploadLink) {
      if (
        !URL.canParse(cleanUploadLink) ||
        new URL(cleanUploadLink).protocol !== 'https:'
      ) {
        setError('Enter a valid HTTPS link.')
        return
      }
    }
    let customCombined = ''
    let customMs = NaN
    if (customTime && kind !== 'create' && kind !== 'upload') {
      if (!pickedDate) {
        setError('Choose a date.')
        return
      }
      const tp = pickedTime || '12:00'
      customCombined = `${pickedDate}T${tp.length === 5 ? `${tp}:00` : tp}`
      customMs = Date.parse(customCombined + '+03:00')
      if (!Number.isFinite(customMs)) {
        setError('Enter a valid date and time.')
        return
      }
      if (customMs > Date.now()) {
        setError('Date and time cannot be in the future.')
        return
      }
    }
    setBusy(true)
    setError('')
    try {
      const form = new FormData(e.currentTarget)
      const fields = Object.fromEntries(
        [...form].filter(([, v]) => typeof v === 'string'),
      ) as Record<string, string>
      if (customTime && customCombined) {
        if (kind === 'sign') {
          fields.signed = customCombined
        } else if (kind === 'close') {
          fields.communicated = customCombined
        } else if (kind === 'decision') {
          fields.response = customCombined
          fields.sent = customCombined
          fields.due = dateInput(customMs + 2 * day)
        }
      }
      const chosen = kind === 'upload' ? file : form.get('file')
      if (kind === 'decision' && chosen instanceof File && chosen.size)
        fields.evidenceName = chosen.name
      const files =
        chosen instanceof File && chosen.size ? await attachment(chosen) : {}
      await save({
        kind,
        fields,
        item,
        id: p?.id,
        revision: p?.log.length,
        owners:
          kind === 'upload'
            ? selectedOwners
            : (form.getAll('owners') as Owner[]),
        ...(kind === 'upload' && stageType === 'artwork' && cleanUploadLink
          ? { meta: { attachmentLink: cleanUploadLink } }
          : {}),
        ...files,
      })
      setSelectedFileName('')
      setArtworkLink('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="pd-wf-form" onSubmit={submit}>
      <div className="pd-wf-head">
        <h3>{kind === 'upload' && p
          ? (proof ? 'Revised ' : '') + proofName + ' · V' + displayVersion(p, p.items[item].versions.length + 1)
          : title}</h3>
        {kind === 'upload' && <small>Awaiting {proof?.correction?.owner || (stageType && stageType !== 'artwork' ? p?.supplier || 'Supplier' : p?.workflow?.assignedApprovers?.Design?.userName || 'Design')}</small>}
      </div>
      {kind !== 'create' && kind !== 'upload' && (
        <>
          <div className="pd-time-toggle" role="group" aria-label="Timestamp mode">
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
        </>
      )}
      {kind === 'create' && (
        <>
          <label>
            Project title
            <input required name="title" maxLength={200} />
          </label>
          <label>
            Category
            <select name="category">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Deliverables, separated by commas
            <input
              required
              name="deliverables"
              placeholder="Front label, Carton"
              maxLength={200}
            />
          </label>
          <div className="fields">
            {['company', 'brand', 'sku', 'supplier'].map((k) => (
              <label key={k}>
                {k === 'sku' ? 'SKU' : k}
                <input name={k} maxLength={200} />
              </label>
            ))}
          </div>
          <DateField label="Procurement request received" name="received" />
          <DateField
            label="Project deadline"
            name="deadline"
            offset={7 * day}
          />
          <label>
            <input type="checkbox" name="urgent" /> High priority
          </label>
        </>
      )}
      {kind === 'upload' && (
        <>
          <input type="hidden" name="proof" value={proofName} />
          <label className="pd-upload-drop" data-ready={ready}
            onDragOver={e => e.preventDefault()}
            onDrop={e => {e.preventDefault(); selectFile(e.dataTransfer.files[0])}}>
            <Paperclip size={20}/>
            <strong>{file?.name || (reuse ? p?.workflow?.attachmentFileName || 'Captured file' : 'Drop a file or browse')}</strong>
            <small>{file ? (file.size / 1048576).toFixed(2) + ' MB · Choose another file' : 'PNG, JPG or PDF · Up to 5 MB'}</small>
            <input type="file" name="file" aria-label="Upload proof file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={e=>{selectFile(e.target.files?.[0]);e.target.value=''}}/>
          </label>
          {file && <button className="pd-btn-ghost" type="button" onClick={()=>selectFile()}>Remove file</button>}
          {stageType === 'artwork' && (
            <label className="pd-df-field">
              <span>
                <Link2 size={13} aria-hidden="true" /> Reference or artwork link (optional)
              </span>
              <input
                type="url"
                name="link"
                placeholder="https://drive.google.com/..."
                value={artworkLink}
                onChange={(e) => {
                  setArtworkLink(e.target.value)
                  if (error) setError('')
                }}
              />
            </label>
          )}
          {!proof && !file && p?.workflow?.attachmentId && (
            <label className="pd-wf-reuse">
              <input type="checkbox" name="reuse" checked={reuse}
                onChange={e=>{selectFile();setReuse(e.target.checked);setReceived(dateInput(Date.now()));setReview('');setDeadline('')}}/>
              Use captured file · {p.workflow.attachmentFileName || 'Original attachment'}
            </label>
          )}
          {ready && <>
          <small>Qatar time · Review dates can be historical</small>
          <label className="pd-df-field"><span>{stageType === 'artwork' ? 'Artwork received' : 'Proof received'}</span>
            <input type="datetime-local" step="1" required name="artwork" value={received} onChange={e=>setReceived(e.target.value)}/>
          </label>
          <label className="pd-df-field"><span>Review requested</span>
            <input type="datetime-local" step="1" required name="review" value={reviewStart} onChange={e=>setReview(e.target.value)}/>
          </label>
          <label className="pd-df-field"><span>Review deadline</span>
            <input type="datetime-local" step="1" required name="due" value={due} onChange={e=>setDeadline(e.target.value)}/>
          </label>
          <div className="pd-wf-depts">
            <span>Review departments</span>
            <div className="pd-dept-picks" role="group" aria-label="Review departments">
              {departments.map((o) => {
                const active = selectedOwners.includes(o)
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
          </>}
        </>
      )}
      {kind === 'decision' && decision && (
        <>
          <input type="hidden" name="owner" value={decision.owner} />
          <input
            type="hidden"
            name="status"
            value={rejected ? 'Rejected' : 'Approved'}
          />
          <input
            type="hidden"
            name="reviewer"
            value={defaultReviewerName(decision.owner, p)}
          />
          <input type="hidden" name="response" value="auto" />
          <label className="pd-df-attach">
            <Paperclip size={14} />
            <span>
              {selectedFileName || 'Supporting file · optional, up to 5 MB'}
            </span>
            <input
              type="file"
              name="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) =>
                setSelectedFileName(e.target.files?.[0]?.name || '')
              }
            />
          </label>
          <label className="pd-df-field">
            <span>Remarks (optional)</span>
            <textarea
              name="comment"
              maxLength={200}
              rows={2}
            />
          </label>
          {rejected && (
            <>
              <small>
                Rejection cancels other pending reviews on this proof.
              </small>
              <label className="pd-df-field">
                <span>Correction owner</span>
                <select
                  name="correction"
                  defaultValue={
                    p?.workflow?.workflowType === 'artwork'
                      ? 'Design'
                      : 'Supplier'
                  }
                >
                  {departments.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
              <input type="hidden" name="sent" value="auto" />
              <input type="hidden" name="due" value="auto" />
            </>
          )}
        </>
      )}
      {kind === 'sign' && <input type="hidden" name="signed" value="auto" />}
      {kind === 'close' && (
        <input type="hidden" name="communicated" value="auto" />
      )}
      {error && (
        <p role="alert" className="pd-df-error">
          {error}
        </p>
      )}
      {(kind !== 'upload' || ready) && <div className="pd-df-actions">
        {decision && (
          <button
            type="button"
            className="pd-btn-ghost"
            onClick={decision.cancel}
            disabled={busy}
          >
            Cancel
          </button>
        )}
        <button className="pd-btn-confirm is-approve" disabled={busy}>
          {busy ? 'Saving…' : title}
        </button>
      </div>}
    </form>
  )
}
