import { getVercelApp } from '../_app.mjs'

export default async function handler(req, res) {
  const id = req.query?.id
  if (id && (!req.url || !req.url.startsWith('/api/files/'))) {
    req.url =
      '/api/files/' + encodeURIComponent(Array.isArray(id) ? id[0] : id)
  }
  const app = await getVercelApp()
  return app(req, res)
}
