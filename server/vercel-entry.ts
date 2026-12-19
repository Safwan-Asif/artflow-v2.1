import { createApp } from './app.ts'

let appPromise: ReturnType<typeof createApp> | undefined

export async function getVercelApp() {
  if (!appPromise) {
    const demoFlag = process.env.DEMO_MODE?.trim().toLowerCase()
    const adminPw = process.env.ADMIN_PASSWORD?.trim()
    const mktPw = process.env.MARKETING_PASSWORD?.trim()
    appPromise = createApp({
      dev: false,
      demo:
        demoFlag === '1' ||
        demoFlag === 'true' ||
        (!adminPw && !mktPw),
      empty: process.env.ARTFLOW_EMPTY === '1',
    }).catch((err) => {
      appPromise = undefined
      throw err
    })
  }
  const { app } = await appPromise
  return app
}
