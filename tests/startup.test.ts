import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseUri, safeFailure, startupError } from '../server/startup.ts'

test('Supabase pooler URL uses verified TLS and retains encoded credentials', () => {
  const uri = new URL(
    databaseUri(
      'postgresql://postgres.ref:a%40b%23c@aws-0-test.pooler.supabase.com:6543/postgres?pgbouncer=true',
    ),
  )
  assert.equal(uri.searchParams.get('sslmode'), 'verify-full')
  assert.equal(uri.searchParams.get('pgbouncer'), 'true')
  assert.equal(uri.password, 'a%40b%23c')
  assert.equal(uri.port, '6543')
  for (const bad of [
    'https://example.supabase.co',
    'postgresql://postgres.ref:[YOUR-PASSWORD]@example.pooler.supabase.com:6543/postgres',
    'bad',
  ]) {
    assert.throws(() => databaseUri(bad), { code: 'DB_URL' })
  }
})
test('startup failures never reflect driver messages or credentials', () => {
  for (const [code, expected] of Object.entries({
    '28P01': 'DB_LOGIN',
    '42501': 'DB_ACCESS',
    '42P01': 'DB_SCHEMA',
    ENOTFOUND: 'DB_NETWORK',
    SELF_SIGNED_CERT_IN_CHAIN: 'DB_TLS',
    '53300': 'DB_BUSY',
    unknown: 'SERVER',
  })) {
    const result = safeFailure({
      code,
      message: 'postgresql://private:secret@host',
    })
    assert.equal(result.code, expected)
    assert.ok(!result.error.includes('private:secret'))
  }
  for (const code of ['AUTH_CONFIG', 'SESSION_CONFIG'] as const)
    assert.equal(safeFailure(startupError(code)).code, code)
})
