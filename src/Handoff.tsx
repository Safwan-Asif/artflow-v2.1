import {productLabel} from './productMatch.ts'
import { useState, type FormEvent } from 'react'
import { day, departments, type Owner, type Project } from './domain'
import { nextProof } from './progression'
import { attachment, DateField, type Save } from './Forms'

export function Handoff({
  p,
  save,
  suppliers,
}: {
  p: Project
  save: Save
  suppliers: string[]
}) {
  const [open, setOpen] = useState(false)
  const [historical, setHistorical] = useState(!!p.workflow?.historical)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = nextProof(p)
  const w = p.workflow
  if (!next || !w || (w.workflowType !== 'artwork' && w.nextStages?.length))
    return null
  if (!open)
    return (
      <button className="primary" onClick={() => setOpen(true)}>
        {w.nextStages?.length
          ? 'Add another supplier proof'
          : 'Proceed to ' + next.label + ' →'}
      </button>
    )
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = new FormData(e.currentTarget)
      const fields = Object.fromEntries(
        [...data].filter(([, v]) => typeof v === 'string'),
      ) as Record<string, string>
      const file = data.get('file')
      const proof = file instanceof File && file.size ? file : null
      if (!proof && !fields.link.trim())
        throw Error('Choose a proof file or paste an HTTPS link.')
      const owners = data.getAll('owners') as Owner[]
      if (!owners.length) throw Error('Choose review departments.')
      await save({
        kind: 'create',
        id: p.id,
        revision: p.log.length,
        fields,
        owners,
        ...(proof ? await attachment(proof) : {}),
        meta: {
          historical,
          attachmentFileName: proof?.name,
          attachmentLink: fields.link.trim() || undefined,
        },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start proof.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="handoff" onSubmit={submit}>
      <h3>
        {next.label} · {productLabel(p)}
      </h3>
      <small>
        {p.brand} · {p.title} · Qatar time
      </small>
      <label>
        Supplier
        <input
          name="supplier"
          list="proof-suppliers"
          required
          maxLength={200}
          readOnly={w.workflowType !== 'artwork' && !!p.supplier}
          defaultValue={w.nextStages?.length ? '' : p.supplier}
        />
      </label>
      <datalist id="proof-suppliers">
        {suppliers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <label>
        Proof · up to 5 MB
        <input
          name="file"
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
        />
      </label>
      <label>
        Or proof link
        <input name="link" type="url" placeholder="https://" />
      </label>
      <label>
        <input
          type="checkbox"
          checked={historical}
          onChange={(e) => setHistorical(e.target.checked)}
        />{' '}
        Historical proof
      </label>
      {!p.closed && (
        <DateField
          name="communicated"
          label="Previous approval sent to Procurement"
        />
      )}
      <DateField name="received" label="Proof received" />
      {historical && <DateField name="review" label="Review requested" />}
      <DateField name="deadline" label="Review deadline" offset={2 * day} />
      <fieldset>
        <legend>Review departments</legend>
        {departments.map((owner) => (
          <label key={owner}>
            <input
              type="checkbox"
              name="owners"
              value={owner}
              defaultChecked={p.items[0]?.versions
                .at(-1)
                ?.gates.some((g) => g.owner === owner)}
            />
            {owner}
          </label>
        ))}
      </fieldset>
      {!p.closed && (
        <small>
          Starting this proof closes the signed stage and keeps its approval
          history.
        </small>
      )}
      {error && (
        <p role="alert" className="bad">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : 'Start ' + next.label}
      </button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  )
}
