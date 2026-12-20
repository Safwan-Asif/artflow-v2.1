import { build } from 'esbuild'
import { mkdirSync, cpSync } from 'node:fs'

mkdirSync('api', { recursive: true })

await build({
  entryPoints: ['server/vercel-entry.ts'],
  outfile: 'api/_app.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: false,
  logLevel: 'silent',
})

// Serve PDF.js fonts, character maps and image codecs from the app's own origin.
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync('node_modules/pdfjs-dist/' + folder, 'dist/pdf-assets/' + folder, { recursive: true })
}
