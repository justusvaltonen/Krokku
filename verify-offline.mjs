// Offline smoke: the service worker caches the built app shell (every file in
// dist/), then the game boots and starts with the network switched off, like a
// home-screen icon on a phone with no signal.
// Usage: URL=http://127.0.0.1:4100 node verify-offline.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://127.0.0.1:4100'
const scope = new URL('./', base).href
const browser = await chromium.launch()
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto(base)
  await page.waitForSelector('#main-menu', { state: 'visible', timeout: 30_000 })

  // 1. The worker registers for the build base and controls the page.
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { error: 'no service worker support' }
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise(resolve => setTimeout(() => resolve(null), 20_000)),
    ])
    if (!registration) return { error: 'service worker not ready' }
    for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return {
      script: registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? '',
      scope: registration.scope,
      controlled: navigator.serviceWorker.controller?.scriptURL ?? null,
    }
  })
  assert.equal(sw.error, undefined, `service worker registers (${sw.error})`)
  assert.ok(sw.script.endsWith('/sw.js'), `worker script is sw.js (${sw.script})`)
  assert.equal(sw.scope, scope, 'worker scope is the site base')
  assert.equal(sw.controlled, sw.script, 'the worker controls the page')
  console.log('PASS — service worker registers for sw.js and controls the page')

  // 2. Install filled one versioned shell cache with the built files.
  const cache = await page.evaluate(async () => {
    const res = await fetch('sw.js')
    const script = await res.text()
    const names = await caches.keys()
    const shell = names.filter(name => name.startsWith('wembly-shell-'))
    const keys = shell.length
      ? (await (await caches.open(shell[0])).keys()).map(req => new URL(req.url).pathname)
      : []
    return {
      ok: res.ok,
      type: res.headers.get('content-type') ?? '',
      cacheName: script.match(/const CACHE_NAME = "([^"]+)"/)?.[1] ?? null,
      shell,
      keys,
    }
  })
  assert.equal(cache.ok, true, 'sw.js loads')
  assert.match(cache.type, /javascript/, `sw.js has a script content type (${cache.type})`)
  assert.equal(cache.shell.length, 1, `one shell cache (${cache.shell.join(', ')})`)
  assert.equal(cache.shell[0], cache.cacheName, 'cache name in sw.js matches the live cache')
  const has = suffix => cache.keys.some(key => key.endsWith(suffix))
  assert.ok(has('/index.html'), 'shell cache holds index.html')
  assert.ok(has('/manifest.webmanifest'), 'shell cache holds the manifest')
  assert.ok(has('/icons/icon-192.png'), 'shell cache holds the 192 icon')
  assert.ok(has('/icons/icon-512.png'), 'shell cache holds the 512 icon')
  assert.ok(cache.keys.some(key => /\/assets\/main-[^/]+\.js$/.test(key)), 'shell cache holds the main script')
  assert.ok(cache.keys.some(key => /\/assets\/main-[^/]+\.css$/.test(key)), 'shell cache holds the main stylesheet')
  assert.ok(cache.keys.every(key => !key.endsWith('/sw.js')), 'the worker does not cache itself')
  assert.ok(cache.keys.length >= 8, `shell cache holds the built shell (${cache.keys.length} files)`)
  console.log(`PASS — install precached the built shell (${cache.keys.length} files) in ${cache.shell[0]}`)

  // 3. Offline: reload from the cache, boot the game and start it.
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#main-menu', { state: 'visible', timeout: 30_000 })
  assert.equal(await page.evaluate(() => navigator.onLine), false, 'the browser is offline')
  const offline = await page.evaluate(async () => {
    const manifest = await fetch('manifest.webmanifest')
    return { title: document.title, manifest: manifest.ok, game: !!window.__wembly }
  })
  assert.match(offline.title, /Wembly/)
  assert.equal(offline.manifest, true, 'offline fetch of a cached file works')
  assert.equal(offline.game, true, 'the game loaded offline')
  await page.locator('#menu-start').click()
  await page.waitForFunction(() => window.__wembly.debugState().menuOpen === false, null, { timeout: 30_000 })
  console.log('PASS — the app boots and starts offline from the cached shell')

  // 4. A second offline navigation (reopening the home-screen icon) also works.
  await page.goto(scope, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#main-menu', { state: 'visible', timeout: 30_000 })
  assert.match(await page.title(), /Wembly/)
  console.log('PASS — reopening the site while offline loads the app shell again')

  // 5. Unknown same-origin requests are not answered from the shell cache.
  const untouched = await page.evaluate(async () => {
    try {
      const res = await fetch('not-cached.txt')
      return { answered: true, status: res.status }
    } catch {
      return { answered: false }
    }
  })
  assert.equal(untouched.answered, false, 'requests outside the cached shell still go to the network')
  console.log('PASS — requests outside the cached shell are not intercepted')

  assert.deepEqual(pageErrors, [], 'no uncaught page errors')
  // Network failures while offline are expected and logged by the browser only.
  await page.close()
  await context.close()
} finally {
  await browser.close()
}
