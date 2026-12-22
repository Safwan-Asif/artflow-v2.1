import { productLabel } from './productMatch.ts'
import { useMemo, useState, type FormEvent } from 'react'
import {
  day,
  departments,
  displayVersion,
  isInternalDesignName,
  type Owner,
  type Project,
} from './domain'
import { key } from './libraryData'
import { nextProof } from './progression'
import { attachment, DateField, type Save } from './Forms'

export function Handoff({
  p,
  save,
  suppliers,
  initialOpen = false,
  initialSupplier,
  buttonLabel,
  onDone,
  onCancel,
}: {
  p: Project
  save: Save
  suppliers: string[]
  initialOpen?: boolean
  initialSupplier?: string
  buttonLabel?: string
  onDone?: () => void
  onCancel?: () => void
}) {
  const w = p.workflow
  const next = nextProof(p)
  const isArtwork = w?.workflowType === 'artwork'
  const cleanSuppliers = useMemo(
    () =>
      [...new Set(suppliers.filter((s) => !isInternalDesignName(s)))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [suppliers],
  )

  const signedVersions = useMemo(() => {
    const primary = p.items[0]?.versions || []
    const list: number[] = []
    primary.forEach((v, idx) => {
      const verNum = displayVersion(p, idx + 1)
      const isLatest = idx === primary.length - 1
      const isSigned = isLatest
        ? Boolean(p.signed)
        : v.gates.length > 0 && v.gates.every((g) => g.status === 'Approved')
      if (isSigned) list.push(verNum)
    })
    if (!list.length) {
      list.push(displayVersion(p, Math.max(1, primary.length)))
    }
    return [...new Set(list)].sort((a, b) => a - b)
  }, [p])

  const latestSignedVer = signedVersions.at(-1) ?? 1
  const [selectedArtworkVer, setSelectedArtworkVer] =
    useState<number>(latestSignedVer)

  const sharedBySupplier = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of w?.nextStages || []) {
      const k = key(s.supplier)
      const ver = s.artworkVersion ?? latestSignedVer
      map.set(k, Math.max(map.get(k) || 0, ver))
    }
    return map
  }, [latestSignedVer, w?.nextStages])

  const staleSuppliers = useMemo(
    () =>
      (w?.nextStages || [])
        .map((n) => n.supplier)
        .filter((name, idx, arr) => arr.findIndex((x) => key(x) === key(name)) === idx)
        .filter((name) => (sharedBySupplier.get(key(name)) || 0) < selectedArtworkVer),
    [selectedArtworkVer, sharedBySupplier, w?.nextStages],
  )

  const defaultSupplier = useMemo(() => {
    if (initialSupplier && !isInternalDesignName(initialSupplier)) {
      return initialSupplier
    }
    if (isArtwork) {
      const intended = w?.intendedSupplier?.trim()
      if (
        intended &&
        !isInternalDesignName(intended) &&
        (sharedBySupplier.get(key(intended)) || 0) < latestSignedVer
      ) {
        return intended
      }
      return ''
    }
    return p.supplier
  }, [initialSupplier, isArtwork, latestSignedVer, p.supplier, sharedBySupplier, w?.intendedSupplier])

  const [open, setOpen] = useState(initialOpen)
  const [supplierInput, setSupplierInput] = useState(defaultSupplier)
  const [waiting, setWaiting] = useState(false)
  const [historical, setHistorical] = useState(!!p.workflow?.historical)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!next || !w || (w.workflowType !== 'artwork' && w.nextStages?.length))
    return null

  if (!open)
    return (
      <button type="button" className="primary" onClick={() => setOpen(true)}>
        {buttonLabel ||
          (w.nextStages?.length
            ? 'Add another supplier proof'
            : 'Proceed to ' + next.label + ' →')}
      </button>
    )

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const cleanSup = supplierInput.trim()
      if (!cleanSup) throw Error('Choose a printing supplier.')
      if (isInternalDesignName(cleanSup))
        throw Error('Choose an external printing supplier rather than internal Design.')
      const data = new FormData(e.currentTarget)
      const fields = Object.fromEntries(
        [...data].filter(([, v]) => typeof v === 'string'),
      ) as Record<string, string>
      fields.supplier = cleanSup
      if (isArtwork) {
        fields.artworkVersion = String(selectedArtworkVer)
      }
      const file = data.get('file')
      const proof = file instanceof File && file.size ? file : null
      if (!waiting && !proof && !fields.link?.trim())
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
          subStatus: waiting ? 'awaiting_supplier_upload' : undefined,
          attachmentFileName: proof?.name,
          attachmentLink: fields.link?.trim() || undefined,
          ...(isArtwork
            ? {
                sharedFrom: {
                  artworkId: p.id,
                  artworkVersion: selectedArtworkVer,
                  sharedAt: 0,
                },
              }
            : {}),
        },
      })
      setOpen(false)
      onDone?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start proof.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="handoff" onSubmit={submit}>
      <h3>
        {isArtwork ? `Share with Supplier (${next.label})` : next.label} ·{' '}
        {productLabel(p)}
      </h3>
      <small>
        {p.brand} · {p.title} · Qatar time
      </small>

      {isArtwork && signedVersions.length > 1 && (
        <label>
          Master Artwork version to share
          <select
            name="artworkVersion"
            value={selectedArtworkVer}
            onChange={(e) => setSelectedArtworkVer(Number(e.target.value))}
          >
            {signedVersions
              .slice()
              .reverse()
              .map((v) => (
                <option key={v} value={v}>
                  v.{v}
                  {v === latestSignedVer ? ' (Latest signed)' : ''}
                </option>
              ))}
          </select>
        </label>
      )}

      {isArtwork && w.intendedSupplier && (
        <small className="handoff-hint">
          Intended supplier: {w.intendedSupplier}
        </small>
      )}

      {isArtwork && staleSuppliers.length > 0 && (
        <div className="handoff-quick">
          <small>Share v.{selectedArtworkVer} update with:</small>
          {staleSuppliers.map((name) => (
            <button
              key={name}
              type="button"
              className="pd-dept-pick"
              onClick={() => setSupplierInput(name)}
            >
              {name} (v.{sharedBySupplier.get(key(name)) || 1} → v.
              {selectedArtworkVer})
            </button>
          ))}
        </div>
      )}

      <label>
        Supplier
        <input
          name="supplier"
          list="proof-suppliers"
          required
          maxLength={200}
          readOnly={!isArtwork && !!p.supplier}
          value={supplierInput}
          onChange={(e) => setSupplierInput(e.target.value)}
        />
      </label>
      <datalist id="proof-suppliers">
        {cleanSuppliers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <label>
        <input type="checkbox" checked={waiting} onChange={e=>setWaiting(e.target.checked)}/>
        Await supplier proof · upload later
      </label>
      {!waiting && <><label>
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
      </label></>}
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
      <DateField name="received" label={waiting ? "Proof requested" : "Proof received"} />
      {historical && !waiting && <DateField name="review" label="Review requested" />}
      <DateField name="deadline" label={waiting ? "Supplier deadline" : "Review deadline"} offset={2 * day} />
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
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Saving…' : (waiting ? 'Request ' : 'Start ') + next.label}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setOpen(false)
          onCancel?.()
        }}
      >
        Cancel
      </button>
    </form>
  )
}
