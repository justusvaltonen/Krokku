/**
 * Shot replay smoke (F11): plays one real shot in a solo game, then replays
 * it with B and with the REPLAY button. The replay must restore the pre-shot
 * state, fire the same launch and bring the ball to the same resting spot.
 * Zero console/page/HTTP errors required throughout.
 */
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${msg}`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('console', m => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`)
})
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
page.on('response', r => {
  if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`)
})

const snap = () => page.evaluate(() => window.__wembly.debugState())
const ballXZ = async () => {
  const ball = (await snap()).ball
  return { x: ball.x, z: ball.z }
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const status = () => page.locator('#status').innerText()
const idleAgain = () => page.waitForFunction(() => document.querySelector('#status').textContent === 'AIMING', null, { timeout: 15000 })

await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForFunction(() => !!window.__wembly, null, { timeout: 15000 })
await startGame(page)

const start = await ballXZ()
check((await page.locator('#replay-shot').isHidden()) === true, 'REPLAY button starts hidden')
check((await page.evaluate(() => window.__wembly.debugReplay.available())) === false, 'no replay is available before a shot')

// One real shot: hold Space to charge, release, wait until the ball rests.
await page.keyboard.down('Space')
await page.waitForTimeout(400)
await page.keyboard.up('Space')
await page.waitForFunction(() => window.__wembly.debugState().turns === 1, null, { timeout: 5000 })
await idleAgain()
const first = await ballXZ()
const afterShot = await snap()
check(dist(first, start) > 0.1, `the first shot moves the ball (${dist(first, start).toFixed(2)} m)`)
check((await page.locator('#replay-shot').isVisible()) === true, 'REPLAY button shows when the shot rests')
check((await page.locator('#replay-shot').innerText()).trim() === 'REPLAY — B', 'REPLAY button names the B key')
check((await page.evaluate(() => window.__wembly.debugReplay.available())) === true, 'replay is available after the shot')

// Replay with the B key: the ball returns to the start spot, gets the same
// launch and settles in the same place; the turn count stays the same.
await page.keyboard.press('b')
await page.waitForFunction(
  pos => {
    const ball = window.__wembly.debugState().ball
    return Math.hypot(ball.x - pos.x, ball.z - pos.z) < 0.05
  },
  start,
  { timeout: 5000 },
)
check((await page.locator('#status').innerText()) !== 'AIMING', 'the replay counts as a shot in motion')
check((await page.locator('#replay-shot').isHidden()) === true, 'REPLAY button hides while the replay runs')
check((await page.locator('#event').innerText()).startsWith('REPLAY —'), 'the event readout marks the replay')
await idleAgain()
const replayed = await ballXZ()
const afterReplay = await snap()
check(afterReplay.turns === afterShot.turns, `the replay keeps the turn count (${afterShot.turns} → ${afterReplay.turns})`)
check(
  dist(replayed, first) < 0.01,
  `the replay lands on the same spot (${dist(replayed, first).toFixed(4)} m apart)`,
)

// Replay from the button, then undo the replayed shot: the ball goes back to
// the start spot and the turn count returns to zero.
await page.locator('#replay-shot').click()
await page.waitForFunction(() => document.querySelector('#status').textContent !== 'AIMING', null, { timeout: 5000 })
await idleAgain()
const again = await ballXZ()
check(dist(again, first) < 0.01, `the REPLAY button repeats the shot (${dist(again, first).toFixed(4)} m apart)`)
await page.keyboard.press('u')
await page.waitForFunction(() => window.__wembly.debugState().turns === 0, null, { timeout: 5000 })
check(dist(await ballXZ(), start) < 0.01, 'undo after a replay puts the ball back on the start spot')
check((await page.evaluate(() => window.__wembly.debugReplay.available())) === true, 'replay stays available after undo (live state matches the pre-shot state)')

// --- 2. stale live state turns replay off ---------------------------------
// One fresh shot settles; then Z changes the live game state (wobble), so the
// live state no longer matches the recorded shot and replay must turn off.
await page.keyboard.down('Space')
await page.waitForTimeout(400)
await page.keyboard.up('Space')
await page.waitForFunction(() => window.__wembly.debugState().turns === 1, null, { timeout: 5000 })
await idleAgain()
const settled = await ballXZ()
check((await page.evaluate(() => window.__wembly.debugReplay.available())) === true, 'a fresh shot can be replayed')
await page.keyboard.press('z')
check((await page.evaluate(() => window.__wembly.debugReplay.available())) === false, 'replay is unavailable after the live state changes')
await page.keyboard.press('b')
check((await page.locator('#event').innerText()).trim() === 'Nothing to replay right now.', 'B reports that there is nothing to replay')
check((await page.locator('#replay-shot').isHidden()) === true, 'REPLAY button turns off after a stale state')
check((await page.evaluate(() => window.__wembly.debugState().turns)) === 1, 'a stale replay does not change the turn count')
check(dist(await ballXZ(), settled) < 0.001, 'a stale replay does not move the ball')

// --- 3. saved highlight library -------------------------------------------
// One more shot so there is a fresh replay record, then save it.
await page.keyboard.down('Space')
await page.waitForTimeout(400)
await page.keyboard.up('Space')
await page.waitForFunction(() => window.__wembly.debugState().turns === 2, null, { timeout: 5000 })
await idleAgain()
const saved = await ballXZ()
check((await page.locator('#save-highlight').isVisible()) === true, 'SAVE SHOT button shows when a shot rests')
check((await page.locator('#open-highlights').isHidden()) === true, 'HIGHLIGHTS button stays hidden with an empty library')
await page.locator('#save-highlight').click()
const library = await page.evaluate(() => window.__wembly.debugReplay.highlights())
check(library.length === 1 && library[0].note.includes('power'), `saving adds one highlight (${library[0]?.note})`)
check((await page.locator('#open-highlights').isVisible()) === true, 'HIGHLIGHTS button shows once a highlight is saved')
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('wembly.highlights') ?? '[]').length)
check(stored === 1, 'the highlight is saved in localStorage')
await page.locator('#open-highlights').click()
await page.waitForSelector('#highlights-modal:not(.hidden)')
check((await page.locator('#highlight-list .highlight-row').count()) === 1, 'the library lists the saved shot')
const code = await page.evaluate(() => window.__wembly.debugReplay.code(window.__wembly.debugReplay.highlights()[0].id))
check(code.startsWith('WEMBLY-REPLAY-1.'), 'the saved shot has a replay code')
await page.locator('#highlight-list .highlight-btn[data-act="code"]').click()
check((await page.locator('#replay-code').inputValue()) === code, 'CODE puts the replay code in the box')
await page.waitForFunction(() => document.querySelector('#highlight-msg').textContent.length > 0)
await page.keyboard.press('Escape')
check(await page.locator('#highlights-modal').evaluate(el => el.classList.contains('hidden')), 'Esc closes the library')

// Reload: the library persists; the title screen opens it and the HUD can play it.
await page.reload({ waitUntil: 'networkidle' })
await page.waitForFunction(() => !!window.__wembly, null, { timeout: 15000 })
await page.waitForFunction(() => !document.getElementById('main-menu')?.classList.contains('hidden'), null, { timeout: 15000 })
check((await page.evaluate(() => window.__wembly.debugReplay.highlights().length)) === 1, 'the highlight survives a reload')
await page.locator('#menu-highlights').click()
await page.waitForSelector('#highlights-modal:not(.hidden)')
check((await page.locator('#highlight-list .highlight-row').count()) === 1, 'the title screen opens the saved highlights')
await page.keyboard.press('Escape')
await page.waitForSelector('#highlights-modal.hidden', { state: 'attached' })
await startGame(page)
await page.waitForSelector('#open-highlights:not(.hidden)', { timeout: 5000 })
await page.locator('#open-highlights').click()
await page.waitForSelector('#highlights-modal:not(.hidden)')
await page.locator('#highlight-list .highlight-btn[data-act="play"]').click()
check(await page.locator('#highlights-modal').evaluate(el => el.classList.contains('hidden')), 'playing a highlight closes the library')
check((await page.locator('#status').innerText()) !== 'AIMING', 'the saved highlight counts as a shot in motion')
await idleAgain()
const played = await ballXZ()
check((await page.evaluate(() => window.__wembly.debugState().turns)) === 2, 'the highlight restores the turn count of that shot')
check(dist(played, saved) < 0.01, `the saved highlight lands on the same spot (${dist(played, saved).toFixed(4)} m apart)`)

// --- 4. shared replay code: play it with an empty library -----------------
await page.locator('#open-highlights').click()
await page.waitForSelector('#highlights-modal:not(.hidden)')
await page.locator('#highlight-list .highlight-btn[data-act="remove"]').click()
check((await page.locator('#highlight-list .highlight-row').count()) === 0, 'remove takes the highlight out of the library')
check((await page.evaluate(() => window.__wembly.debugReplay.highlights().length)) === 0, 'the library is empty after remove')
await page.locator('#replay-code').fill('not a replay code')
await page.locator('#highlight-load').click()
check((await page.locator('#highlight-msg').innerText()).includes('not a valid'), 'a bad replay code is rejected')
check((await page.locator('#status').innerText()) === 'AIMING', 'a bad code does not start a shot')
await page.locator('#replay-code').fill(code)
await page.locator('#highlight-load').click()
check(await page.locator('#highlights-modal').evaluate(el => el.classList.contains('hidden')), 'playing a shared code closes the library')
check((await page.locator('#status').innerText()) !== 'AIMING', 'the shared code starts its shot')
await idleAgain()
const shared = await ballXZ()
check(dist(shared, saved) < 0.01, `a shared replay code plays the same shot (${dist(shared, saved).toFixed(4)} m apart)`)
check((await page.evaluate(() => window.__wembly.debugState().turns)) === 2, 'the shared code restores the shot turn count')

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
await browser.close()
process.exit(fails.length === 0 ? 0 : 1)
