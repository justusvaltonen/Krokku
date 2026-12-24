/**
 * Title screen smoke: boots the production bundle and verifies the main menu
 * through the real UI + the read-only game snapshot:
 *   1. the title screen shows the title + START, party size, HOW TO PLAY and editor entry
 *   2. game keys are ignored while the title screen covers the game
 *   3. party size cycles on the title screen up to the full six-player roster and wraps
 *   4. HOW TO PLAY opens the tutorial over the title screen; SKIP closes it and keeps the menu
 *   5. START hides the title screen, keeps the party picked on it, the handoff
 *      shows who plays next, a real shot passes the turn, and the HUD follows
 *   6. LEVEL EDITOR leaves the title screen for the editor
 * Zero console/page/HTTP errors required throughout.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const SHOTS = 'shots-verify'
mkdirSync(SHOTS, { recursive: true })
const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${msg}`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } })
const errors = []
page.on('console', m => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`)
})
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
page.on('response', r => {
  if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`)
})

const snap = () => page.evaluate(() => window.__wembly.debugState())
const menuOpen = () =>
  page.locator('#main-menu').evaluate(el => !el.classList.contains('hidden'))
const waitMenu = () =>
  page.waitForFunction(
    () => !!window.__wembly && !document.getElementById('main-menu')?.classList.contains('hidden'),
    null,
    { timeout: 15000 },
  )

// --- 1. title screen ---------------------------------------------------------
await page.goto(BASE, { waitUntil: 'networkidle' })
await waitMenu()
check(await menuOpen(), 'title screen is shown at boot')
check((await page.locator('#menu-title').innerText()).trim() === 'WEMBLY', 'title screen shows the Wembly title')
check((await page.locator('#menu-start').innerText()).includes('START'), 'title screen has the START button')
check(
  (await page.locator('#menu-party').innerText()).trim() === 'PARTY SIZE: 1 PLAYER',
  'title screen shows the party size (1 player)',
)
check((await page.locator('#menu-how').innerText()).includes('HOW TO PLAY'), 'title screen has HOW TO PLAY')
check(
  (await page.locator('#menu-editor').innerText()).includes('LEVEL EDITOR'),
  'title screen has the editor entry',
)
let state = await snap()
check(state.menuOpen === true, 'game state reports the title screen open')
await page.screenshot({ path: `${SHOTS}/menu-title.png` })

// --- 2. game keys are ignored under the title screen ------------------------
await page.keyboard.down('Space')
await page.waitForTimeout(300)
await page.keyboard.up('Space')
await page.waitForTimeout(300)
state = await snap()
check(state.turns === 0 && state.menuOpen === true, 'Space does not shoot while the title screen is open')

// --- 3. party size cycles on the title screen -------------------------------
for (let i = 0; i < 5; i += 1) {
  await page.click('#menu-party')
  await page.waitForTimeout(120)
}
state = await snap()
check(state.party.size === 6, `party size reaches the full six-player roster (got ${state.party.size})`)
check(
  (await page.locator('#menu-party').innerText()).trim() === 'PARTY SIZE: 6 PLAYERS',
  'title screen party button shows six players',
)
check(
  (await page.locator('#party-cycle').innerText()).includes('PARTY: 6 PLAYERS'),
  'HUD party button follows the title screen party size',
)
await page.click('#menu-party')
await page.waitForTimeout(150)
state = await snap()
check(state.party.size === 1, `party size wraps back to a solo game (got ${state.party.size})`)
check(
  (await page.locator('#menu-party').innerText()).trim() === 'PARTY SIZE: 1 PLAYER',
  'title screen party button shows one player again',
)

// The menu party size starts a real two-player hot-seat game after START.
await page.click('#menu-party')
await page.waitForTimeout(150)
state = await snap()
check(state.party.size === 2, `title screen picks a two-player party (got ${state.party.size})`)
check(
  (await page.locator('#menu-party').innerText()).trim() === 'PARTY SIZE: 2 PLAYERS',
  'title screen party button shows two players',
)

// --- 4. HOW TO PLAY opens the tutorial over the menu ------------------------
await page.click('#menu-how')
await page.waitForSelector('#tutorial:not(.hidden)', { timeout: 5000 })
check((await page.locator('#tutorial-title').innerText()).trim().length > 0, 'HOW TO PLAY opens the tutorial')
check(await menuOpen(), 'title screen stays behind the tutorial')
await page.click('#tutorial-skip')
await page.waitForTimeout(150)
check(await page.locator('#tutorial').isHidden(), 'SKIP closes the tutorial')
check(await menuOpen(), 'title screen stays after closing the tutorial')

// --- 5. START unlocks the game and a real shot passes the turn -------------- 
await page.click('#menu-start')
await page.waitForFunction(() => document.getElementById('main-menu')?.classList.contains('hidden'), null, {
  timeout: 5000,
})
check(!(await menuOpen()), 'START hides the title screen')
state = await snap()
check(state.menuOpen === false, 'game state reports the title screen closed')
check(state.party.size === 2 && state.party.players.length === 2, 'the two-player party from the title screen is on the course')
check(await page.locator('#scoreboard').isVisible(), 'the party scoreboard shows after START')
const handoff = () =>
  page.evaluate(() => {
    const el = document.getElementById('handoff')
    return {
      visible: !el.classList.contains('hidden'),
      title: document.getElementById('handoff-name').textContent.trim(),
      label: document.querySelector('#handoff .handoff-next span:last-child')?.textContent.trim() ?? '',
    }
  })
let next = await handoff()
check(next.visible === true, 'the pass-the-device prompt shows after START')
check(
  next.title === 'Generic Croquet Player' && next.label === 'NEXT TURN',
  `HUD shows who plays next (got "${next.label}" / "${next.title}")`,
)
await page.screenshot({ path: `${SHOTS}/menu-started.png` })
await page.locator('#handoff-start').click()
await page.waitForTimeout(100)
check((await handoff()).visible === false, 'START TURN closes the prompt')
await page.locator('#controls-toggle').click()
check(await page.locator('#controls-keys').isVisible(), 'HUD is usable after START (key list opens)')
await page.locator('#controls-toggle').click()
await page.keyboard.down('Space')
await page.waitForTimeout(400)
await page.keyboard.up('Space')
await page
  .waitForFunction(() => Number(document.getElementById('turns')?.textContent ?? 0) > 0, { timeout: 8000 })
  .catch(() => {})
const passed = await page
  .waitForFunction(() => window.__wembly.debugState().party.activePlayerId === 'rest-api', null, { timeout: 10000 })
  .then(() => true)
  .catch(() => false)
state = await snap()
check(state.turns === 1, `a real shot registers after START (turns ${state.turns})`)
check(passed && state.party.activePlayerId === 'rest-api', `the turn passes to REST-API after the shot (got ${state.party.activePlayerId})`)
check((await page.locator('#player-name').innerText()).trim() === 'REST-API', 'the nameplate follows the active player')
next = await handoff()
check(
  next.visible === true && next.title === 'REST-API' && next.label === 'NEXT TURN',
  `HUD shows the next player after the turn changes (got "${next.title}")`,
)
const turnRow = await page
  .$eval('#scoreboard .score-row[data-turn="true"]', el => el.dataset.playerId)
  .catch(() => null)
check(turnRow === 'rest-api', `scoreboard marks REST-API for the new turn (got ${turnRow})`)

// --- 6. LEVEL EDITOR leaves the title screen for the editor -----------------
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await waitMenu()
await Promise.all([
  page.waitForURL('**?mode=editor', { timeout: 15000 }),
  page.click('#menu-editor'),
])
await page.waitForFunction(() => !!window.__wemblyEditor, null, { timeout: 15000 })
check(await page.locator('.ed-palette').isVisible(), 'LEVEL EDITOR opens the editor from the title screen')

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
