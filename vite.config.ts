import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Dev proxy: the account API and OAuth callbacks are same-origin in the
// browser while the Node server runs beside Vite. Cookies then behave exactly
// as they will in production (one origin, no CORS), and the server's
// SameSite=Lax + Origin checks apply unchanged. WEMBLY_API lets the auth smoke
// point Vite at its own isolated API instance.
const apiTarget = process.env.WEMBLY_API ?? 'http://127.0.0.1:8787'

// WEMBLY_BASE sets the public asset base. GitHub Pages serves the site under
// /Krokku/, while local builds keep the root base.
const base = process.env.WEMBLY_BASE ?? '/'

export default defineConfig({
  base,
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