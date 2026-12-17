import { getVercelApp } from './_app.mjs'

export default async function handler(req, res) {
  if (!req.url || !req.url.startsWith('/api/projects')) {
    req.url = '/api/projects'
  }
  const app = await getVercelApp()
  return app(req, res)
}
