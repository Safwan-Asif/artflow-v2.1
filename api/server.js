import { getVercelApp } from './_app.mjs'

export default async function handler(req, res) {
  try {
    const rawUrl = req.url || '/'
    const parsed = new URL(rawUrl, 'http://localhost')
    const subPath = parsed.searchParams.get('__path')
    if (subPath !== null) {
      parsed.searchParams.delete('__path')
      const qs = parsed.searchParams.toString()
      const clean = subPath.replace(/^\/+/, '')
      req.url = (clean ? `/api/${clean}` : '/api') + (qs ? `?${qs}` : '')
    } else if (!parsed.pathname.startsWith('/api')) {
      req.url =
        '/api' + (parsed.pathname === '/' ? '' : parsed.pathname) + parsed.search
    }

    const app = await getVercelApp()
    await new Promise((resolve, reject) => {
      let settled = false
      const done = () => {
        if (!settled) {
          settled = true
          resolve()
        }
      }
      res.once('finish', done)
      res.once('close', done)
      app(req, res, (err) => {
        if (err && !settled) {
          settled = true
          reject(err)
          return
        }
        if (!res.headersSent && !settled) {
          res.statusCode = 404
          res.end('Not found')
        }
        done()
      })
    })
  } catch (err) {
    console.error('[ARTFLOW api error]', err)
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          error:
            err instanceof Error
              ? err.message
              : 'Server error while processing request.',
        }),
      )
    }
  }
}
