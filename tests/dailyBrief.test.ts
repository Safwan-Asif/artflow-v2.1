import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.ts'
import { examples } from '../server/examples.ts'
import { createDailyBrief } from '../server/dailyBrief.ts'
import { briefFacts } from '../src/briefData.ts'
import { actions, day } from '../src/domain.ts'

const now = Date.now()
const projects = examples(now)
test('score uses outstanding deadlines, ignoring duplicate projects and closed work', () => {
  const tasks = projects.flatMap(actions)
  const late = tasks.filter((t) => t.gate.due < now)
  const facts = briefFacts([...projects, ...projects], now)
  assert.equal(facts.pending, tasks.length)
  assert.equal(facts.overdue, late.length)
  assert.equal(
    facts.health,
    Math.floor((100 * (tasks.length - late.length)) / tasks.length),
  )
  assert.equal(briefFacts([], now).health, null)
  assert.equal(
    briefFacts(
      projects.map((p) => ({ ...p, closed: now })),
      now,
    ).health,
    null,
  )
})
test('brief sends aggregates only, shares requests and rejects invalid suggestions', async () => {
  const old = process.env.DEEPSEEK_API_KEY
  try {
    let calls = 0,
      body = ''
    const advice = { focus: 0, question: 'When can we expect a decision?' }
    const brief = createDailyBrief(async (_, init) => {
      calls++
      body = String(init?.body)
      return Response.json({
        choices: [{ message: { content: JSON.stringify(advice) } }],
      })
    })
    delete process.env.DEEPSEEK_API_KEY
    assert.equal((await brief(projects, now)).advice, null)
    process.env.DEEPSEEK_API_KEY = 'test-only'
    assert.equal((await brief([], now)).advice, null)
    assert.equal(calls, 0)
    const [result] = await Promise.all([
      brief(projects, now),
      brief(projects, now),
    ])
    assert.deepEqual(result.advice, advice)
    assert.equal(calls, 1)
    assert.equal(body.includes(projects[0].title), false)
    assert.deepEqual(
      JSON.parse(JSON.parse(body).messages[1].content).facts,
      result.facts,
    )
    advice.question = 'Can we skip 67 tasks?'
    assert.equal((await brief(projects, now + day)).advice, null)
    assert.equal(calls, 2)
    const failed = createDailyBrief(async () => {
      throw Error('unavailable')
    })
    assert.deepEqual(await failed(projects, now), {
      facts: result.facts,
      advice: null,
    })
  } finally {
    if (old === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = old
  }
})
test('only authenticated Admin can request the brief', async () => {
  Object.assign(process.env, {
    MARKETING_PASSWORD: 'test',
    ADMIN_PASSWORD: 'test',
    MARKETING_PIN: '',
    ADMIN_PIN: '',
  })
  const { app } = await createApp({ demo: false, dbPath: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise((resolve) => server.once('listening', resolve))
    const addr = server.address()
    assert.ok(addr && typeof addr === 'object')
    const request = (role: string) =>
      fetch('http://127.0.0.1:' + addr.port + '/api/daily-brief', {
        headers: {
          'X-Artflow': '1',
          authorization:
            'Basic ' + Buffer.from(role + ':test').toString('base64'),
        },
      })
    assert.equal((await request('marketing')).status, 403)
    assert.equal((await request('unknown')).status, 401)
    const res = await request('admin')
    assert.equal(res.status, 200)
    assert.equal((await res.json()).facts.health, null)
  } finally {
    server.close()
  }
})
