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
