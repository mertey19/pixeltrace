import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { readFileSync } from 'node:fs'

// Encode local binaries in the worker module as well as in the main bundle.
function bytes(): Plugin {
  return {
    name: 'pixeltrace-bytes',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('?bytes')) {
        const data = readFileSync(id.slice(0, -6)).toString('base64')
        return `export default Uint8Array.from(atob('${data}'), c => c.charCodeAt(0))`
      }
    },
  }
}

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/pixeltrace/' : '/',
  plugins: [bytes(), react()],
  worker: { plugins: () => [bytes()] },
  build: { assetsInlineLimit: 1024 * 1024, chunkSizeWarningLimit: 1200, modulePreload: false },
}))
