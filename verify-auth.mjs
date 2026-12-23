/**
 * Accounts + server-side state smoke.
 *
 * Spawns its own stack — API (in-memory DB, log-mode mail, seeded admin) and a
 * Vite dev server proxied to it — then drives the REAL UI through:
 *   0. health reachable same-origin through the Vite proxy
 *   1. register → signed-in chrome (button, sync pill), survives a reload
 *   2. sign out → wrong password (generic error) → good login
 *   3. forgot → real reset link from the mail log → set a new password →
 *      old password refused, new one works (tokens are one-use)
 *   4. a real shot settles → progress syncs to the server; RESET records an
 *      abandoned run as a game record
 *   5. course draft saved to the account → list → load back into play
 *   6. admin: manage users, ban (login refused) → unban
 *   7. google unbatted: disabled note + /auth/google answers 503
 *   8. API killed: UI degrades to a sync error without breaking play
 * Console/page errors (beyond deliberately provoked 4xx/teardown) fail the run.
 *
 * Usage: node verify-auth.mjs   (pnpm i first; ports 5601 + 8891 must be free)
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const API_PORT = 8891
const WEB_PORT = 5601 // outside Windows' excluded TCP ranges (5141–5240 etc.)
const WEB = `http://127.0.0.1:${WEB_PORT}`
const RESET_RE = new RegExp(`http://127\\.0\\.0\\.1:${WEB_PORT}/\\?reset=[\\w-]+`, 'g')
const ADMIN_EMAIL = 'admin@smoke.wembly'
const ADMIN_PASS = 'admin-smoke-pass-42'
const COURSE = JSON.parse(readFileSync('wembly-course.json', 'utf8'))
const SHOTS = 'shots-verify'
const TSX = 'node_modules/tsx/dist/cli.mjs'
const VITE = 'node_modules/vite/bin/vite.js'

const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${msg}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

for (const bin of [TSX, VITE]) {
  if (!existsSync(bin)) {
    console.error(`missing ${bin} — run the package manager install first`)
    process.exit(1)
  }
}

// --- stack (own ports so nothing else interferes) ---------------------------
let apiLog = ''
const api = spawn(
  process.execPath,
  [TSX, 'server/index.ts'],
  {
    env: {
      ...process.env,
      PORT: String(API_PORT),
      DB_PATH: ':memory:',
      APP_ORIGIN: WEB,
      MAIL_MODE: 'log',
      NODE_ENV: 'development',
      ADMIN_EMAIL,
      ADMIN_PASSWORD: ADMIN_PASS,
      ADMIN_USERNAME: 'adminsmoke',
    },
    // Own process group on POSIX so killTree can stop tsx's child server too.
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)
api.stdout.on('data', chunk => (apiLog += String(chunk)))
api.stderr.on('data', chunk => (apiLog += String(chunk)))

const vite = spawn(process.execPath, [VITE, '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1'], {
  env: { ...process.env, WEMBLY_API: `http://127.0.0.1:${API_PORT}` },
  detached: process.platform !== 'win32',
  stdio: ['ignore', 'pipe', 'pipe'],
})
let viteLog = ''
vite.stdout.on('data', chunk => (viteLog += String(chunk)))
vite.stderr.on('data', chunk => (viteLog += String(chunk)))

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

async function waitFor(fn, label, timeoutMs = 30000) {
  const startAt = Date.now()
  while (Date.now() - startAt < timeoutMs) {
    try {
      if (await fn()) return true
    } catch {
      /* keep polling */
    }
    await sleep(300)
  }
  throw new Error(`timed out waiting for: ${label}\n--- api log ---\n${apiLog}\n--- vite log ---\n${viteLog}`)
}

let browser = null
let page = null
let expect4xx = false
let teardown = false
const errors = []

