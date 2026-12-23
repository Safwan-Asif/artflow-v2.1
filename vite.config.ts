import { defineConfig } from 'vite'

// Outlook .msg encodings use Node's StringDecoder through iconv-lite.
export default defineConfig({
  resolve: { alias: { string_decoder: 'string_decoder/lib/string_decoder.js' } },
  server: { hmr: false },
})
