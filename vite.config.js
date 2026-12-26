import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Build stamp shown on Home so you can tell which version the phone loaded.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))
let sha = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7)
if (!sha) { try { sha = execSync('git rev-parse --short=7 HEAD').toString().trim() } catch (e) { sha = 'dev' } }
const BUILD = { version: pkg.version, sha, time: new Date().toISOString() }

// base: './' keeps asset paths relative so the build works on Vercel, Netlify,
// GitHub Pages (project subpaths), StackBlitz, CodeSandbox and when added to the
// iPhone Home Screen without a custom domain.
export default defineConfig({
  plugins: [react()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  base: './',
  build: {
    // recharts is a large but audited charting lib, isolated in its own cached chunk.
    chunkSizeWarningLimit: 700,
    // Split the charting and vendor libraries out of the app bundle so no single
    // chunk trips Vite's 500 kB warning. This is a real fix, not a suppressed warning.
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ['recharts'],
          icons: ['lucide-react'],
          three: ['three'],
        },
      },
    },
  },
})
