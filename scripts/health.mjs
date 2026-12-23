#!/usr/bin/env node
/**
 * Deploy health check: calls GET /api/health on a Wembly origin and exits 0
 * when the server answers ok, 1 otherwise.
 *
 *   node scripts/health.mjs https://wembly.example.com
 *   node scripts/health.mjs https://wembly.example.com --retries 10 --delay 3
 *   HEALTH_URL=http://127.0.0.1:8787 node scripts/health.mjs
 *
 * No arguments: checks the local default http://127.0.0.1:8787.
 */
const args = process.argv.slice(2)
let base = process.env.HEALTH_URL ?? 'http://127.0.0.1:8787'
let retries = 1
let delay = 3

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === '--retries') retries = Math.max(1, Number(args[++i]) || 1)
  else if (arg === '--delay') delay = Math.max(0, Number(args[++i]) || 0)
  else if (!arg.startsWith('--')) base = arg
}

let url
try {
  url = new URL(base)
} catch {
  console.error(`health: bad URL: ${base}`)
  process.exit(1)
}
const basePath = url.pathname.replace(/\/$/, '')
url.pathname = basePath.endsWith('/api/health') ? basePath : `${basePath}/api/health`

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let lastError = ''

for (let attempt = 1; attempt <= retries; attempt += 1) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    const body = await response.json().catch(() => null)
    if (response.ok && body && body.status === 'ok' && body.service === 'wembly-server') {
      console.log(`health: OK ${url} (migrations=${body.migrations}, time=${body.time})`)
      process.exit(0)
    }
    lastError = `status ${response.status}${body && body.error ? ` (${body.error})` : ''}`
  } catch (error) {
    lastError = error?.message ?? String(error)
  }
  if (attempt < retries) {
    console.log(`health: attempt ${attempt}/${retries} failed (${lastError}); retrying in ${delay}s`)
    await sleep(delay * 1000)
  }
}

console.error(`health: FAILED ${url}: ${lastError}`)
process.exit(1)
