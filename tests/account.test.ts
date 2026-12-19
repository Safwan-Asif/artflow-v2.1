import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { createApp } from '../server/app.ts'
import {
  describeSync,
  isValidAvatarDataUrl,
  hasPrivilegedKey,
  validateAndMergePreferences,
  defaultPreferencesFor,
  initialsFor,
} from '../src/account.ts'
import { date, setDateFormat } from '../src/metrics.ts'

async function startTestServer() {
  const { app } = await createApp({ demo: true, dbPath: ':memory:' })
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  const port = (server.address() as AddressInfo).port
  const base = `http://127.0.0.1:${port}`
  const close = () => new Promise<void>((resolve) => server.close(() => resolve()))
  return { base, close }
}

const headersFor = (role: 'Admin' | 'Marketing', withCsrf = true) => ({
  'X-Demo-Role': role,
  ...(withCsrf ? { 'X-Artflow': '1' } : {}),
  'Content-Type': 'application/json',
})

describe('account utilities', () => {
  it('distinguishes unknown, syncing, synced, and error sync states', () => {
    const unknown = describeSync({ state: 'unknown' })
    assert.equal(unknown.tone, 'unknown')
    assert.match(unknown.label, /unknown/i)

    const syncing = describeSync({ state: 'syncing' })
    assert.equal(syncing.tone, 'busy')

    const ts = Date.UTC(2026, 11, 18, 12, 30)
    const synced = describeSync({ state: 'synced', lastSuccessAt: ts })
    assert.equal(synced.tone, 'ok')
    assert.match(synced.detail, /AST/)

    const errNoPrior = describeSync({ state: 'error', error: 'Network down' })
    assert.equal(errNoPrior.tone, 'error')
    assert.match(errNoPrior.detail, /Network down/)

    const errWithPrior = describeSync({
      state: 'error',
      lastSuccessAt: ts,
      error: 'Timeout',
    })
    assert.equal(errWithPrior.tone, 'error')
    assert.match(errWithPrior.detail, /Timeout/)
    assert.match(errWithPrior.detail, /Last ok/)
  })

  it('formats dates consistently across supported workspace formats', () => {
    const sample = Date.UTC(2026, 3, 5, 10, 0) // 5 Apr 2026 13:00 AST
    try {
      setDateFormat('DD MMM YYYY')
      assert.equal(date(sample), '5 Apr 2026, 13:00')
      setDateFormat('MM/DD/YYYY')
      assert.equal(date(sample), '04/05/2026, 13:00')
      setDateFormat('YYYY-MM-DD')
      assert.equal(date(sample), '2026-04-05 13:00')
    } finally {
      setDateFormat('DD MMM YYYY')
    }
  })

  it('validates avatar MIME types and sizes', () => {
    assert.equal(isValidAvatarDataUrl(null), false)
    assert.equal(
      isValidAvatarDataUrl('data:image/png;base64,iVBORw0KGgo='),
      true,
    )
    assert.equal(
      isValidAvatarDataUrl('data:image/jpeg;base64,/9j/4AAQ='),
      true,
    )
    assert.equal(
      isValidAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4='),
      false,
    )
    assert.equal(isValidAvatarDataUrl('https://evil.example/a.png'), false)
    assert.equal(
      isValidAvatarDataUrl('data:image/png;base64,' + 'A'.repeat(400_000)),
      false,
    )
  })

  it('detects privileged keys and computes initials', () => {
    assert.equal(hasPrivilegedKey({ role: 'Marketing' }), 'role')
    assert.equal(hasPrivilegedKey({ permissions: ['write'] }), 'permissions')
    assert.equal(hasPrivilegedKey({ email: 'x@y.com' }), 'email')
    assert.equal(hasPrivilegedKey({ displayName: 'Sara' }), null)
    assert.equal(initialsFor('Demo Admin'), 'DA')
    assert.equal(initialsFor('Nadia'), 'NA')
  })

  it('merges valid preferences and rejects invalid values', () => {
    const base = defaultPreferencesFor({ name: 'Demo Admin', role: 'Admin' })
    const ok = validateAndMergePreferences(
      {
        displayName: '  Layla  Hassan ',
        theme: 'Light',
        reducedMotion: true,
        workspace: { density: 'compact', dateFormat: 'YYYY-MM-DD' },
        notifications: { emailAlerts: true },
      },
      base,
    )
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.equal(ok.value.displayName, 'Layla Hassan')
      assert.equal(ok.value.theme, 'Light')
      assert.equal(ok.value.reducedMotion, true)
      assert.equal(ok.value.workspace.density, 'compact')
      assert.equal(ok.value.workspace.dateFormat, 'YYYY-MM-DD')
      assert.equal(ok.value.notifications.emailAlerts, true)
      assert.equal(ok.value.notifications.approvals, true)
    }

    const badTheme = validateAndMergePreferences({ theme: 'Neon' }, base)
    assert.equal(badTheme.ok, false)

    const badName = validateAndMergePreferences({ displayName: '   ' }, base)
    assert.equal(badName.ok, false)
  })
})

