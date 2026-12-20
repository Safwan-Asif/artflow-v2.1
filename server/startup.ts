// Only these fixed messages may leave the server. Driver errors can contain credentials.
const messages = {
  AUTH_CONFIG:
    'Set a private four-digit MARKETING_PIN in Vercel Production and redeploy.',
  SESSION_CONFIG:
    'Set SESSION_SECRET to at least 32 random characters in Vercel Production and redeploy.',
  DB_URL:
    'Check ARTFLOW_DATABASE_URL. Use the full PostgreSQL pooler URI with a URL-encoded password.',
  DB_LOGIN:
    'Database login failed. Check the pooler username and encoded database password.',
  DB_NETWORK:
    'Cannot reach PostgreSQL. Check the Supabase pooler host, port and project status.',
  DB_TLS:
    'Database certificate verification failed. Check the pooler host and ARTFLOW_DATABASE_CA.',
  DB_CA_CONFIG:
    'Set ARTFLOW_DATABASE_CA to the complete public Supabase CA certificate in PEM format.',
  DB_TLS_HOST:
    'The certificate does not match the database hostname. Copy the exact hostname from Supabase Connect.',
  DB_TLS_DATE:
    'The database certificate is expired or not yet valid. Check the current certificate in Supabase.',
  DB_PHASE1: 'Run the Phase 1 product ID migration in Supabase before using this release.',
  DB_SCHEMA:
    'The ARTFLOW schema was not found. Check that the URI points to the imported project.',
  DB_ACCESS: 'The database role needs access to the ARTFLOW schema and tables.',
  DB_BUSY:
    'Database connection limit reached. Check pooler capacity and retry.',
  SERVER: 'Server unavailable. Check the Vercel function logs.',
}
export function startupError(code: keyof typeof messages) {
  return Object.assign(new Error(messages[code]), { code })
}
export function safeFailure(err: unknown) {
  const value = err as { code?: unknown; message?: unknown }
  const code = String(value?.code ?? '')
  const message = String(value?.message ?? '')
  function classify(): keyof typeof messages {
    if (Object.hasOwn(messages, code)) return code as keyof typeof messages
    if (
      ['28P01', '28000'].includes(code) ||
      /tenant or user not found|password authentication failed/i.test(message)
    )
      return 'DB_LOGIN'
    if (['3F000', '42P01', '3D000'].includes(code)) return 'DB_SCHEMA'
    if (code === '42501') return 'DB_ACCESS'
    if (code === '53300' || /max clients reached/i.test(message))
      return 'DB_BUSY'
    if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return 'DB_TLS_HOST'
    if (['CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID'].includes(code))
      return 'DB_TLS_DATE'
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/.test(code))
      return 'DB_TLS'
    if (
      [
        'ENOTFOUND',
        'EAI_AGAIN',
        'ENETUNREACH',
        'EHOSTUNREACH',
        'ECONNREFUSED',
        'ECONNRESET',
        'ETIMEDOUT',
      ].includes(code) ||
      /connection timeout|timeout expired|connection terminated/i.test(message)
    )
      return 'DB_NETWORK'
    return 'SERVER'
  }
  const reason = classify()
  return { code: reason, error: '[' + reason + '] ' + messages[reason] }
}

export function databaseUri(input: string) {
  try {
    const url = new URL(input)
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.hash
    )
      throw startupError('DB_URL')
    if (
      url.hostname.endsWith('.supabase.com') ||
      url.hostname.endsWith('.supabase.co')
    ) {
      if (
        !url.username ||
        !url.password ||
        /^\[?(?:YOUR[-_ ]?PASSWORD|PASSWORD)\]?$/i.test(
          decodeURIComponent(url.password),
        )
      )
        throw startupError('DB_URL')
      url.searchParams.set('sslmode', 'verify-full')
      return url.toString()
    }
    return input
  } catch {
    throw startupError('DB_URL')
  }
}
