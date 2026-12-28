/**
 * Standard smoke-suite runner — runs every browser smoke in one command and
 * reports a per-file summary (see SMOKES.md for the full documentation).
 *
 *   pnpm smokes          # suite only (dist/ must already exist)
 *   pnpm verify          # typecheck -> tests -> build -> this suite
 *
 * Behaviour:
 *   - With no URL, picks a free local port for `vite preview` (4173 is blocked
 *     on some Windows PCs), starts a temporary API server on another free port
 *     with an in-memory DB, and points the preview proxy at it. Both stop when
 *     the run ends. Set WEMBLY_PORT to force the preview port.
 *   - Target is URL if passed; no temporary preview or API starts then.
 *   - Runs every smoke even after a failure (no fail-fast), prints PASS/FAIL
 *     per file with duration, then a summary; exits 1 if any smoke failed.
 *   - verify-auth.mjs is self-contained (spawns its own API + Vite dev on
 *     ports 5601/8891); the URL is passed to it anyway (it ignores it).
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'

const SMOKES = [
  'verify-auth.mjs', // P1.5 accounts — own stack (ports 5601 + 8891)
  'verify-prod.mjs', // production bundle: real shot, turn counter, editor round-trip
  'verify-menu.mjs', // title screen: start, party size, how to play, editor entry
  'verify-accessibility.mjs', // F10: colour-blind palette in party views + reduced motion
  'verify-touch-controls.mjs', // F3 phone controls: aim, height, release and cancellation
  'verify-hud.mjs', // desktop HUD layout: scoreboard rows + controls card on screen; narrow layout no overflow
  'verify-club.mjs', // B5 full-club presentation
  'verify-chairs-clubs.mjs', // P2 editor -> Test Play -> chair contract + clubs
  'verify-jump.mjs', // B7 jump-clearance overlay
  'verify-route.mjs', // B6/B9 route validation + Test Play refusal
  'verify-styles.mjs', // B10/B11 hitting styles
  'verify-trees.mjs', // B3/B4 tree placement visual pass
  'verify-wrestling.mjs', // B8 wrestling simulation
  'verify-touching.mjs', // multiplayer turns + Balls Touching / Newton cradle
  'verify-visual.mjs', // F8 key-view screenshots vs tests/visual references
  'verify-performance.mjs', // F9 frame-time budget under the low-end profile
  'verify-replay.mjs', // F11 replay the last shot
  'verify-offline.mjs', // offline shell: service worker caches the app, boots offline
]

const RAW_PORT = process.env.WEMBLY_PORT
if (RAW_PORT !== undefined && !(/^\d+$/.test(RAW_PORT) && +RAW_PORT >= 1 && +RAW_PORT <= 65535)) {
  console.error(`run-smokes: invalid WEMBLY_PORT "${RAW_PORT}" (want 1-65535)`)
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

const PORT = RAW_PORT || String(await freePort())
const BASE = process.env.URL || `http://127.0.0.1:${PORT}`
const OWNED_URL = !process.env.URL

let api = null
let preview = null
let apiLog = ''
let previewLog = ''

const killTree = child => {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      return
    } catch {
      /* fall back to child.kill */
    }
  } else {
    // Detached children lead their own process group; kill the group so a tsx
    // wrapper (and the server it spawned) goes down with it.
    try {
      process.kill(-child.pid, 'SIGKILL')
      return
    } catch {
      /* fall back to child.kill */
    }
  }
  try {
    child.kill('SIGKILL')
  } catch {
    /* already gone */
  }
}

const stop = () => {
  killTree(preview)
  killTree(api)
}
process.on('exit', stop)
process.on('SIGINT', () => process.exit(130))
process.on('SIGTERM', () => process.exit(143))

const probeUrl = async url => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2000) })
    return r.ok
  } catch {
    return false
  }
}

const probe = () => probeUrl(BASE)

const run = file =>
  new Promise(resolve => {
    const started = Date.now()
    const child = spawn(process.execPath, [file], {
      stdio: 'inherit',
      env: { ...process.env, URL: BASE },
    })
    child.on('exit', (code, signal) => resolve({ file, code: code ?? (signal ? 128 : 1), ms: Date.now() - started }))
    child.on('error', err => {
      console.error(`spawn failed for ${file}: ${err.message}`)
      resolve({ file, code: 1, ms: Date.now() - started })
    })
  })