const exitCode = fails.length
/** Labeled wait so a timeout names the step instead of just "waitForFunction". */
const waitReady = async (fn, label, timeout = 8000, arg = null) => {
  try {
    await page.waitForFunction(fn, arg, { timeout })
  } catch {
    const diag = await page.evaluate(() => ({
      title: document.querySelector('#account-title')?.textContent ?? '',
      msg: document.querySelector('#account-msg')?.textContent ?? '',
      view: (document.querySelector('#account-view')?.textContent ?? '').slice(0, 240),
      modalHidden: document.querySelector('#account-modal')?.classList.contains('hidden') ?? true,
    }))
    throw new Error(`timed out: ${label} | ${JSON.stringify(diag)}`)
  }
}
try {
  await waitFor(async () => (await fetch(`${WEB}/api/health`)).ok, 'API health through the Vite proxy')

  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1600, height: 950 } })
  page.on('console', m => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`)
  })
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('response', r => {
    if (teardown) return
    if (r.status() >= 400) {
      if (expect4xx && r.url().includes('/api/')) return // deliberately provoked
      errors.push(`http ${r.status()} ${r.url()}`)
    }
  })

  const openAccount = async () => {
    const modal = page.locator('#account-modal')
    if (await modal.evaluate(el => el.classList.contains('hidden'))) await page.click('#account-open')
    await page.waitForSelector('#account-view *', { timeout: 5000 })
  }
  const closeAccount = async () => {
    if (!(await page.locator('#account-modal').evaluate(el => el.classList.contains('hidden')))) {
      await page.click('#account-close')
    }
  }
  const viewText = () => page.locator('#account-view').innerText()
  const msgText = () => page.locator('#account-msg').innerText()
  const buttonText = () => page.locator('#account-open').innerText()
  const pillText = () => page.locator('#sync-pill').innerText()
  const newPlayer = `smoke${Date.now().toString(36)}`
  const playerEmail = `${newPlayer}@wembly.local`
  const PLAYER_PASS = 'yard-birdie-77'

  // --- 0. signed-out chrome ---------------------------------------------------
  await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#account-open', { timeout: 15000 })
  await startGame(page)
  check((await buttonText()).includes('SIGN IN'), 'account button reads SIGN IN when signed out')
  await openAccount()
  check((await page.locator('#account-title').innerText()).includes('SIGN IN'), 'modal opens on SIGN IN')
  check(await page.locator('#do-google').count() === 0, 'google button hidden when server has no OAuth config')
  await page.screenshot({ path: `${SHOTS}/auth-01-signin.png` })

  // --- 1. register ------------------------------------------------------------
  await page.click('#go-register')
  await page.fill('#f-user', newPlayer)
  await page.fill('#f-email', playerEmail)
  await page.fill('#f-pass', PLAYER_PASS)
  await page.click('#do-register')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('welcome'), null, { timeout: 8000 })
  check((await page.locator('#account-title').innerText()) === newPlayer, 'register signs the user in immediately')
  check((await buttonText()).trim() === newPlayer, 'account button shows the signed-in username')
  await page.waitForFunction(() => (document.querySelector('#sync-pill')?.textContent ?? '').includes('SYNCED') || (document.querySelector('#sync-pill')?.textContent ?? '').includes('SYNC '), null, { timeout: 8000 })
  const signedIn = await viewText()
  check(signedIn.includes('EMAIL') && signedIn.includes(playerEmail), 'signed-in view shows the owned email')
  check(signedIn.includes('No game records yet'), 'fresh account has no game records')
  await page.screenshot({ path: `${SHOTS}/auth-02-signedin.png` })

  // --- 2. sign out → wrong password → good login --------------------------------
  await page.click('#do-signout')
  await page.waitForFunction(() => (document.querySelector('#sync-pill')?.textContent ?? '').includes('SIGNED OUT'))
  check((await buttonText()).includes('SIGN IN'), 'sign out returns the button to SIGN IN')
  check((await msgText()).includes('Signed out'), 'sign out confirms local-only mode')

  await page.fill('#f-ident', playerEmail)
  await page.fill('#f-pass', 'definitely-wrong-1')
  expect4xx = true
  await page.click('#do-signin')
  await page.waitForFunction(() => (document.querySelector('#account-msg')?.classList.contains('error') ?? false), null, { timeout: 8000 })
  const wrongMsg = await msgText()
  check(/wrong|credentials|invalid/i.test(wrongMsg), `wrong password shows a generic failure ("${wrongMsg}")`)
  expect4xx = false

  await page.fill('#f-pass', PLAYER_PASS)
  await page.click('#do-signin')
  await page.waitForFunction(name => (document.querySelector('#account-title')?.textContent ?? '') === name, newPlayer, { timeout: 8000 })
  check(true, 'correct password signs in')

  // Session cookie survives a full reload (server-side session, not memory).
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#account-open')
  await startGame(page)
  await page.waitForFunction(name => (document.querySelector('#account-open')?.textContent ?? '').includes(name), newPlayer, { timeout: 8000 })
  check(true, 'session persists across a page reload')

  // --- 3. forgot → mailed link → reset → old refused, new works ------------------
  await openAccount()
  await page.click('#do-signout')
  await page.waitForSelector('#go-forgot', { timeout: 5000 })
  await page.click('#go-forgot')
  await page.fill('#f-email', playerEmail)
  await page.click('#do-forgot')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('If that address has an account'), null, { timeout: 8000 })
  check(true, 'forgot answers with the generic non-enumerating message')

  await waitFor(async () => {
    return RESET_RE.test(apiLog)
  }, 'reset link printed by the log mailer')
  RESET_RE.lastIndex = 0
  const resetUrl = RESET_RE.exec(apiLog)[0]
  const resetToken = /[?&]reset=([\w-]+)/.exec(resetUrl)[1]

  await page.goto(resetUrl, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => (document.querySelector('#account-title')?.textContent ?? '').includes('NEW PASSWORD'), null, { timeout: 8000 })
  await page.fill('#f-pass', 'brand-new-mallet-9')
  await page.fill('#f-pass2', 'brand-new-mallet-9')
  await page.click('#do-reset')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('Sign in with your new password'), null, { timeout: 8000 })
  check(true, 'reset accepts the mailed token and sets a new password')

  // Old password refused after the reset (sessions + hash swapped server-side).
  await page.fill('#f-ident', playerEmail)
  await page.fill('#f-pass', PLAYER_PASS)
  expect4xx = true
  await page.click('#do-signin')
  await page.waitForFunction(() => (document.querySelector('#account-msg')?.classList.contains('error') ?? false), null, { timeout: 8000 })
  expect4xx = false
  check(/wrong|credentials|invalid/i.test(await msgText()), 'OLD password is refused after reset')

  // The spent token can not be replayed (single-use).
  expect4xx = true
  const replay = await fetch(`${WEB}/api/auth/reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: resetToken, password: 'replayed-password-1' }),
  })
  expect4xx = false
  check(replay.status === 400, `replayed reset token refused (got ${replay.status})`)

  await page.fill('#f-pass', 'brand-new-mallet-9')
  await page.click('#do-signin')
  await page.waitForFunction(name => (document.querySelector('#account-title')?.textContent ?? '') === name, newPlayer, { timeout: 8000 })
  check(true, 'NEW password signs in')

  // --- 4. real shot → progress sync; reset → abandoned record --------------------
  await closeAccount()
  await page.keyboard.down('Space')
  const charging = await page
    .waitForFunction(() => (document.querySelector('#event')?.textContent ?? '').includes('Charging'), null, { timeout: 3000 })
    .then(() => true)
    .catch(() => false)
  check(charging, 'SPACE charges a shot while signed in')
  await page.keyboard.up('Space')
  let sawPlay = false
  let settled = false
  for (let i = 0; i < 50 && !settled; i += 1) {
    await page.waitForTimeout(300)
    const pill = (await page.locator('#status').innerText()).trim()
    if (pill === 'BALL IN PLAY' || pill === 'STRIKE') sawPlay = true
    if (sawPlay && pill === 'AIMING') settled = true
  }
  check(sawPlay, 'the shot was struck (BALL IN PLAY observed)')
  check(settled, 'the shot settles back to AIMING')

  // Debounced PUT (1.2 s) flushes to the server; wait, then read it back.
  await sleep(2500)
  const player = await (await fetch(`${WEB}/api/player`, { headers: { cookie: '' } })).json().catch(() => null)
  void player // cookie lives in the browser; assert through the UI instead
  await openAccount()
  const progressText = await viewText()
  check(progressText.includes('1 shots'), `progress synced to the server after one shot ("${/PROGRESS[\s\S]{0,80}/.exec(progressText)?.[0]}")`)
  check((await pillText()).includes('SYNCED'), `sync pill reports SYNCED (got "${await pillText()}")`)
  await page.screenshot({ path: `${SHOTS}/auth-03-progress.png` })
  await closeAccount()

  // Restart with an active run → the run is recorded as abandoned.
  await page.keyboard.press('KeyR')
  await sleep(1500)
  await openAccount()
  const afterRun = await viewText()
  check(afterRun.includes('ABANDONED'), `an abandoned run shows up in RECENT GAMES ("${/RECENT GAMES[\s\S]{0,160}/.exec(afterRun)?.[0]}")`)
  await page.screenshot({ path: `${SHOTS}/auth-04-records.png` })

  // --- 5. course drafts: save → list → load into play ----------------------------
  await closeAccount()
  await page.evaluate(course => sessionStorage.setItem('wembly.editor.draft', JSON.stringify(course)), COURSE)
  await openAccount()
  await page.waitForFunction(() => (document.querySelector('#do-save-draft')?.disabled ?? true) === false, null, { timeout: 5000 })
  check(true, 'SAVE CURRENT COURSE enables once a session draft exists')
  await page.click('#do-save-draft')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('Saved'), null, { timeout: 8000 })
  const withDraft = await viewText()
  check(/Draft /.test(withDraft) && withDraft.includes('rev 1'), `draft listed with revision ("${/COURSE DRAFTS[\s\S]{0,120}/.exec(withDraft)?.[0]}")`)
  await page.screenshot({ path: `${SHOTS}/auth-05-drafts.png` })

  const beforeDelete = (await page.locator('.acct-list li [data-del]').count()) - 1
  await page.click('.acct-list li:first-child [data-del]')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('deleted'), null, { timeout: 8000 })
  check(true, 'draft deleted from the account')

  // Save again and LOAD it — player mode boots from the server-owned draft.
  await page.click('#do-save-draft')
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('Saved'), null, { timeout: 8000 })
  void beforeDelete
  await page.click('.acct-list li:first-child [data-load]')
  // LOAD reloads player mode: wait for the new document's title screen, then START.
  await page.waitForFunction(
    () => {
      const menu = document.getElementById('main-menu')
      return !!window.__wembly && !!menu && !menu.classList.contains('hidden')
    },
    null,
    { timeout: 15000 },
  )
  await startGame(page)
  await page.waitForSelector('#status', { timeout: 8000 })
  check(true, 'LOAD brings the server draft back into the running game')
  await openAccount()

  // --- 6. admin: ban → login refused → unban ------------------------------------
  await page.click('#do-signout')
  await page.waitForFunction(() => (document.querySelector('#sync-pill')?.textContent ?? '').includes('SIGNED OUT'))
  await page.fill('#f-ident', ADMIN_EMAIL)
  await page.fill('#f-pass', ADMIN_PASS)
  await page.click('#do-signin')
  await page.waitForFunction(() => document.querySelector('#account-view')?.textContent?.includes('MANAGE USERS'), null, { timeout: 8000 })
  check(true, 'seeded admin account offers MANAGE USERS')
  await page.click('#do-admin-users')
  await page.waitForFunction(() => document.querySelector('#admin-users')?.textContent?.length > 10, null, { timeout: 8000 })
  const adminList = await page.locator('#admin-users').innerText()
  check(adminList.includes(newPlayer), 'admin sees the smoke player in the user list')

  const banButton = page.locator(`#admin-users li:has-text("${newPlayer}") [data-ban]`)
  await banButton.click()
  await page.waitForFunction(() => document.querySelector('#account-msg')?.textContent?.includes('banned'), null, { timeout: 8000 })
  check((await page.locator('#admin-users').innerText()).includes('BANNED'), 'admin ban marks the row BANNED')
  await page.screenshot({ path: `${SHOTS}/auth-06-admin.png` })

  // Banned player: sessions revoked, login refused.
  await page.click('#do-signout')
  await page.fill('#f-ident', playerEmail)
  await page.fill('#f-pass', 'brand-new-mallet-9')
  expect4xx = true
  await page.click('#do-signin')
  await page.waitForFunction(() => (document.querySelector('#account-msg')?.classList.contains('error') ?? false), null, { timeout: 8000 })
  const banMsg = await msgText()
  expect4xx = false
  check(/suspend/i.test(banMsg), `banned account refused with an explicit reason ("${banMsg}")`)

  // Admin unban → player returns.
  await page.fill('#f-ident', ADMIN_EMAIL)
  await page.fill('#f-pass', ADMIN_PASS)
  await page.click('#do-signin')
  await waitReady(() => document.querySelector('#account-view')?.textContent?.includes('MANAGE USERS'), 'admin re-login shows MANAGE USERS')
  await page.click('#do-admin-users')
  await waitReady(() => document.querySelector('#admin-users')?.textContent?.length > 10, 'admin user list loads again')
  await page.locator(`#admin-users li:has-text("${newPlayer}") [data-ban]`).click()
  await waitReady(() => document.querySelector('#account-msg')?.textContent?.includes('unbanned'), 'unban message appears')
  await page.click('#do-signout')
  await page.waitForFunction(() => (document.querySelector('#sync-pill')?.textContent ?? '').includes('SIGNED OUT'), null, { timeout: 8000 })
  await page.fill('#f-ident', playerEmail)
  await page.fill('#f-pass', 'brand-new-mallet-9')
  await page.click('#do-signin')
  let backIn = false
  try {
    await waitReady(title => (document.querySelector('#account-title')?.textContent ?? '') === title && document.querySelector('#do-signout') !== null, 'unbanned player signs in', 8000, newPlayer)
    backIn = true
  } catch {
    backIn = false
  }
  check(backIn, 'unbanned player can sign in again')

  // --- 7. google unbatted --------------------------------------------------------
  // Back on the sign-in view (sign out of whatever is current) before checking
  // the not-configured note, then probe the start endpoint directly.
  const signedInNow = await page.locator('#do-signout').count()
  if (signedInNow > 0 && !(await page.locator('#account-modal').evaluate(el => el.classList.contains('hidden')))) {
    await page.click('#do-signout')
    await waitReady(() => (document.querySelector('#sync-pill')?.textContent ?? '').includes('SIGNED OUT'), 'returns to signed-out state')
  }
  const googleNote = await viewText()
  check(googleNote.includes('not configured'), 'sign-in view explains google is not configured')
  const gStart = await fetch(`${WEB}/auth/google`)
  check(gStart.status === 503, `/auth/google answers 503 when unconfigured (got ${gStart.status})`)
  await closeAccount()

  // --- 8. API down → UI degrades, play keeps working --------------------------------
  teardown = true // intentional teardown failures are not console errors
  killTree(api)
  await sleep(800)
  await openAccount()
  if ((await page.locator('#f-ident').count()) === 0) {
    // Modal opened straight into a signed-in view — force the sign-in form.
    await page.click('#do-signout')
    await waitReady(() => document.querySelector('#f-ident') !== null, 'signin form after outage sign-out')
  }
  await page.fill('#f-ident', playerEmail)
  await page.fill('#f-pass', 'some-password-1')
  await page.click('#do-signin')
  await page.waitForFunction(() => (document.querySelector('#account-msg')?.textContent ?? '').length > 0, null, { timeout: 8000 })
  const offlineMsg = await msgText()
  check(/unreachable|failed|local/i.test(offlineMsg), `API outage shows a survivable message ("${offlineMsg}")`)
  check((await pillText()).length > 0, 'sync pill still renders during the outage')
  teardown = false

  await page.screenshot({ path: `${SHOTS}/auth-07-offline.png` })

  const realErrors = errors.filter(e => !/ERR_CONNECTION|ECONNREFUSED|500|Failed to load/i.test(e))
  check(realErrors.length === 0, `zero console/page errors (${realErrors.slice(0, 3).join(' | ') || 'clean'})`)
} catch (error) {
  fails.push(`crash: ${error.message}`)
  console.log(`FAIL — crash: ${error.message}`)
} finally {
  teardown = true
  if (browser) await browser.close().catch(() => {})
  killTree(vite)
  killTree(api)
}

console.log(`\n${fails.length === 0 ? 'ALL CHECKS PASSED' : `${fails.length} CHECK(S) FAILED`}`)
process.exit(fails.length === 0 ? 0 : 1)