describe('account API permissions, isolation, and validation', () => {
  it('allows Admin to save own preferences while keeping business data read-only', async () => {
    const { base, close } = await startTestServer()
    try {
      const getRes = await fetch(`${base}/api/account/preferences`, {
        headers: headersFor('Admin'),
      })
      assert.equal(getRes.status, 200)
      const initial = await getRes.json()
      assert.equal(initial.identity.role, 'Admin')
      assert.equal(initial.integrations.length, 3)

      const putRes = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Admin'),
        body: JSON.stringify({
          displayName: 'Tariq Admin',
          theme: 'Light',
          workspace: { density: 'compact', landingPage: '/analytics' },
        }),
      })
      assert.equal(putRes.status, 200)
      const updated = await putRes.json()
      assert.equal(updated.preferences.displayName, 'Tariq Admin')
      assert.equal(updated.preferences.theme, 'Light')
      assert.equal(updated.preferences.workspace.density, 'compact')

      // Persists on subsequent GET
      const reread = await fetch(`${base}/api/account/preferences`, {
        headers: headersFor('Admin'),
      })
      const rereadJson = await reread.json()
      assert.equal(rereadJson.preferences.displayName, 'Tariq Admin')
      assert.equal(rereadJson.preferences.theme, 'Light')

      // Business mutations remain blocked for Admin
      const writeRes = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: headersFor('Admin'),
        body: JSON.stringify({
          kind: 'create',
          title: 'Unauthorized Project',
          brand: 'QFI',
          category: 'Labels',
          type: 'New',
        }),
      })
      assert.equal(writeRes.status, 403)
    } finally {
      await close()
    }
  })

  it('isolates preferences strictly between Admin and Marketing accounts', async () => {
    const { base, close } = await startTestServer()
    try {
      await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Admin'),
        body: JSON.stringify({
          displayName: 'Admin One',
          theme: 'Light',
          notifications: { emailAlerts: true },
        }),
      })

      await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Marketing'),
        body: JSON.stringify({
          displayName: 'Marketing Lead',
          theme: 'Dark',
          notifications: { emailAlerts: false, overdueTasks: false },
        }),
      })

      const adminAfter = await (
        await fetch(`${base}/api/account/preferences`, {
          headers: headersFor('Admin'),
        })
      ).json()
      const mktAfter = await (
        await fetch(`${base}/api/account/preferences`, {
          headers: headersFor('Marketing'),
        })
      ).json()

      assert.equal(adminAfter.preferences.displayName, 'Admin One')
      assert.equal(adminAfter.preferences.theme, 'Light')
      assert.equal(adminAfter.preferences.notifications.emailAlerts, true)
      assert.equal(adminAfter.preferences.notifications.overdueTasks, true)

      assert.equal(mktAfter.preferences.displayName, 'Marketing Lead')
      assert.equal(mktAfter.preferences.theme, 'Dark')
      assert.equal(mktAfter.preferences.notifications.emailAlerts, false)
      assert.equal(mktAfter.preferences.notifications.overdueTasks, false)
    } finally {
      await close()
    }
  })

  it('rejects privileged field edits, missing CSRF header, and invalid avatars', async () => {
    const { base, close } = await startTestServer()
    try {
      const priv = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Admin'),
        body: JSON.stringify({ role: 'Marketing', displayName: 'Escalated' }),
      })
      assert.equal(priv.status, 403)

      const emailRes = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Marketing'),
        body: JSON.stringify({ email: 'spoof@example.com' }),
      })
      assert.equal(emailRes.status, 403)

      const noCsrf = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Admin', false),
        body: JSON.stringify({ theme: 'Light' }),
      })
      assert.equal(noCsrf.status, 403)

      const badAvatar = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Marketing'),
        body: JSON.stringify({
          avatar: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=',
        }),
      })
      assert.equal(badAvatar.status, 400)

      const bigAvatar = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: headersFor('Marketing'),
        body: JSON.stringify({
          avatar: 'data:image/png;base64,' + 'A'.repeat(400_000),
        }),
      })
      assert.equal(bigAvatar.status, 400)
    } finally {
      await close()
    }
  })

  it('allows Marketing to keep operational control and supports clean sign-out', async () => {
    const { base, close } = await startTestServer()
    try {
      const createRes = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: headersFor('Marketing'),
        body: JSON.stringify({
          kind: 'create',
          title: 'Account Test Carton',
          brand: 'QFI',
          category: 'Carton',
          type: 'New',
          department: 'Production',
          brief: 'Test brief',
        }),
      })
      // Either created (200) or domain-validated (400), never 403 for Marketing
      assert.notEqual(createRes.status, 403)

      const signOutRes = await fetch(`${base}/api/auth/signout`, {
        method: 'POST',
        headers: headersFor('Admin'),
      })
      assert.equal(signOutRes.status, 200)
      const signOutBody = await signOutRes.json()
      assert.deepEqual(signOutBody, { ok: true, authProvider: 'demo' })

      // Integrations response never contains credential keys
      const acctRes = await fetch(`${base}/api/account/preferences`, {
        headers: headersFor('Admin'),
      })
      const raw = await acctRes.text()
      assert.equal(/password|secret|token|apiKey/i.test(raw), false)
    } finally {
      await close()
    }
  })
})

