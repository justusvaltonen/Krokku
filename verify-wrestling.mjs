/**
 * Wrestling-at-the-Big-Tree smoke (B8): boots the production bundle in Test Play
 * with the deterministic fixture course (session draft) and verifies through the
 * real UI + the read-only game snapshot:
 *   1. the fixture Big Tree is the landmark; no event until a forced roll fires
 *   2. forced no-trigger does nothing; forced trigger (watering variant) shows
 *      the banner: DQ of Ukko + Garden Hippy, vote tally, PLAY CONTINUES
 *   3. eligible players keep playing: a real shot charges, strikes and settles,
 *      and the next round lifts the disqualification
 *   4. the players variant with a 4/4 wait vote blocks play (FIELD WAITS) and
 *      refuses the shot with the reason in the event line
 *   5. at round end the stage waits for the player pick: pressing Digit2 plays
 *      the stunner (non-ending round)
 *   6. advancing rounds ends the event with the Big-Tree-unchanged outcome and
 *      hides the landmark; the final pick (Digit3, spear) sets the ending state
 *      and the stage fades out; the next shot clears the banner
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
// Pass a real function (a string arrow is evaluated as an expression and
// resolves at once). The predicate is source text, e.g. 's => s.wrestling'.
const waitSnap = pred =>
  page.waitForFunction(new Function(`const s = window.__wembly.debugState(); return (${pred})(s)`), null, { timeout: 15000, polling: 100 })
const banner = () => page.locator('#wrestling').evaluate(el => ({ hidden: el.classList.contains('hidden'), text: el.innerText }))

// --- 0. seed the fixture as the session draft and enter Test Play -----------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate(json => sessionStorage.setItem('wembly.editor.draft', json), JSON.stringify(fixture))
await page.goto(`${BASE}/?mode=play`, { waitUntil: 'networkidle' })
await page.waitForSelector('#status', { timeout: 15000 })
await startGame(page)

// --- 1. fixture landmark present, no event yet ------------------------------
let state = await snap()
check(state.bigTree?.id === 'big-tree-wrestling', `fixture Big Tree loaded (${JSON.stringify(state.bigTree)})`)
check(Math.abs(state.bigTree.x - -43.8) < 0.01 && Math.abs(state.bigTree.z - 28.4) < 0.01, 'tree sits at its fixture world position')
check(state.wrestling === null && state.landmarkVisible === false, 'no event before the roll')
check((await banner()).hidden, 'banner hidden before the roll')

// --- 2. forced no-trigger, then forced trigger (watering) -------------------
const notFired = await page.evaluate(() => window.__wembly.debugWrestling.attempt('watering', false))
check(notFired === false, 'forced no-trigger roll fires nothing')
state = await snap()
check(state.wrestling === null, 'still no event after the no-trigger roll')

const fired = await page.evaluate(() => window.__wembly.debugWrestling.attempt('watering', true, [0.1, 0.1, 0.9, 0.9]))
check(fired === true, 'forced trigger roll fires the event (watering variant)')
await waitSnap('s => s.wrestling !== null')
state = await snap()
check(state.wrestling.variant === 'watering', `variant is watering (got ${state.wrestling.variant})`)
check(state.wrestling.treeId === 'big-tree-wrestling', 'event is anchored to the Big Tree')
check(
  JSON.stringify(state.wrestling.disqualified) === JSON.stringify(['ukko', 'garden-hippy']),
  `both wrestlers DQd for the current round (got ${JSON.stringify(state.wrestling.disqualified)})`,
)
check(state.wrestling.vote.wait === 2 && state.wrestling.vote.continue === 2 && state.wrestling.vote.passed === false, 'vote 2/4 → PLAY CONTINUES')
check(state.wrestling.blocksPlay === false, 'eligible players are not blocked')
check(state.landmarkVisible === true, 'BIG TREE landmark sprite shown')
check(state.wrestling.round === 1 && state.wrestling.roundsRemaining === 3, 'long-running event: round 1, 3 rounds remaining')

let ui = await banner()
check(ui.hidden === false, 'banner visible')
check(ui.text.includes('WRESTLING AT THE BIG TREE'), 'banner shows the event title')
check(ui.text.includes('DISQUALIFIED') && ui.text.includes('Ukko') && ui.text.includes('Garden Hippy'), 'banner names the disqualified wrestlers')
check(ui.text.includes('2 / 4') && ui.text.includes('PLAY CONTINUES'), 'banner shows the vote tally + outcome')
check(ui.text.includes('Big Tree stands unchanged'), 'banner states the landmark is unchanged')
check((await page.locator('#status').innerText()).trim() !== 'FIELD WAITS', 'status pill is not FIELD WAITS')
await page.screenshot({ path: `${SHOTS}/wrestling-continue.png` })

// --- 3. play continues: a real shot settles → next round lifts the DQ ------
await page.keyboard.down('Space')
const charged = await page
  .waitForFunction(() => (document.querySelector('#event')?.textContent ?? '').includes('Charging'), null, { timeout: 3000 })
  .then(() => true)
  .catch(() => false)
check(charged, 'SPACE starts charging while the field continues')
await page.keyboard.up('Space')
// Node-side bounded poll: the shot settles within a few seconds (raf-based
// waits race the WebGL frame loop in headless, so poll the snapshot instead).
let settledRound2 = false
for (let i = 0; i < 30 && !settledRound2; i += 1) {
  await page.waitForTimeout(300)
  settledRound2 = await page.evaluate(() => {
    const s = window.__wembly.debugState()
    return s.wrestling !== null && s.wrestling.round === 2
  })
}
state = await snap()
check(settledRound2, 'settling a real shot advanced the round')
check(state.wrestling && JSON.stringify(state.wrestling.disqualified) === '[]', 'next round reset the disqualification')
check(state.wrestling?.ended === false && state.wrestling?.roundsRemaining === 2, 'event continues (round 2, 2 remaining)')
ui = await banner()
check(ui.text.includes('lifted'), 'banner reports the lifted disqualifications')

// --- 3b. round end waits for the player pick ------------------------------
await waitSnap('s => s.spectacle?.awaitingPick === true')
state = await snap()
check(state.spectacle.ending === false && state.spectacle.move === null, 'round-end pick waits: no move yet, not ending')
ui = await banner()
check(ui.text.includes('Pick a finisher: 1 Flying Elbow Drop · 2 Stunner · 3 Spear'), `banner shows the pick prompt (got "${ui.text}")`)
await page.keyboard.press('Digit2')
await waitSnap('s => s.spectacle?.awaitingPick === false')
state = await snap()
check(state.spectacle.move === 'stunner' && state.spectacle.finisher === 2, `Digit2 picks the stunner (got ${state.spectacle.move})`)
check(state.spectacle.ending === false, 'round-end pick does not end the show')
check((await page.locator('#event').innerText()).includes('Stunner!'), 'event line names the picked move')

// --- 4. players variant + 4/4 wait vote → FIELD WAITS, shot refused --------
await page.keyboard.press('KeyR') // restart clears the event + landmark
await waitSnap('s => s.wrestling === null && s.landmarkVisible === false')
const firedPlayers = await page.evaluate(() => window.__wembly.debugWrestling.attempt('players', true, [0.1, 0.1, 0.1, 0.1]))
check(firedPlayers === true, 'players variant triggered with an all-wait vote')
await waitSnap('s => s.wrestling !== null && s.wrestling.vote.passed === true')
state = await snap()
check(state.wrestling.variant === 'players', `variant is players (got ${state.wrestling.variant})`)
check(state.wrestling.vote.wait === 4 && state.wrestling.blocksPlay === true, '4/4 wait vote blocks play')
check((await page.locator('#status').innerText()).trim() === 'FIELD WAITS', 'status pill shows FIELD WAITS')

await page.keyboard.press('Space')
await page.waitForFunction(() => (document.querySelector('#event')?.textContent ?? '').includes('field waits'), null, { timeout: 3000 })
const eventLine = await page.locator('#event').innerText()
check(eventLine.includes('The field waits'), `shot attempt refused with the reason (event line: "${eventLine}")`)
state = await snap()
check(state.wrestling.blocksPlay === true, 'still blocked after the refused attempt')
ui = await banner()
check(ui.text.includes('THE FIELD WAITS'), 'banner shows THE FIELD WAITS')
await page.screenshot({ path: `${SHOTS}/wrestling-wait.png` })

// --- 5. deterministic end: advance the remaining rounds --------------------
// The blocked round auto-advances after 12 s, so on a slow machine it can
// tick before this loop starts. Advance until the event ends instead of
// assuming a fixed schedule; the end assertions below stay the same.
for (let i = 0; i < 5; i += 1) {
  const cur = await snap()
  if (!cur.wrestling || cur.wrestling.ended) break
  const before = cur.wrestling.roundsRemaining
  await page.evaluate(() => window.__wembly.debugWrestling.advanceRound())
  await waitSnap(`s => s.wrestling !== null && (s.wrestling.ended === true || s.wrestling.roundsRemaining < ${before})`)
}
await waitSnap('s => s.wrestling !== null && s.wrestling.ended === true')
state = await snap()
check(state.wrestling.ended === true && state.wrestling.roundsRemaining === 0, 'event ends after its duration')
check(state.wrestling.outcome.includes('Big Tree stands unchanged'), `outcome names the unchanged landmark (got "${state.wrestling.outcome}")`)
check(state.landmarkVisible === false, 'landmark sprite hidden after the end')
check(state.wrestling.blocksPlay === false, 'play unblocks when the event ends')
ui = await banner()
check(ui.hidden === false && ui.text.includes('Big Tree stands unchanged'), 'banner shows the outcome')

// --- 5b. the win waits for the final pick, then the stage fades out --------
await waitSnap('s => s.spectacle?.awaitingPick === true')
check((await banner()).text.includes('Pick a finisher'), 'win waits for the final pick in the banner')
await page.keyboard.press('Digit3')
await waitSnap('s => s.spectacle?.awaitingPick === false')
state = await snap()
check(state.spectacle.move === 'spear' && state.spectacle.finisher === 3, `Digit3 picks the spear on the win (got ${state.spectacle.move})`)
check(state.spectacle.ending === true && state.spectacle.visible === true, 'final pick sets the ending state')
check((await page.locator('#event').innerText()).includes('Spear!'), 'event line names the final move')
await waitSnap('s => s.spectacle?.visible === false')
state = await snap()
check(state.spectacle.ending === false, `ending state clears after the fade (got ${JSON.stringify(state.spectacle)})`)
await page.screenshot({ path: `${SHOTS}/wrestling-end.png` })

// --- 6. the next shot clears the finished banner ---------------------------
await page.keyboard.down('Space')
await page.waitForFunction(() => (document.querySelector('#event')?.textContent ?? '').includes('Charging'), null, { timeout: 3000 })
await page.keyboard.up('Space')
await waitSnap('s => s.wrestling === null')
check((await banner()).hidden, 'banner hidden again after the next shot')

await browser.close()

const errorSummary = errors.length ? `\nErrors:\n${errors.join('\n')}` : ''
console.log(`\n${fails.length === 0 ? 'ALL CHECKS PASSED' : `${fails.length} CHECK(S) FAILED`}${errorSummary}`)
if (errors.length > 0) fails.push(...errors)
process.exit(fails.length === 0 ? 0 : 1)
