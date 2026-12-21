/**
 * Start `vite preview` on a free local port (default 4173 can be blocked on
 * some Windows PCs). Set WEMBLY_PORT to force a specific port.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'

const RAW_PORT = process.env.WEMBLY_PORT
if (RAW_PORT !== undefined && !(/^\d+$/.test(RAW_PORT) && +RAW_PORT >= 1 && +RAW_PORT <= 65535)) {
  console.error(`preview: invalid WEMBLY_PORT "${RAW_PORT}" (want 1-65535)`)
  process.exit(1)
}

/** Ask the OS for a free local port (retries if it lands in an excluded range). */
async function freePort() {
  for (let i = 0; i < 10; i += 1) {
    try {
      return await new Promise((resolve, reject) => {
        const server = net.createServer()
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          const { port } = server.address()
          server.close(() => resolve(port))
        })
      })
    } catch {
      /* try again */
    }
  }
  throw new Error('could not find a free local port')
}

const viteBin = 'node_modules/vite/bin/vite.js'
if (!existsSync(viteBin)) {
  console.error('preview: missing Vite — run `pnpm install` first.')
  process.exit(1)
}

const port = RAW_PORT || String(await freePort())
const child = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', port, '--strictPort', '--host', '127.0.0.1'],
  { stdio: 'inherit' },
)

const stop = () => {
  if (child.exitCode === null) child.kill()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
child.on('error', err => {
  console.error(`preview: could not start Vite — ${err.message}`)
  process.exit(1)
})