if (!existsSync('dist/index.html')) {
  console.error('run-smokes: dist/index.html missing — run `pnpm build` first (or use `pnpm verify`).')
  process.exit(1)
}

for (const bin of ['node_modules/tsx/dist/cli.mjs', 'node_modules/vite/bin/vite.js']) {
  if (!existsSync(bin)) {
    console.error(`run-smokes: missing ${bin} — run \`pnpm install\` first.`)
    process.exit(1)
  }
}

/** Start an isolated API server (in-memory DB) for this run. */
async function startApi() {
  const apiPort = await freePort()
  const apiBase = `http://127.0.0.1:${apiPort}`
  api = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], {
    env: {
      ...process.env,
      PORT: String(apiPort),
      DB_PATH: ':memory:',
      APP_ORIGIN: BASE,
      MAIL_MODE: 'log',
      NODE_ENV: 'development',
    },
    // Own process group on POSIX so stop() can kill tsx's child server too.
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  api.stdout.on('data', chunk => (apiLog += String(chunk)))
  api.stderr.on('data', chunk => (apiLog += String(chunk)))

  let up = false
  for (let i = 0; i < 60 && !up; i += 1) {
    if (api.exitCode !== null) break
    await sleep(500)
    up = await probeUrl(`${apiBase}/api/auth/google/enabled`)
  }
  if (!up) {
    stop()
    console.error(`run-smokes: temporary API on ${apiBase} never became reachable.`)
    if (apiLog.trim()) console.error(apiLog.trim())
    process.exit(1)
  }
  console.log(`run-smokes: temporary API ready on ${apiBase} (in-memory DB).`)
  return apiBase
}

if (OWNED_URL) {
  const apiBase = await startApi()
  console.log(`run-smokes: starting \`vite preview\` on ${BASE}…`)

  // --host 127.0.0.1: vite otherwise binds only IPv6 `localhost`, and every
  // smoke targets http://127.0.0.1. WEMBLY_API makes the preview proxy point
  // /api and /auth at the temporary API above.
  preview = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort', '--host', '127.0.0.1'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, WEMBLY_API: apiBase },
      detached: process.platform !== 'win32',
    },
  )
  preview.stdout.on('data', chunk => (previewLog += String(chunk)))
  preview.stderr.on('data', chunk => (previewLog += String(chunk)))

  let up = false
  for (let i = 0; i < 60 && !up; i += 1) {
    if (preview.exitCode !== null) break
    await sleep(500)
    up = await probe()
  }
  if (!up) {
    stop()
    console.error(`run-smokes: preview on ${BASE} never became reachable.`)
    if (previewLog.trim()) console.error(previewLog.trim())
    process.exit(1)
  }
  console.log(`run-smokes: preview ready on ${BASE} (started by this runner).`)
} else if (!(await probe())) {
  console.error(`run-smokes: ${BASE} unreachable — set URL to a running preview + API.`)
  process.exit(1)
}

// If we are reusing someone else's server, say what it actually is: a vite
// DEV server serves sources (/@vite/client responds), not the built bundle.
if (!preview) {
  try {
    const dev = await fetch(new URL('/@vite/client', BASE), { signal: AbortSignal.timeout(3000) })
    if (dev.ok) {
      console.warn(
        `run-smokes: WARNING — ${BASE} is a vite DEV server (sources, not dist); smokes will run against it.\n` +
          'run-smokes: for a guaranteed built-bundle run use `pnpm smokes` (starts its own preview + API).',
      )
    }
  } catch {}
}

const results = []
for (const file of SMOKES) {
  console.log(`\n=== ${file} ===`)
  results.push(await run(file))
}

console.log('\n=== smoke summary ===')
for (const r of results) {
  console.log(`${r.code === 0 ? 'PASS' : 'FAIL'}  ${r.file.padEnd(26)} exit ${r.code}  ${(r.ms / 1000).toFixed(1)}s`)
}
const failed = results.filter(r => r.code !== 0)
console.log(
  failed.length === 0
    ? `\nrun-smokes: ALL ${results.length} SMOKES PASSED`
    : `\nrun-smokes: ${failed.length}/${results.length} SMOKES FAILED — ${failed.map(f => f.file).join(', ')}`,
)
process.exit(failed.length === 0 ? 0 : 1)
