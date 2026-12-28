import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { SW_FILE, precacheEntries, serviceWorkerSource } from './src/pwa/swPlan'

// Dev proxy: the account API and OAuth callbacks are same-origin in the
// browser while the Node server runs beside Vite. Cookies then behave exactly
// as they will in production (one origin, no CORS), and the server's
// SameSite=Lax + Origin checks apply unchanged. WEMBLY_API lets the auth smoke
// point Vite at its own isolated API instance.
const apiTarget = process.env.WEMBLY_API ?? 'http://127.0.0.1:8787'

// WEMBLY_BASE sets the public asset base. GitHub Pages serves the site under
// /Krokku/, while local builds keep the root base.
const base = process.env.WEMBLY_BASE ?? '/'

// Walk every file under `dir`, relative to it with forward slashes.
function listFiles(dir: string, root = dir): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) files.push(...listFiles(full, root))
    else files.push(relative(root, full).split('\\').join('/'))
  }
  return files
}

// Offline shell: after the build, write dist/sw.js with every built file in
// its precache list. The version is a hash of the file names and contents, so
// a new build replaces the old cache. Entries are relative ('./...'), so the
// same worker works at '/' and at '/Krokku/' on GitHub Pages.
function wemblyServiceWorker(): Plugin {
  return {
    name: 'wembly-service-worker',
    apply: 'build',
    closeBundle() {
      const outDir = resolve(process.cwd(), 'dist')
      const entries = precacheEntries(listFiles(outDir))
      const hash = createHash('sha256')
      for (const entry of entries) {
        hash.update(entry)
        hash.update(readFileSync(join(outDir, entry.replace(/^\.\//, ''))))
      }
      const version = hash.digest('hex').slice(0, 12)
      writeFileSync(join(outDir, SW_FILE), serviceWorkerSource(entries, version))
    },
  }
}

export default defineConfig({
  base,
  plugins: [wemblyServiceWorker()],
  server: {
    proxy: {
      '/api': apiTarget,
      '/auth': apiTarget,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        'wrestling-spectacle': resolve(process.cwd(), 'wrestling-spectacle.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})