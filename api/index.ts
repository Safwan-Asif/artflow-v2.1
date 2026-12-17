import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from '../server/app.ts'

const appPromise = createApp({
  dev: false,
  demo:
    process.env.DEMO_MODE === '1' ||
    (!process.env.ADMIN_PASSWORD && !process.env.MARKETING_PASSWORD),
  empty: process.env.ARTFLOW_EMPTY === '1',
})

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const { app } = await appPromise
  return app(req, res)
}
