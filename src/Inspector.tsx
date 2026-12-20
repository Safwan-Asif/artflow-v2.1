import {AssignCode} from './WorkflowTools'
import {productLabel} from './productMatch'
import { Handoff } from './Handoff'
import './approval.css'
import { useState, useEffect } from 'react'
import {
  Clock3,
  ArrowUpRight,
  FileText,
  CircleCheck,
  CircleDot,
} from 'lucide-react'
import {
  displayVersion,
  actions,
  stage,
  type Project,
  type Owner,
  type User,
  type Proof,
} from './domain'
import { date, duration } from './metrics'
import { Workflow, type Save } from './Forms'
import { Status } from './Board'
import { Artwork } from './ProofViewer'
import { Modal, Badge } from './ui'
function Journey({
  p,
  proof,
  now,
}: {
  p: Project
  proof?: Proof
  now: number
}) {
  const end = p.closed ?? now,
    start = p.received ?? p.registered
  const total = end - start
  const intervals: [string, number, number][] = []
  if (p.received && !p.workflow?.historical)
    intervals.push(['Registration', p.received, p.registered])
  if (proof) {
    if (
      p.items.some((item) => item.versions[0] === proof) &&
      proof.at >= p.registered
    )
      intervals.push(['Initial artwork', p.registered, proof.at])
    if (proof.gates.length)
      intervals.push(['Coordination', proof.at, proof.gates[0].start])
    for (const gate of [...proof.gates, proof.correction])
      if (gate && (gate.end || gate.status === 'Pending'))
        intervals.push([
          gate.owner + (gate === proof.correction ? ' correction' : ''),
          gate.start,
          gate.end ?? end,
        ])
  }
  const decisions = p.items.flatMap((item) => item.versions.at(-1)?.gates ?? [])
  if (
    decisions.length &&
    decisions.every((g) => g.status === 'Approved' && g.end)
  )
    intervals.push([
      'Final sign-off',
      Math.max(...decisions.map((g) => g.end!)),
      p.signed ?? end,
    ])
  if (p.signed)
    intervals.push(['Communication', p.signed, p.communicated ?? end])
  if (p.communicated && p.closed)
    intervals.push(['Closure', p.communicated, p.closed])
  const longest = proof?.gates
    .filter((g) => g.end || g.status === 'Pending')
    .sort((a, b) => (b.end ?? end) - b.start - ((a.end ?? end) - a.start))[0]
  return (
    <section className="journey">
      <h3>Project X-Ray</h3>
      <div className="between row">
        <small>{date(start)}</small>
        <small>{p.closed ? date(end) : 'Now'}</small>
      </div>
      {total > 0 &&
        intervals.map(
          ([label, a, b], i) =>
            a >= start &&
            b >= a &&
            b <= end && (
              <div
                className="interval"
                key={i}
                title={date(a) + ' — ' + date(b)}
              >
                <span>{label}</span>
                <div>
                  <i
                    style={{
                      left: (100 * (a - start)) / total + '%',
                      width: (100 * (b - a)) / total + '%',
                    }}
                  />
                </div>
                <b>{duration(b - a)}</b>
              </div>
            ),
        )}
      <small>
        {longest
          ? 'Longest review · ' +
            longest.owner +
            ' · ' +
            duration((longest.end ?? end) - longest.start)
          : 'No measured review intervals'}
      </small>
      <small>
        Only measured intervals are shown. Gaps have no assigned duration.
      </small>
    </section>
  )
}
export function Inspector({
  initialProof,
  visit,
  suppliers,
  p,
  now,
  user,
  full,
  expand,
  close,
  save,
}: {
  p: Project
  now: number
  user: User
  full: boolean
  expand: () => void
  close: () => void
  initialProof?: { item?: number; version?: number }
  visit: (id: string) => void
  suppliers: string[]
  save: Save
}) {
  const pending = actions(p)
  const [idx, set] = useState(
    initialProof?.item ??
      Math.max(
        0,
        p.items.findIndex((i) => i === pending[0]?.item),
      ),
  )
  const [notice, notify] = useState('')
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => notify(''), 2600)
    return () => clearTimeout(id)
  }, [notice])
  const [version, choose] = useState((initialProof?.version ?? 0) - 1)
  const item = p.items[idx],
    number = version < 0 ? item.versions.length : version + 1
  const proof = item.versions[number - 1]
  const blocker = pending.find((a) => a.item === item) ?? pending[0]
  const gates = proof?.gates ?? []
  const [choice, pick] = useState<{
    owner: Owner
    declined: boolean
    idx: number
    revision: number
  } | null>(null)
  const canEdit =
    user.role === 'Marketing' &&
    !p.closed &&
    !p.state &&
    number === item.versions.length
  const w = p.workflow
  return (
    <Modal
      title={full ? 'Project details' : 'Project inspector'}
      variant={full ? 'full' : 'drawer'}
      expand={full ? undefined : expand}
      close={close}
    >
      <div className="detail">
        <div>
          <Artwork project={p} proof={proof} hero />
          <h2>{p.title}</h2>
          {p.productId&&!p.sku?(user.role==='Marketing'?<AssignCode id={p.productId}/>:<small className="wf-pending">{productLabel(p)}</small>):!full&&p.sku&&<small>{p.sku}</small>}
          {w?.historical && <small>Historical workflow</small>}
          {w?.previousId && (
            <button className="stage-link" onClick={() => visit(w.previousId!)}>
              ← View previous approval
            </button>
          )}
          {w?.nextStages?.map((link) => (
            <button
              className="stage-link"
              key={link.id}
              onClick={() => visit(link.id)}
            >
              {link.supplier} · {link.type.replaceAll('_', ' ')} →
            </button>
          ))}
          <small className="proof-caption">
            {item.name}
            {proof && ' · ' + proof.type + ' v' + displayVersion(p, number)}
          </small>
          {full && (
            <>
              <small>
                {[
                  p.workflow?.referenceCode,
                  p.workflow?.batchId,
                  p.company,
                  p.brand,
                  p.category,
                  p.workflow?.productCategory,
                  p.workflow?.packSize,
                  p.sku,
                  p.supplier,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {p.workflow?.remarks && (
                <small className="remarks">{p.workflow.remarks}</small>
              )}
              <small>{p.id}</small>
            </>
          )}
          {(full || p.items.length > 1 || item.versions.length > 1) && (
            <div className="row wrap">
              <select
                aria-label="Deliverable"
                value={idx}
                onChange={(e) => {
                  set(+e.target.value)
                  choose(-1)
                }}
              >
                {p.items.map((i, n) => (
                  <option value={n} key={n}>
                    {i.name}
                  </option>
                ))}
              </select>
              {proof && (
                <select
                  aria-label="Proof version"
                  value={number - 1}
                  onChange={(e) => choose(+e.target.value)}
                >
                  {item.versions.map((v, j) => (
                    <option key={j} value={j}>
                      {v.type} v{displayVersion(p, j + 1)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {proof?.file ? (
            <a
              href={'/api/files/' + proof.file}
              target="_blank"
              rel="noreferrer"
            >
              <FileText size={16} />
              Open original
            </a>
          ) : null}
          {proof?.file && (
            <a
              href={'/api/files/' + proof.file}
              download={
                proof.file === w?.attachmentId
                  ? w?.attachmentFileName || true
                  : true
              }
            >
              Download proof
            </a>
          )}
          {p.workflow?.attachmentId &&
            p.workflow.attachmentId !== proof?.file && (
              <a
                href={'/api/files/' + p.workflow.attachmentId}
                target="_blank"
                rel="noreferrer"
              >
                <FileText size={16} />
                {p.workflow.attachmentFileName || 'Open workflow attachment'}
              </a>
            )}
          {p.workflow?.additionalAttachments?.map(({ id, name }) => (
            <a
              key={id}
              href={'/api/files/' + id}
              target="_blank"
              rel="noreferrer"
            >
              <FileText size={16} />
              {name}
            </a>
          ))}
          {p.workflow?.attachmentLink?.startsWith('https://') ? (
            <a
              href={p.workflow.attachmentLink}
              target="_blank"
              rel="noreferrer"
            >
              <FileText size={16} />
              Open linked attachment
            </a>
          ) : (
            full &&
            !proof?.file &&
            !p.workflow?.attachmentId && <small>No attachment available</small>
          )}
          {!full && blocker ? (
            <div
              className="status-pill"
              title={'Due ' + date(blocker.gate.due)}
            >
              <Clock3 />
              Awaiting {blocker.gate.owner} ·{' '}
              {duration(now - blocker.gate.start)}
            </div>
          ) : (
            <div className="callout">
              {p.signed && !p.closed ? 'Ready to communicate' : stage(p)}
              {blocker && ' · Awaiting ' + blocker.gate.owner}
              {blocker && (
                <small>
                  Waiting {duration(now - blocker.gate.start)} · Due{' '}
                  {date(blocker.gate.due)}
                </small>
              )}
            </div>
          )}
          <h3>{full ? 'Approval matrix' : 'Approvals'}</h3>
          {!proof && <small>No reviews requested</small>}
          {gates.map((g) => (
            <div className="decision-row" key={g.owner}>
              <div className="matrix">
                <Badge name={g.owner} />
                {g.owner}
                <Status gate={g} />
                <div
                  className={g.status}
                  title={[
                    g.reviewer ||
                      p.workflow?.assignedApprovers?.[g.owner]?.userName,
                    g.end ? date(g.end) : 'Due ' + date(g.due),
                    g.operator,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {g.status}
                  <small>{g.end ? date(g.end) : 'Due ' + date(g.due)}</small>
                  {(g.reviewer ||
                    p.workflow?.assignedApprovers?.[g.owner]?.userName) && (
                    <small>
                      {g.operator && g.reviewer
                        ? `${g.reviewer} · recorded by ${g.operator}`
                        : `Assigned · ${g.reviewer || p.workflow?.assignedApprovers?.[g.owner]?.userName}`}
                    </small>
                  )}
                </div>
              </div>
              {g.comment && <small>{g.comment}</small>}
              {g.evidence && (
                <a
                  href={'/api/files/' + g.evidence.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  {g.evidence.name}
                </a>
              )}
              {canEdit &&
                g.status === 'Pending' &&
                (choice?.owner === g.owner &&
                choice.idx === idx &&
                choice.revision === p.log.length ? (
                  <Workflow
                    key={idx + g.owner + p.log.length}
                    p={p}
                    item={idx}
                    decision={{ ...choice, cancel: () => pick(null) }}
                    save={async (c) => {
                      await save(c)
                      pick(null)
                      notify(g.owner + ' · ' + c.fields.status)
                    }}
                  />
                ) : (
                  <div className="decision-actions">
                    {[false, true].map((declined) => (
                      <button
                        key={String(declined)}
                        type="button"
                        aria-label={
                          (declined ? 'Decline ' : 'Approve ') + g.owner
                        }
                        disabled={
                          !!choice &&
                          choice.idx === idx &&
                          choice.revision === p.log.length
                        }
                        onClick={() =>
                          pick({
                            owner: g.owner,
                            declined,
                            idx,
                            revision: p.log.length,
                          })
                        }
                      >
                        {declined ? 'Decline' : 'Approve'}
                      </button>
                    ))}
                  </div>
                ))}
            </div>
          ))}
          {full && (
            <div className="stats">
              <div>
                {duration((p.closed ?? now) - (p.received ?? p.registered))}
                <small>
                  {p.received
                    ? p.closed
                      ? 'Turnaround'
                      : 'Request age'
                    : 'Since registration'}
                </small>
              </div>
              <div>
                {Math.max(0, item.versions.length - 1)}
                <small>Revisions</small>
              </div>
              <div>
                {gates.filter((g) => g.status === 'Approved').length}/
                {gates.length}
                <small>Approvals</small>
              </div>
            </div>
          )}
        </div>
        <div>
          {user.role === 'Marketing' &&
            number === item.versions.length &&
            p.signed && (
              <Handoff
                key={p.id + p.log.length}
                p={p}
                save={save}
                suppliers={suppliers}
              />
            )}
          {full && <Journey p={p} proof={proof} now={now} />}
          {user.role === 'Marketing' && number === item.versions.length && (
            <Workflow
              key={idx + '-' + p.log.length}
              p={p}
              item={idx}
              save={async (command) => {
                const saved = await save(command)
                if (command.kind === 'upload') choose(-1)
                notify(
                  command.kind === 'close'
                    ? 'Project closed'
                    : command.kind === 'decision'
                      ? command.fields.status + ' · ' + command.fields.owner
                      : 'Project updated',
                )
                return saved
              }}
            />
          )}
          {notice && (
            <div className="notice" role="status">
              <CircleCheck size={18} />
              {notice}
            </div>
          )}
          <h3>Activity log</h3>
          {[...p.log]
            .sort((a, b) => b.at - a.at)
            .map((l, i) => (
              <div className="event" key={i}>
                {/approved|closed|sign-off/i.test(l.label) ? (
                  <CircleCheck className="Approved" />
                ) : /requested/i.test(l.label) ? (
                  <Clock3 className="Pending" />
                ) : (
                  <CircleDot />
                )}
                {l.label}
                {l.item !== undefined &&
                  ' · ' + p.items[l.item].name + ' v' + l.version}
                <small>
                  {date(l.at)} · {l.operator}
                </small>
                {l.at !== l.recorded && (
                  <small>Entered {date(l.recorded)}</small>
                )}
              </div>
            ))}
          {!full && (
            <button className="primary stickyOpen" onClick={expand}>
              Open full project <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
