/**
 * Standard smoke-suite runner — runs every browser smoke in one command and
 * reports a per-file summary (see SMOKES.md for the full documentation).
 *
 *   npm run smokes          # suite only (dist/ must already exist)
 *   npm run verify          # typecheck -> tests -> build -> this suite
 *
 * Behaviour:
 *   - Uses URL (default http://127.0.0.1:4173; WEMBLY_PORT overrides the port
 *     for a cold run without touching an existing server). If no URL was passed and the
 *     default preview isn't reachable, starts `vite preview --port 4173
 *     --strictPort` itself and stops it afterwards (only if it started it —
 *     a pre-existing server is left running).
 *   - Runs every smoke even after a failure (no fail-fast), prints PASS/FAIL
 *     per file with duration, then a summary; exits 1 if any smoke failed.
 *   - verify-auth.mjs is self-contained (spawns its own API + Vite dev on
 *     ports 5601/8891); the URL is passed to it anyway (it ignores it).
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const RAW_PORT = process.env.WEMBLY_PORT
if (RAW_PORT !== undefined && !(/^\d+$/.test(RAW_PORT) && +RAW_PORT >= 1 && +RAW_PORT <= 65535)) {
  console.error(`run-smokes: invalid WEMBLY_PORT "${RAW_PORT}" (want 1-65535)`)
  process.exit(1)
}
const PORT = RAW_PORT || '4173'
const DEFAULT_URL = `http://127.0.0.1:${PORT}`
const BASE = process.env.URL || DEFAULT_URL
const OWNED_URL = !process.env.URL

const SMOKES = [
  'verify-auth.mjs', // P1.5 accounts — own stack (ports 5601 + 8891)
  'verify-prod.mjs', // production bundle: real shot, turn counter, editor round-trip
  'verify-club.mjs', // B5 full-club presentation
  'verify-chairs-clubs.mjs', // P2 editor -> Test Play -> chair contract + clubs
  'verify-jump.mjs', // B7 jump-clearance overlay
  'verify-route.mjs', // B6/B9 route validation + Test Play refusal
  'verify-styles.mjs', // B10/B11 hitting styles
  'verify-trees.mjs', // B3/B4 tree placement visual pass
  'verify-wrestling.mjs', // B8 wrestling simulation
]

const probe = async () => {
  try {
    const r = await fetch(BASE, { signal: AbortSignal.timeout(2000) })
    return r.ok
  } catch {
    return false
  }
}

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
  console.error('run-smokes: dist/index.html missing — run `npm run build` first (or use `npm run verify`).')
  process.exit(1)
}

let preview = null
if (OWNED_URL && BASE === DEFAULT_URL && !(await probe())) {
  console.log(`run-smokes: no server on ${BASE} — starting \`vite preview\`…`)
  // --host 127.0.0.1: vite otherwise binds only IPv6 `localhost`, and every
  // smoke targets http://127.0.0.1 (same flag smoke.mjs uses).
  preview = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort', '--host', '127.0.0.1'],
    { stdio: 'ignore' },
  )
  let up = false
  for (let i = 0; i < 60 && !up; i += 1) {
    await sleep(500)
    up = await probe()
  }
  if (!up) {
    preview.kill('SIGTERM')
    console.error(`run-smokes: preview on ${BASE} never became reachable (port taken by a non-HTTP process?).`)
    process.exit(1)
  }
  console.log(`run-smokes: preview ready on ${BASE} (started by this runner).`)
} else if (!(await probe())) {
  console.error(`run-smokes: ${BASE} unreachable and no URL to auto-start — set URL or start a server.`)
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
          'run-smokes: for a guaranteed built-bundle run use `WEMBLY_PORT=<free port> npm run smokes`\n' +
          'run-smokes: or point URL at `npm run preview` output.',
      )
    }
  } catch {}
}

const results = []
for (const file of SMOKES) {
  console.log(`\n=== ${file} ===`)
  results.push(await run(file))
}

const stop = () => {
  if (preview) {
    try {
      preview.kill('SIGTERM')
    } catch {}
  }
}
process.on('exit', stop)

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
