import { createApp } from './app.ts'

let appPromise: ReturnType<typeof createApp> | undefined

export async function getVercelApp() {
  if (!appPromise) {
    appPromise = createApp({
      dev: false,
      demo:
        process.env.DEMO_MODE === '1' ||
        (!process.env.ADMIN_PASSWORD && !process.env.MARKETING_PASSWORD),
      empty: process.env.ARTFLOW_EMPTY === '1',
    }).catch((err) => {
      appPromise = undefined
      throw err
    })
  }
  const { app } = await appPromise
  return app
}
