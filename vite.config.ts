import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** What PDF.js loads only when a document needs it: scanned images, Asian text, fonts that aren't embedded. */
function pdfAssets(): Plugin {
  const root = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  return {
    name: 'pdf-assets',
    apply: 'build',
    generateBundle() {
      for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        for (const file of readdirSync(path.join(root, dir))) {
          if (!file.startsWith('quickjs')) this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${file}`, source: readFileSync(path.join(root, dir, file)) })
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), pdfAssets()],
  // The table and the PDF reader are single large libraries, loaded only once they are needed.
  build: { chunkSizeWarningLimit: 1300 },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
