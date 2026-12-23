import { createServer } from 'node:http'
import express from 'express'
import { createApp } from './app.ts'

const dev = process.argv.includes('--dev')
const demo = dev
const empty = process.argv.includes('--empty')

const { app } = await createApp({ dev, demo, empty })
const httpServer = createServer(app)

if (dev) {
  const vite = await import('vite')
  const server = await vite.createServer({
    server: {
      middlewareMode: true,
      hmr: false,
      watch: null,
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/data/**',
          '**/*.sqlite*',
          '**/server/**',
        ],
      },
    },
  })
  app.use(server.middlewares)
} else {
  app.use(express.static('dist'))
  app.get(
    ['/', '/activity', '/analytics', '/library', '/suppliers', '/master', '/new'],
    (_req, res) => res.sendFile('index.html', { root: 'dist' }),
  )
}

httpServer.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || '0.0.0.0',
  () =>
    console.log(
      'ARTFLOW listening',
      demo ? '· Demo mode' : '· Authentication required',
    ),
)
