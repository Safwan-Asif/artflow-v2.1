import { createApp } from './app.ts'

let appPromise: ReturnType<typeof createApp> | undefined

export async function getVercelApp() {
  if (!appPromise) {
    const demoFlag = process.env.DEMO_MODE?.trim().toLowerCase()
    const adminPw = process.env.ADMIN_PASSWORD?.trim()
    const mktPw = process.env.MARKETING_PASSWORD?.trim()
    const hasPin = process.env.MARKETING_PIN?.trim() || process.env.ADMIN_PIN?.trim()
    const hasDatabase = Boolean(process.env.ARTFLOW_DATABASE_URL?.trim())
    appPromise = createApp({
      dev: false,
      demo:
        !hasDatabase && (demoFlag === '1' || demoFlag === 'true' ||
        (!adminPw && !mktPw && !hasPin)),
      empty: process.env.ARTFLOW_EMPTY === '1',
    }).catch((err) => {
      appPromise = undefined
      throw err
    })
  }
  const { app } = await appPromise
  return app
}

export { safeFailure } from './startup.ts'
