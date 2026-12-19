import { getVercelApp } from './_app.mjs'

export default async function handler(req, res) {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost')
    if (
      !parsed.pathname.startsWith('/api/') ||
      parsed.pathname.startsWith('/api/[')
    ) {
      const segs = Array.isArray(req.query?.route)
        ? req.query.route
        : typeof req.query?.route === 'string'
          ? [req.query.route]
          : []
      parsed.searchParams.delete('route')
      const qs = parsed.searchParams.toString()
      req.url =
        '/api' +
        (segs.length ? '/' + segs.map(encodeURIComponent).join('/') : '') +
        (qs ? `?${qs}` : '')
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
