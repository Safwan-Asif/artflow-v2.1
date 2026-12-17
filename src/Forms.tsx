import { useState, type FormEvent } from 'react'
import {
  categories,
  current,
  day,
  departments,
  stage,
  type Command,
  type Project,
  type Owner,
} from './domain'
import { dateInput } from './metrics'
export type Save = (c: Command) => Promise<void>
export async function attachment(file: File) {
  if (file.size > 8 * 1024 * 1024)
    throw Error('Maximum attachment size is 8 MB')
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
function DateField({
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
}: {
  p?: Project
  item?: number
  save: Save
}) {
  const [rejected, reject] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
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
  const title = {
    create: 'Create project',
    sign: 'Record final sign-off',
    close: 'Close ticket',
    decision: 'Record decision',
    upload: proof ? 'Submit revision' : 'Start review',
  }[kind]
  if (p && (p.closed || p.state || (kind === 'decision' && !pending?.length)))
    return null
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const form = new FormData(e.currentTarget)
      const fields = Object.fromEntries(
        [...form].filter(([, v]) => typeof v === 'string'),
      ) as Record<string, string>
      const file = form.get('file')
      const files =
        file instanceof File && file.size ? await attachment(file) : {}
      await save({
        kind,
        fields,
        item,
        id: p?.id,
        revision: p?.log.length,
        owners: form.getAll('owners') as Owner[],
        ...files,
      })
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <h3>{title}</h3>
      <small>All times in Qatar · Record Outlook actions manually</small>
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
          <label>
            Proof type
            <input required name="proof" placeholder="Digital proof" />
          </label>
          <label>
            Attachment · up to 8 MB
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              name="file"
            />
          </label>
          <DateField name="artwork" label="Artwork received" />
          <DateField name="review" label="Review requested" />
          <DateField name="due" label="Review deadline" offset={2 * day} />
          <fieldset>
            <legend>Required reviews</legend>
            {departments.map((o) => (
              <label key={o}>
                <input type="checkbox" name="owners" value={o} />
                {o}
              </label>
            ))}
          </fieldset>
        </>
      )}
      {kind === 'decision' && (
        <>
          <label>
            Department
            <select name="owner">
              {pending?.map((g) => (
                <option key={g.owner}>{g.owner}</option>
              ))}
            </select>
          </label>
          <label>
            Reviewer
            <input required name="reviewer" />
          </label>
          <label>
            Decision
            <select
              name="status"
              onChange={(e) => reject(e.target.value === 'Rejected')}
            >
              <option>Approved</option>
              <option>Rejected</option>
            </select>
          </label>
          <label>
            {rejected ? 'Rejection reason' : 'Review comment'}
            <textarea name="comment" maxLength={200} rows={2} />
          </label>
          <DateField name="response" label="Actual response" />
          {rejected && (
            <>
              <small>
                Rejection cancels other pending reviews on this proof.
              </small>
              <label>
                Correction owner
                <select name="correction" defaultValue="Supplier">
                  {departments.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
              <DateField name="sent" label="Correction requested" />
              <DateField
                name="due"
                offset={2 * day}
                label="Correction deadline"
              />
            </>
          )}
        </>
      )}
      {kind === 'sign' && (
        <DateField name="signed" label="Actual final approval" />
      )}
      {kind === 'close' && (
        <DateField
          name="communicated"
          label="Approval communicated to Procurement"
        />
      )}
      {error && (
        <p role="alert" className="bad">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : title}
      </button>
    </form>
  )
}
