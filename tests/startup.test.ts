import { connectionOptions } from '../server/postgres.ts'
import { rootCertificates } from 'node:tls'
import { Client } from 'pg'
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


test('pg retains the CA and verifies identity even when the pooler URL contains SSL options', () => {
  const uri =
    'postgresql://user:a%40b@aws-0-test.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true'
  const pem = rootCertificates[0].trim()
  for (const input of [
    pem,
    pem.replaceAll('\n', '\\n'),
    pem.replaceAll('\n', '\\r\\n'),
  ]) {
    const config = connectionOptions(uri, input)
    const client = new Client(config)
    assert.equal(config.ssl?.rejectUnauthorized, true)
    assert.equal(config.ssl?.ca.at(-1), pem)
    assert.deepEqual(client.ssl, config.ssl)
    assert.equal(
      new URL(config.connectionString).searchParams.get('pgbouncer'),
      'true',
    )
  }
  assert.throws(() => connectionOptions(uri, 'invalid PEM'), {
    code: 'DB_CA_CONFIG',
  })
  assert.throws(
    () => connectionOptions(uri, pem + '\n-----BEGIN PRIVATE KEY-----'),
    { code: 'DB_CA_CONFIG' },
  )
  assert.equal(
    safeFailure({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }).code,
    'DB_TLS_HOST',
  )
  assert.equal(safeFailure({ code: 'CERT_HAS_EXPIRED' }).code, 'DB_TLS_DATE')
})
