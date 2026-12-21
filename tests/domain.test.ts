import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  actions,
  canDeleteProject,
  day,
  hour,
  stage,
  type Command,
  type Project,
} from '../src/domain.ts'
import {
  dateInput,
  flows,
  portfolio,
  rejections,
  summary,
  periods,
  turnaround,
  ages,
  stats,
} from '../src/metrics.ts'
const now = Date.parse('2026-06-03T12:00Z')
const at = (h: number) => dateInput(now + h * hour)
const create = {
  kind: 'create',
  fields: {
    title: 'Test',
    category: 'Labels',
    received: at(-24),
    deadline: at(48),
    deliverables: 'Sleeve',
  },
} satisfies Command
const upload = {
  kind: 'upload',
  item: 0,
  fields: { proof: 'Digital', artwork: at(0), review: at(1), due: at(6) },
  owners: ['Arabic', 'Quality'],
} satisfies Command
const approve = {
  kind: 'decision',
  item: 0,
  fields: {
    status: 'Approved',
    response: at(2),
    owner: 'Quality',
    reviewer: 'Reviewer',
  },
} satisfies Command
const run = (p: Project, c: Command) =>
  apply(p, { ...c, revision: p.log.length }, 'Operator', now + 4 * hour)
const project = apply(undefined, create, 'Operator', now)
const reviewing = run(project, upload)
test('parallel actions reconcile across links, departments and unique projects', () => {
  const { all, active } = portfolio([reviewing, reviewing], {}, now + 7 * hour)
  assert.equal(active.length, 1)
  assert.equal(summary(all, now + 7 * hour).projects, 1)
  assert.deepEqual(
    flows(all, 'Workload', now).map((l) => [l.target, l.value]),
    [
      ['Arabic', 1],
      ['Quality', 1],
    ],
  )
  assert.equal(
    flows(all, 'Waiting Time', now + 7 * hour).reduce((s, l) => s + l.value, 0),
    12,
  )
  assert.equal(flows(all, 'Overdue', now + 5 * hour).length, 0)
  assert.equal(flows(all, 'Overdue', now + 7 * hour).length, 2)
  assert.equal(
    portfolio([reviewing], { category: 'Branding' }, now).all.length,
    0,
  )
  assert.equal(
    portfolio(
      [reviewing],
      { department: 'Arabic', health: 'Overdue' },
      now + 7 * hour,
    ).board.length,
    1,
  )
})
test('approval reduces workload and preserves operator and actual decision time', () => {
  const p = run(reviewing, approve)
  assert.deepEqual(
    actions(p).map((a) => a.gate.owner),
    ['Arabic'],
  )
  assert.equal(p.log.at(-1)?.at, now + 2 * hour)
  assert.equal(p.log.at(-1)?.recorded, now + 4 * hour)
  assert.match(p.log.at(-1)!.label, /Reviewer/)
  assert.equal(p.log.at(-1)?.operator, 'Operator')
  assert.throws(() => run(p, { kind: 'sign', fields: { signed: at(3) } }))
  assert.throws(() => apply(p, { ...approve, revision: 0 }, 'Operator'))
})
test('supplier correction replaces rejected review, revision has independent gates', () => {
  const p = run(reviewing, {
    ...approve,
    fields: {
      ...approve.fields,
      status: 'Rejected',
      comment: 'Correct the label',
      correction: 'Supplier',
      sent: at(3),
      due: at(12),
    },
  })
  assert.equal(stage(p), 'Rework')
  assert.deepEqual(
    actions(p).map((a) => a.gate.owner),
    ['Supplier'],
  )
  const next = run(p, {
    ...upload,
    fields: { ...upload.fields, artwork: at(4), review: at(4) },
  })
  assert.equal(next.items[0].versions[0].gates[1].status, 'Rejected')
  assert.equal(next.items[0].versions.length, 2)
  assert.equal(actions(next).length, 2)
})
test('elapsed turnaround counts closed umbrella once and excludes incomplete dates', () => {
  const reviewed = run(run(reviewing, approve), {
    ...approve,
    fields: { ...approve.fields, owner: 'Arabic' },
  })
  assert.equal(stage(reviewed), 'Sign-off')
  const signed = run(reviewed, { kind: 'sign', fields: { signed: at(3) } })
  const closed = run(signed, { kind: 'close', fields: { communicated: at(4) } })
  const time = now + day
  assert.equal(turnaround(closed, time), 28 / 24)
  assert.equal(turnaround({ ...closed, received: undefined }, time), undefined)
  assert.equal(turnaround({ ...closed, received: time }, time), undefined)
  const { filtered, active } = portfolio(
    [closed, closed, { ...reviewing, id: 'other' }],
    {},
    time,
  )
  assert.equal(periods(filtered, time, {}).flatMap((b) => b.rows).length, 1)
  assert.equal(ages(active, time).flatMap((b) => b.rows).length, 1)
  assert.equal(stats(active, time, true).avg, 1)
  assert.equal(actions(closed).length, 0)
  assert.equal(
    periods(filtered, time + 7 * day, { period: '7D' }).flatMap(
      (b) => b.previous,
    ).length,
    1,
  )
})
test('multiple deliverables share one stage and inactive parents have no actions', () => {
  const p = run(
    apply(
      undefined,
      {
        ...create,
        fields: { ...create.fields, deliverables: 'Sleeve,Carton' },
      },
      'Operator',
      now,
    ),
    upload,
  )
  assert.equal(stage(p), 'In review')
  assert.equal(actions(p).length, 3)
  for (const state of ['On hold', 'Cancelled'] as const)
    assert.equal(actions({ ...p, state }).length, 0)
})

