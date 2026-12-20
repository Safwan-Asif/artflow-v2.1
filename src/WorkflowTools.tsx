import { createContext, useContext, useState, type FormEvent } from 'react'
import { shortId } from './productMatch'
import { date } from './metrics'
import { attachment } from './Forms'
import './phaseOne.css'

export const WorkflowTools = createContext<{
  headers: () => Record<string, string>
  refresh: () => void
} | null>(null)
export function AssignCode({ id }: { id: string }) {
  const api = useContext(WorkflowTools)!
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const sku = new FormData(e.currentTarget).get('sku')
    setBusy(true)
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { ...api.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'assign-code', productId: id, sku }),
      })
      const result = await res.json()
      if (!res.ok) throw Error(result.error || 'Could not assign item code')
      setOpen(false)
      api.refresh()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="wf-code">
      <small title={id}>Item code pending · {shortId(id)}</small>
      {open ? (
        <form onSubmit={submit}>
          <label>
            Official item code
            <input name="sku" autoFocus required maxLength={80} />
          </label>
          <small>
            This updates every workflow linked to this product. Check the code
            before saving.
          </small>
          {error && (
            <p role="alert" className="bad">
              {error}
            </p>
          )}
          <div className="row">
            <button type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              Save item code
            </button>
          </div>
        </form>
      ) : (
        <button
          className="wf-link"
          onClick={() => {
            setError('')
            setOpen(true)
          }}
        >
          + Assign item code
        </button>
      )}
    </div>
  )
}

type DraftRow = { id: string; title: string; updated_at: string }
export function DraftTools<
  T extends { title: string; selectedDepts: string[]; touched: string[] },
>({
  form,
  files,
  restore,
  saveId,
  hasContent,
  activeId,
  title,
}: {
  title?:string
  activeId?: string
  form: T
  files: File[]
  restore: (form: T, files: File[], id: string) => void
  saveId: (id?: string) => void
  hasContent: boolean
}) {
  const api = useContext(WorkflowTools)!
  const [rows, setRows] = useState<DraftRow[]>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [selected, select] = useState<DraftRow>()
  async function request(path = '', method = 'GET', body?: unknown) {
    const r = await fetch('/api/drafts' + path, {
      method,
      headers: { ...api.headers(), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!r.ok)
      throw Error(
        r.status === 404
          ? 'Draft no longer available.'
          : r.status === 413
            ? 'Draft too large. Use a proof link.'
            : 'Draft request failed. Check your connection.',
      )
    return r.status === 204 ? null : r.json()
  }
  async function act(fn: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await fn()
    } catch (e) {
      setMessage(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    const media = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        data: (await attachment(file)).file,
      })),
    )
    const { id } = await request('', 'POST', { form, files: media,title })
    saveId(id)
    setRows(undefined)
    setMessage('Copy saved for Marketing, including attachments.')
  }
  async function resume(row: DraftRow) {
    const value = await request('/' + row.id)
    if (
      typeof value.form.title !== 'string' ||
      !Array.isArray(value.form.selectedDepts) ||
      !Array.isArray(value.form.touched)
    )
      throw Error('Invalid draft.')
    const media = await Promise.all(
      value.files.map(async (file: { name: string; data: string }) => {
        const blob = await (await fetch(file.data)).blob()
        return new File([blob], file.name, { type: blob.type })
      }),
    )
    restore(value.form, media, row.id)
    setRows(undefined)
    select(undefined)
  }
  return (
    <div className="wf-drafts">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          act(async () => {
            select(undefined)
            setRows(rows ? undefined : await request())
          })
        }
      >
        {rows ? 'Close drafts' : 'Marketing drafts'}
      </button>
      {hasContent && (
        <button type="button" disabled={busy} onClick={() => act(save)}>
          Save a copy
        </button>
      )}
      {(rows || message) && (
        <div className="wf-draft-list">
          {message && (
            <div role="status">
              {message}{' '}
              <button type="button" onClick={() => setMessage('')}>
                Dismiss
              </button>
            </div>
          )}
          {rows && !rows.length && <small>No saved copies.</small>}
          {rows?.map((row) => (
            <div key={row.id}>
              <strong>{row.title}</strong>
              <small>{date(Date.parse(row.updated_at))}</small>
              {selected === row ? (
                <>
                  <small>
                    Resume replaces the form on this device. Delete removes this
                    shared copy.
                  </small>
                  <button
                    disabled={busy}
                    type="button"
                    onClick={() => act(() => resume(row))}
                  >
                    Resume
                  </button>
                  <button
                    disabled={busy}
                    type="button"
                    onClick={() =>
                      act(async () => {
                        await request('/' + row.id, 'DELETE')
                        if (activeId === row.id) saveId(undefined)
                        select(undefined)
                        setRows(rows.filter((r) => r.id !== row.id))
                      })
                    }
                  >
                    Delete copy
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => select(row)}>
                  Choose
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