describe('department PIN authentication, Guest role isolation, and session tokens', () => {
  it('exposes public auth mode and issues signed Bearer tokens for valid Admin, Marketing, and Guest PINs', async () => {
    const { base, close } = await startTestServer()
    try {
      const modeRes = await fetch(`${base}/api/auth/mode`)
      assert.equal(modeRes.status, 200)
      const mode = await modeRes.json()
      assert.deepEqual(mode, {
        demo: true,
        pinEnabled: true,
        roles: ['Admin', 'Marketing', 'Guest'],
        authenticated: false,
        role: null,
      })

      const cases: Array<{ role: 'Admin' | 'Marketing' | 'Guest'; pin: string }> = [
        { role: 'Admin', pin: '1234' },
        { role: 'Marketing', pin: '1912' },
        { role: 'Guest', pin: '1111' },
      ]

      for (const { role, pin } of cases) {
        const loginRes = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, pin }),
        })
        assert.equal(loginRes.status, 200)
        const loginBody = await loginRes.json()
        assert.equal(loginBody.ok, true)
        assert.equal(typeof loginBody.token, 'string')
        assert.ok(loginBody.token.includes('.'))
        assert.equal(loginBody.role, role)

        const prefsRes = await fetch(`${base}/api/account/preferences`, {
          headers: { Authorization: `Bearer ${loginBody.token}` },
        })
        assert.equal(prefsRes.status, 200)
        const prefsBody = await prefsRes.json()
        assert.equal(prefsBody.identity.role, role)
        assert.equal(prefsBody.identity.authProvider, 'pin')
      }
    } finally {
      await close()
    }
  })

  it('keeps Guest strictly read-only on business mutations while allowing personal preferences', async () => {
    const { base, close } = await startTestServer()
    try {
      const loginRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Guest', pin: '1111' }),
      })
      assert.equal(loginRes.status, 200)
      const { token } = await loginRes.json()

      // Guest can toggle their own theme preference
      const prefPut = await fetch(`${base}/api/account/preferences`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Artflow': '1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ theme: 'Light' }),
      })
      assert.equal(prefPut.status, 200)
      const prefData = await prefPut.json()
      assert.equal(prefData.preferences.theme, 'Light')

      // Guest cannot create workflows or call extraction
      const createRes = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Artflow': '1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'create',
          title: 'Guest Unauthorized Project',
          brand: 'QFI',
          category: 'Labels',
          type: 'New',
        }),
      })
      assert.equal(createRes.status, 403)

      const extractRes = await fetch(`${base}/api/workflow/extract`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Artflow': '1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ request: 'Need label artwork' }),
      })
      assert.equal(extractRes.status, 403)
    } finally {
      await close()
    }
  })

  it('rejects bad/wrong PINs, rate-limits brute force, rejects tampered tokens, and revokes tokens on sign-out', async () => {
    const { base, close } = await startTestServer()
    try {
      // Missing CSRF header rejected
      const noCsrf = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Marketing', pin: '1912' }),
      })
      assert.equal(noCsrf.status, 403)

      // Malformed PIN rejected
      const badFormat = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Marketing', pin: '12' }),
      })
      assert.equal(badFormat.status, 400)

      // Valid login + tamper check + revocation check
      const okLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Marketing', pin: '1912' }),
      })
      assert.equal(okLogin.status, 200)
      const { token } = await okLogin.json()

      const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a')
      const tamperedRes = await fetch(`${base}/api/projects`, {
        headers: { Authorization: `Bearer ${tampered}` },
      })
      assert.equal(tamperedRes.status, 401)

      const signOutRes = await fetch(`${base}/api/auth/signout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'X-Artflow': '1' },
      })
      assert.equal(signOutRes.status, 200)
      assert.deepEqual(await signOutRes.json(), { ok: true, authProvider: 'pin' })

      const reusedRes = await fetch(`${base}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(reusedRes.status, 401)

      // Rate limit kicks in after 5 failed attempts on Admin
      for (let i = 0; i < 5; i++) {
        const failRes = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'Admin', pin: '9999' }),
        })
        assert.equal(failRes.status, 401)
      }
      const lockedRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Admin', pin: '1234' }),
      })
      assert.equal(lockedRes.status, 429)
    } finally {
      await close()
    }
  })

  it('strips accidental quotes/whitespace from Vercel env PINs and falls back cleanly from read-only ARTFLOW_DB paths', async () => {
    const prevEnv = {
      VERCEL: process.env.VERCEL,
      ARTFLOW_DB: process.env.ARTFLOW_DB,
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
      ADMIN_PIN: process.env.ADMIN_PIN,
      MARKETING_PIN: process.env.MARKETING_PIN,
      SESSION_SECRET: process.env.SESSION_SECRET,
    }
    process.env.VERCEL = '1'
    process.env.ARTFLOW_DB = 'data/artflow.sqlite'
    process.env.ADMIN_PASSWORD = 'op-secret-password'
    process.env.ADMIN_PIN = ' "4321" '
    process.env.MARKETING_PIN = " '9988' "
    process.env.SESSION_SECRET = ' "vercel-test-secret" '

    let server: ReturnType<Awaited<ReturnType<typeof createApp>>['app']['listen']> | undefined
    try {
      const { app } = await createApp({ dev: false, demo: false })
      const boundServer = await new Promise<
        ReturnType<Awaited<ReturnType<typeof createApp>>['app']['listen']>
      >((resolve) => {
        const s = app.listen(0, () => resolve(s))
      })
      server = boundServer
      const port = (boundServer.address() as AddressInfo).port
      const base = `http://127.0.0.1:${port}`

      const modeRes = await fetch(`${base}/api/auth/mode`)
      assert.equal(modeRes.status, 200)
      assert.deepEqual(await modeRes.json(), {
        demo: false,
        pinEnabled: true,
        roles: ['Admin', 'Marketing', 'Guest'],
        authenticated: false,
        role: null,
      })

      const loginRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Marketing', pin: '9988' }),
      })
      assert.equal(loginRes.status, 200)
      const setCookie = loginRes.headers.get('set-cookie') || ''
      assert.match(setCookie, /artflow_session=/)
      assert.match(setCookie, /HttpOnly/i)
      const cookiePair = setCookie.split(';')[0]
      const { token } = await loginRes.json()
      assert.ok(token)

      const projRes = await fetch(`${base}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(projRes.status, 200)

      // Simulates full page reload using only HttpOnly cookie
      const reloadModeRes = await fetch(`${base}/api/auth/mode`, {
        headers: { Cookie: cookiePair },
      })
      assert.equal(reloadModeRes.status, 200)
      assert.equal((await reloadModeRes.json()).authenticated, true)

      const reloadProjRes = await fetch(`${base}/api/projects`, {
        headers: { Cookie: cookiePair },
      })
      assert.equal(reloadProjRes.status, 200)
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()))
      }
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  it('keeps sessions valid across Vercel cold starts and multi-instance scaling even without SESSION_SECRET', async () => {
    const prevEnv = {
      VERCEL: process.env.VERCEL,
      ADMIN_PIN: process.env.ADMIN_PIN,
      SESSION_SECRET: process.env.SESSION_SECRET,
    }
    process.env.VERCEL = '1'
    process.env.ADMIN_PIN = '1234'
    delete process.env.SESSION_SECRET

    let s1: ReturnType<Awaited<ReturnType<typeof createApp>>['app']['listen']> | undefined
    let s2: ReturnType<Awaited<ReturnType<typeof createApp>>['app']['listen']> | undefined
    try {
      const app1 = (await createApp({ dev: false, demo: true, dbPath: ':memory:' })).app
      const app2 = (await createApp({ dev: false, demo: true, dbPath: ':memory:' })).app
      s1 = await new Promise((resolve) => {
        const srv = app1.listen(0, () => resolve(srv))
      })
      s2 = await new Promise((resolve) => {
        const srv = app2.listen(0, () => resolve(srv))
      })
      const base1 = `http://127.0.0.1:${(s1!.address() as AddressInfo).port}`
      const base2 = `http://127.0.0.1:${(s2!.address() as AddressInfo).port}`

      const loginRes = await fetch(`${base1}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Artflow': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Admin', pin: '1234' }),
      })
      assert.equal(loginRes.status, 200)
      const { token } = await loginRes.json()
      const cookiePair = (loginRes.headers.get('set-cookie') || '').split(';')[0]

      // Second independent serverless instance must accept both cookie & Bearer
      const check2 = await fetch(`${base2}/api/auth/mode`, {
        headers: { Cookie: cookiePair },
      })
      assert.equal((await check2.json()).authenticated, true)

      const proj2 = await fetch(`${base2}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(proj2.status, 200)
    } finally {
      if (s1) await new Promise<void>((resolve) => s1!.close(() => resolve()))
      if (s2) await new Promise<void>((resolve) => s2!.close(() => resolve()))
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })
})


