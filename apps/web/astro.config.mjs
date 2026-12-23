// Static public site. Input: SNAPSHOT (json). Output: OUT_DIR. The publisher copies MEDIA_DIR into OUT_DIR/media.
import { defineConfig } from 'astro/config'
import { resolve } from 'node:path'

export default defineConfig({
  output: 'static',
  outDir: process.env.OUT_DIR ? resolve(process.env.OUT_DIR) : './dist',
  // One small stylesheet: inline it, so the first paint does not wait for a second request.
  build: { format: 'directory', assets: '_assets', inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  // Default names come from the route file ("_...path_"): the dots trip path-traversal guards in static servers.
  vite: {
    build: { rollupOptions: { output: { assetFileNames: '_assets/[hash][extname]' } } },
    environments: { client: { build: { rollupOptions: { output: { assetFileNames: '_assets/[hash][extname]', entryFileNames: '_assets/[hash].js', chunkFileNames: '_assets/[hash].js' } } } } },
  },
})
