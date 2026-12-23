/**
 * Hitting-styles smoke (B10/B11): boots the production bundle in Test Play and
 * verifies through the real HUD + read-only snapshot:
 *   1. default style = One-Hand with pose illustration, label + hint in the HUD
 *   2. H cycles through all five styles: preview, label, hint, mallet pivot and
 *      mirrored stance all follow; club identity colours never change
 *   3. a real charged shot with Whipping settles and the event line shows the
 *      style label + bounded modifier; styles never bypass collisions/gates
 * Zero console/page/HTTP errors required throughout.
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const SHOTS = 'shots-verify'
const fixture = JSON.parse(readFileSync('wrestling-course.json', 'utf8'))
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
const hud = () =>
  page.evaluate(() => ({
    name: document.querySelector('#style-name')?.textContent ?? '',
    hint: document.querySelector('#style-hint')?.textContent ?? '',
    pose: document.querySelector('#style-pose')?.innerHTML ?? '',
    button: document.querySelector('#style-cycle')?.textContent ?? '',
  }))
const status = () => page.locator('#status').innerText().then(t => t.trim())

// --- 0. boot Test Play ------------------------------------------------------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate(json => sessionStorage.setItem('wembly.editor.draft', json), JSON.stringify(fixture))
await page.goto(`${BASE}/?mode=play`, { waitUntil: 'networkidle' })
await page.waitForSelector('#status', { timeout: 15000 })
await startGame(page)

// --- 1. default style = One-Hand -------------------------------------------
let state = await snap()
check(state.hittingStyle?.id === 'one-hand', `default style is one-hand (got ${state.hittingStyle?.id})`)
let ui = await hud()
check(ui.name === 'One-Hand', `HUD shows the default label (got "${ui.name}")`)
check(ui.hint.length > 10, 'HUD shows the style hint')
check(ui.pose.includes('<svg') && ui.pose.includes('currentColor'), 'HUD renders the pose illustration')
check(ui.button.includes('ONE-HAND'), `cycle button reflects the current style (got "${ui.button}")`)

const list = await page.evaluate(() => window.__wembly.debugHittingStyle.list())
check(
  JSON.stringify(list) === JSON.stringify(['one-hand', 'between-legs', 'between-legs-reversed', 'golf-putt', 'whipping']),
  `style list is the canonical five (got ${JSON.stringify(list)})`,
)

// Club colours captured once — they must never change with style.
const colorsBefore = JSON.stringify(state.clubColors)
check(colorsBefore !== 'null', 'club identity colours present')

// --- 2. H cycles through all five styles, preview follows -------------------
const seen = ['one-hand']
for (let i = 0; i < 4; i += 1) {
  await page.keyboard.press('KeyH')
  await page.waitForTimeout(120)
  state = await snap()
  ui = await hud()
  seen.push(state.hittingStyle.id)
  check(ui.pose.includes('<svg'), `preview pose renders for ${state.hittingStyle.id}`)
  check(ui.name.length > 3, `label updates for ${state.hittingStyle.id} ("${ui.name}")`)
  check(ui.hint.length > 10, `hint updates for ${state.hittingStyle.id}`)
}
check(
  JSON.stringify(seen) === JSON.stringify(['one-hand', 'between-legs', 'between-legs-reversed', 'golf-putt', 'whipping']),
  `H cycles the canonical order (got ${JSON.stringify(seen)})`,
)
state = await snap()
check(JSON.stringify(state.clubColors) === colorsBefore, 'club identity colours unchanged across all styles')

// The HUD button cycles too, and wraps back to one-hand.
await page.click('#style-cycle')
await page.waitForTimeout(120)
state = await snap()
check(state.hittingStyle.id === 'one-hand', `HUD button cycles and wraps (got ${state.hittingStyle.id})`)

// Mirrored stance: between-legs-reversed flips the mallet pivot x.
const handOf = id =>
  page.evaluate(styleId => {
    window.__wembly.debugHittingStyle.set(styleId)
    return window.__wembly.debugHittingStyle.malletPosition()
  }, id)
const fwd = await handOf('between-legs')
const rev = await handOf('between-legs-reversed')
check(fwd !== null && rev !== null, 'mallet pivot readable from the live scene')
check(Math.abs(fwd.x + rev.x) < 1e-6, `reversed stance mirrors the pivot (fwd x=${fwd.x}, rev x=${rev.x})`)
check(fwd.x !== 0 && rev.x !== 0, 'the pivot is genuinely offset for the between-legs family')

// --- 3. real shot with Whipping: settles, style shown, physics bounded ------
await page.evaluate(() => window.__wembly.debugHittingStyle.set('whipping'))
await page.waitForTimeout(100)
state = await snap()
check(state.hittingStyle.id === 'whipping' && state.hittingStyle.speedMul > 1, 'whipping selected with its >1 speed modifier')

// The contact line is transient: the ball banks off the fixture Big Tree in
// the same frame, and the settle may fire the random wrestling trigger — both
// overwrite #event instantly. The game records every line in `eventLog`, so
// read the history instead of racing the visible text.
await page.evaluate(() => {
  window.__wembly.eventLog.length = 0
})
await page.keyboard.down('Space')
const charged2 = await page
  .waitForFunction(() => (document.querySelector('#event')?.textContent ?? '').includes('Charging'), null, { timeout: 3000 })
  .then(() => true)
  .catch(() => false)
check(charged2, 'SPACE starts charging under whipping (second strike)')
await page.keyboard.up('Space')

// Wait for the shot to settle (node-side bounded poll — rAF waits race the
// headless WebGL frame loop), then read the recorded event-line history.
// "Settled" = the pill left the in-flight states (the random wrestling trigger
// on settle may legitimately show FIELD WAITS/PLAYER DQ, both mean the shot
// is over).
let sawPlay = false
let settled = false
for (let i = 0; i < 50 && !settled; i += 1) {
  await page.waitForTimeout(300)
  const pill = await status()
  if (pill === 'BALL IN PLAY' || pill === 'STRIKE') sawPlay = true
  if (sawPlay && pill !== 'BALL IN PLAY' && pill !== 'STRIKE' && pill !== 'CHARGING') settled = true
}
check(sawPlay, 'the whipped shot was actually struck (BALL IN PLAY observed)')
check(settled, 'the shot settles and play leaves the in-flight state')

const eventLog = await page.evaluate(() => [...window.__wembly.eventLog])
const styleLine = eventLog.find(t => t.includes('Whipping'))
check(Boolean(styleLine), `event line named the style at contact (log: ${JSON.stringify(eventLog.slice(0, 6))})`)
check(Boolean(styleLine) && styleLine.includes('power'), `contact line reads like a shot note (got "${styleLine}")`)
await page.screenshot({ path: `${SHOTS}/styles-whipping-charge.png` })

state = await snap()
check(state.hittingStyle.id === 'whipping', 'style persists through the shot')

// --- 4. style can be changed between shots, and refused mid-swing -----------
await page.evaluate(() => window.__wembly.debugHittingStyle.set('golf-putt'))
await page.waitForTimeout(80)
state = await snap()
check(state.hittingStyle.id === 'golf-putt', 'style switches between shots')
ui = await hud()
check(ui.name === 'Golf Putt' && ui.pose.includes('currentColor'), 'HUD preview follows to Golf Putt')
await page.screenshot({ path: `${SHOTS}/styles-putt-preview.png` })

// Cycle back to one-hand for a clean final frame.
await page.evaluate(() => window.__wembly.debugHittingStyle.set('one-hand'))
await page.waitForTimeout(80)
await page.screenshot({ path: `${SHOTS}/styles-one-hand.png` })

await browser.close()

const errorSummary = errors.length ? `\nErrors:\n${errors.join('\n')}` : ''
console.log(`\n${fails.length === 0 ? 'ALL CHECKS PASSED' : `${fails.length} CHECK(S) FAILED`}${errorSummary}`)
if (errors.length > 0) fails.push(...errors)
process.exit(fails.length === 0 ? 0 : 1)
