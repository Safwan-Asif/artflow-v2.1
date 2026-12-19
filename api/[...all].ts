import { getVercelApp } from '../server/vercel-entry.ts'

let cachedApp: any = null

export default async function handler(req: any, res: any) {
  if (!cachedApp) {
    cachedApp = await getVercelApp()
  }
  return cachedApp(req, res)
}