test('Rework counts every rejected version by reviewer but returns one active card', () => {
  const p = structuredClone(reviewing)
  const version = p.items[0].versions[0]
  version.gates[1].status = 'Rejected'
  p.items[0].versions.push(
    structuredClone(version),
    structuredClone(reviewing.items[0].versions[0]),
  )
  const query = { health: 'Rework', department: 'Quality' }
  const { board, active } = portfolio(
    [p, { ...p, id: 'closed', closed: now }],
    query,
    now,
  )
  assert.deepEqual(board, [p])
  assert.equal(stage(p), 'In review')
  const links = flows(rejections(active), 'Rework', now)
  assert.deepEqual(
    links.map((l) => [l.target, l.value]),
    [['Quality', 2]],
  )
  assert.equal(
    portfolio([p], { ...query, department: 'Supplier' }, now).board.length,
    0,
  )
})
test('the last 24 hours before deadline belong to due soon', () => {
  const count = (health: string, h: number) =>
    portfolio([reviewing], { health }, now + h * hour).matching.length
  assert.equal(count('Within deadline', -19), 2)
  assert.equal(count('Due soon', -18), 2)
  assert.equal(count('Due soon', 6), 2)
  assert.equal(count('Overdue', 7), 2)
})

test('parallel proofs share one generated attachment across deliverables', () => {
  const p = apply(
    undefined,
    {
      ...create,
      fields: { ...create.fields, deliverables: 'Front,Back' },
      meta: {
        workflowType: 'digital_proof',
        selectedReviewDepts: ['Quality', 'Arabic'],
        attachmentId: 'client-value',
      },
      file: 'data:image/png;base64,AA==',
    },
    'Operator',
    now,
  )
  const id = p.workflow?.attachmentId
  assert.ok(id)
  assert.notEqual(id, 'client-value')
  assert.equal(p.items.length, 2)
  for (const item of p.items) assert.equal(item.versions[0].file, id)
  assert.equal(actions(p).length, 4)
})

test('workflow links require HTTPS', () => {
  assert.throws(
    () =>
      apply(
        undefined,
        {
          ...create,
          meta: { workflowType: 'artwork', attachmentLink: 'javascript:void(0)' },
        },
        'Operator',
        now,
      ),
    /HTTPS attachment link/,
  )
})

test('a historical review uses Qatar event times and retains the later registration and audit times', () => {
  const registered = Date.parse('2026-12-24T14:54:00+03:00')
  const recorded = registered + 3 * 60_000
  const p = apply(
    undefined,
    {
      ...create,
      fields: {
        ...create.fields,
        received: '2026-11-24T14:54:00',
        deadline: '2026-12-25T14:54:00',
      },
    },
    'Marketing',
    registered,
  )
  const fields = {
    proof: 'Artwork',
    artwork: '2026-11-25T16:57:13',
    review: '2026-11-27T15:57:13',
    due: '2026-12-26T14:57:13',
  }
  const submit = (overrides: Partial<typeof fields> = {}) =>
    apply(
      p,
      {
        ...upload,
        revision: p.log.length,
        fields: { ...fields, ...overrides },
      },
      'Marketing',
      recorded,
    )
  const result = submit()
  assert.equal(result.registered, registered)
  assert.equal(
    result.items[0].versions[0].at,
    Date.parse('2026-11-25T13:57:13Z'),
  )
  const requested = Date.parse('2026-11-27T12:57:13Z')
  assert.equal(actions(result)[0].gate.start, requested)
  assert.equal(result.log.at(-1)?.at, requested)
  assert.equal(result.log.at(-1)?.recorded, recorded)
  assert.equal(
    actions(submit({ due: '2026-11-28T10:00:00' }))[0].gate.due,
    Date.parse('2026-11-28T07:00:00Z'),
  )
  assert.throws(
    () => submit({ review: '2026-11-25T16:57:12' }),
    /before artwork/i,
  )
  assert.throws(() => submit({ review: '2026-12-25T12:00:00' }), /future/i)
  assert.throws(() => submit({ due: fields.review }), /deadline/i)
  assert.throws(() => submit({ artwork: '2026-11-23T10:00:00' }), /artwork/i)
})

test('cancel closes pending reviews while preserving log and canDeleteProject blocks reviewed/linked workflows', () => {
  const created = apply(undefined, create, 'Marketing', now)
  assert.equal(canDeleteProject(created, [created]).ok, true)

  const uploaded = apply(
    created,
    { ...upload, revision: created.log.length },
    'Marketing',
    now + hour,
  )
  assert.equal(canDeleteProject(uploaded, [uploaded]).ok, true)

  const approved = apply(
    uploaded,
    {
      kind: 'decision',
      revision: uploaded.log.length,
      fields: {
        owner: 'Quality',
        status: 'Approved',
        reviewer: 'Mina',
        response: at(2),
      },
    },
    'Marketing',
    now + 2 * hour,
  )
  assert.equal(canDeleteProject(approved, [approved]).ok, false)

  const cancelled = apply(
    approved,
    {
      kind: 'cancel',
      revision: approved.log.length,
      fields: { reason: 'Campaign postponed' },
    },
    'Marketing',
    now + 3 * hour,
  )
  assert.equal(stage(cancelled), 'Cancelled')
  assert.equal(cancelled.items[0].versions[0].gates[0].status, 'Cancelled')
  assert.match(cancelled.log.at(-1)?.label || '', /Workflow cancelled/)
})

