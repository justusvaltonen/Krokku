/**
 * Multiplayer turn rules + Balls Touching smoke: boots the production bundle
 * and verifies through the real UI + the read-only game snapshot:
 *   1. a party of five: one colour-coded ball per roster player, active player
 *      on START, the other four balls queued nearby, clubs stowed
 *   2. a real shot settles and the turn passes to the next player
 *   3. balls touch each other: a kicked ball knocks the other player's ball
 *      (real physics loop, ball-ball contact reported in the event log)
 *   4. Balls Touching rule: equal gates + contact holds the turn; the shot is
 *      refused while choosing; Digit1 takes the extra shot (same player)
 *   5. Newton's cradle, clean hit (injected roll): the other ball is blasted
 *      and the turn passes to the next player
 *   6. Newton's cradle, foot hit (injected roll): the mallet lands on the
 *      shooter's own foot, the other ball stays put, the shooter sits out a
 *      turn for urgent medicating and the next rotation really skips them
 * Zero console/page/HTTP errors required throughout.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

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
const status = async () => (await page.locator('#status').innerText()).trim()
const pill = async () => status()
const waitFor = async (pred, timeout = 20000) => {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const s = await snap()
    if (pred(s)) return s
    await page.waitForTimeout(150)
  }
  return null
}
const IN_FLIGHT = new Set(['BALL IN PLAY', 'STRIKE', 'CHARGING'])
const waitSettled = async (pred, timeout = 25000) => {
  const start = Date.now()
  let sawPlay = false
  while (Date.now() - start < timeout) {
    const p = await pill()
    if (IN_FLIGHT.has(p)) sawPlay = true
    const s = await snap()
    if (sawPlay && !IN_FLIGHT.has(p) && pred(s)) return { state: s, sawPlay }
    await page.waitForTimeout(150)
  }
  return { state: null, sawPlay }
}
const quickShot = async (holdMs = 260) => {
  await page.keyboard.down('Space')
  await page.waitForTimeout(holdMs)
  await page.keyboard.up('Space')
}
const dismissHandoff = async () => {
  if (await page.locator('#handoff').isVisible()) {
    await page.locator('#handoff-start').click()
    await page.waitForTimeout(80)
  }
}
const handoffInfo = () =>
  page.evaluate(() => {
    const el = document.getElementById('handoff')
    const visible = !el.classList.contains('hidden')
    const colour = getComputedStyle(el).getPropertyValue('--player').trim()
    const nameColour = getComputedStyle(document.getElementById('handoff-name')).color
    return { visible, colour, nameColour, title: document.getElementById('handoff-name').textContent.trim() }
  })
const rowColour = playerId =>
  page.$eval(`#scoreboard .score-row[data-player-id="${playerId}"]`, el => getComputedStyle(el).getPropertyValue('--player').trim())
const restart = async () => {
  await page.keyboard.press('KeyR')
  const s = await waitFor(x => x.turns === 0 && x.party.activePlayerId === 'generic' && x.winnerId === null)
  await dismissHandoff()
  return s
}
const ballOf = (s, id) => s.party.players.find(p => p.playerId === id)
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

// Keep unrelated random wrestling/overcharge outcomes out of these contact checks.
await page.addInitScript(() => { Math.random = () => .99 })
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForFunction(() => !!window.__wembly, null, { timeout: 15000 })
await startGame(page)
await page.waitForTimeout(600)

// --- 0. solo by default; P picks the party size -----------------------------
let state = await snap()
check(state.party.size === 1 && state.party.players.length === 1, `boot starts as a solo game (party size ${state.party.size})`)
check(state.stowed.length === 5, 'solo game keeps the five other roster members on the bench')
check((await page.locator('#party-cycle').innerText()).includes('PARTY: 1 PLAYER'), 'party button shows one player')
check(await page.locator('#scoreboard').isHidden(), 'scoreboard is hidden in a solo game')
check(await page.locator('#controls-keys').isHidden(), 'controls key list starts closed')
check((await page.locator('#controls-toggle').innerText()).trim() === 'SHOW KEYS', 'controls toggle says SHOW KEYS when closed')
check(await page.locator('#party-cycle').isVisible(), 'party button stays visible with the key list closed')
await page.locator('#controls-toggle').click()
check(await page.locator('#controls-keys').isVisible(), 'controls toggle opens the key list')
check((await page.locator('#controls-toggle').innerText()).trim() === 'HIDE KEYS', 'controls toggle says HIDE KEYS when open')
await page.locator('#controls-toggle').click()
check(await page.locator('#controls-keys').isHidden(), 'controls toggle closes the key list again')
check(await page.locator('#restart').isVisible(), 'restart button stays visible with the key list closed')
check((await handoffInfo()).visible === false, 'no pass-the-device prompt in a solo game')
for (let i = 0; i < 4; i += 1) {
  await page.keyboard.press('KeyP')
  await page.waitForTimeout(120)
}
state = await waitFor(x => x.party.size === 5)
check(state !== null, 'P cycles the party up to five players')
check(state !== null && state.party.players.length === 5, 'five players are in the party')
check((await page.locator('#party-cycle').innerText()).includes('PARTY: 5 PLAYERS'), 'party button shows five players')
check((await page.locator('#event').innerText()).includes('Party size: 5 players'), 'event line announces the party size')
const scoreRows = () =>
  page.$$eval('#scoreboard .score-row', els =>
    els.map(e => ({ id: e.dataset.playerId, turn: e.dataset.turn, medicating: e.dataset.medicating, text: e.innerText })),
  )
check(await page.locator('#scoreboard').isVisible(), 'scoreboard shows for a party game')
let rows = await scoreRows()
check(rows.length === 5 && rows.every(r => /[0-9]+ \/ [0-9]+/.test(r.text)), `scoreboard lists five players with gates passed (got ${JSON.stringify(rows.map(r => r.id))})`)
check(rows.every(r => r.text.includes('0 / ')), 'scoreboard shows zero gates passed at the start')
check(rows.filter(r => r.turn === 'true').length === 1 && rows.find(r => r.turn === 'true')?.id === 'generic', 'scoreboard marks Generic for the current turn')
check(rows.every(r => r.medicating === 'false' && !r.text.includes('MEDICATING')), 'no player is medicating at the start')
check(rows.find(r => r.id === 'generic')?.text.includes('Generic Croquet Player'), 'scoreboard shows player names')
let ho = await handoffInfo()
check(ho.visible === true, 'pass-the-device prompt shows before the first party turn')
check(ho.title === 'Generic Croquet Player', `prompt names the next player (got "${ho.title}")`)
check(ho.colour === (await rowColour('generic')) && ho.colour.length > 0, `prompt uses the scoreboard player colour (${ho.colour})`)
check((await status()) === 'HANDOFF', `status pill shows HANDOFF while the prompt is up (got ${await status()})`)
await page.screenshot({ path: `${SHOTS}/touching-handoff.png` })
await page.locator('#handoff-start').click()
await page.waitForTimeout(100)
ho = await handoffInfo()
check(ho.visible === false && (await snap()).handoff === null, 'START TURN closes the prompt')
check((await status()) === 'AIMING', `status returns to AIMING after the prompt closes (got ${await status()})`)
await page.waitForTimeout(200)

// --- 1. party of five on the course ----------------------------------------
state = await snap()
const ids = state.party.players.map(p => p.playerId)
check(JSON.stringify(ids) === JSON.stringify(['generic', 'rest-api', 'crazyjew666', 'ukko', 'garden-hippy']), `five roster balls on the course (got ${JSON.stringify(ids)})`)
check(state.party.activePlayerId === 'generic' && state.activePlayerId === 'generic', 'Generic starts on the course')
check(state.clubShown === true && state.stowed.length === 5 && state.stowed.every(s => s.clubShown === false), 'active club out, five bench clubs stowed')
let minGap = Infinity
for (let i = 0; i < state.party.players.length; i += 1) {
  for (let j = i + 1; j < state.party.players.length; j += 1) {
    minGap = Math.min(minGap, dist(state.party.players[i], state.party.players[j]))
  }
}
check(minGap > 0.44, `starting balls do not overlap (closest pair ${minGap.toFixed(2)} m)`)
check(state.party.players.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)), 'every ball position is finite')
check(state.touching.awaiting === false && state.touching.rule === 'BALLS TOUCHING', 'no touching prompt at boot')
check((await status()) === 'AIMING', `status pill shows AIMING at boot (got ${await status()})`)
await page.screenshot({ path: `${SHOTS}/touching-party.png` })

// --- 2. real shot: the turn passes to the next player ----------------------
await quickShot()
const first = await waitSettled(s => s.turns === 1 && s.party.activePlayerId === 'rest-api')
check(first.sawPlay === true && first.state !== null, 'first shot settles and the turn passes to REST-API')
state = await snap()
check(state.party.activePlayerId === 'rest-api', `active player is now REST-API (got ${state.party.activePlayerId})`)
check((await page.locator('#player-name').innerText()).trim() === 'REST-API', 'nameplate follows the active player')
rows = await scoreRows()
check(rows.filter(r => r.turn === 'true').length === 1 && rows.find(r => r.turn === 'true')?.id === 'rest-api', 'scoreboard moves the turn marker to REST-API')
check(state.clubShown === true && state.stowed.length === 5 && state.stowed.every(s => s.clubShown === false), 'new active club is out, the rest are stowed')
check(state.stowed.some(s => s.playerId === 'generic' && s.clubShown === false), 'previous player returned to the bench with club stowed')
check(state.touching.awaiting === false, 'turn advanced without a touching prompt')
ho = await handoffInfo()
check(ho.visible === true && ho.title === 'REST-API', `handoff prompt names REST-API after the shot settles (got "${ho.title}")`)
check(ho.colour === (await rowColour('rest-api')), `new turn prompt uses REST-API's scoreboard colour (${ho.colour})`)
await page.screenshot({ path: `${SHOTS}/touching-handoff-rest.png` })
const turnsAtHandoff = state.turns
await page.keyboard.down('Space')
await page.waitForTimeout(250)
const handoffPill = await status()
await page.keyboard.up('Space')
await page.waitForTimeout(100)
ho = await handoffInfo()
state = await snap()
check(ho.visible === false && handoffPill === 'AIMING', `Space closes the prompt without starting a shot (status=${handoffPill})`)
check(state.turns === turnsAtHandoff && state.handoff === null, 'closing the prompt with Space changed no turn and no shot')

// --- 3. balls touch each other (real physics loop) --------------------------
state = await restart()
check(state !== null, 'restart returns the course to Generic')
const setup = await page.evaluate(() => {
  const s = window.__wembly.debugState()
  const a = s.party.players.find(p => p.playerId === 'ukko')
  const b = s.party.players.find(p => p.playerId === 'garden-hippy')
  // Place the pair on a clear lie, away from the starter's other balls.
  const game = window.__wembly
  game.balls.find(ball => ball.playerId === a.playerId).mesh.position.set(0, 0, 0)
  game.balls.find(ball => ball.playerId === b.playerId).mesh.position.set(0, 0, .6)
  const dx = 0
  const dz = .6
  const d = Math.hypot(dx, dz) || 1
  const ok = window.__wembly.debugParty.kick('ukko', (dx / d) * 3.4, (dz / d) * 3.4)
  return { ok, target: { x: dx, z: dz } }
})
check(setup.ok === true, 'kick hook launched the Ukko ball through the physics loop')
const touched = await waitFor(s => dist(ballOf(s, 'garden-hippy'), setup.target) > 0.25, 15000)
check(touched !== null, `the struck ball rolls away (moved ${touched ? dist(ballOf(touched, 'garden-hippy'), setup.target).toFixed(2) : 0} m)`)
const contactLog = await page.evaluate(() => [...window.__wembly.eventLog])
check(contactLog.some(l => l.includes("ball touches") && l.includes('Ukko') && l.includes('Garden Hippy')), `event log reports the ball contact (log: ${JSON.stringify(contactLog.slice(-4))})`)
await waitSettled(() => true, 20000)
const afterContact = await snap()
check(afterContact.party.players.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)), 'ball positions stay finite after contact')

// --- 4. Balls Touching rule + extra shot ------------------------------------
state = await restart()
check(state !== null, 'restart for the touch-rule checks')
const armed = await page.evaluate(() => {
  const ok = window.__wembly.debugTouching.arm('rest-api', 1)
  return { ok, state: window.__wembly.debugState() }
})
check(armed.ok === true, 'active ball placed touching the REST-API ball with equal gates')
check(armed.state.touching.awaiting === false, 'touching alone does not prompt before the shot settles')
const found = await page.evaluate(() => window.__wembly.debugTouching.check())
state = await snap()
check(found === true && state.touching.awaiting === true, 'equal gates + contact raises the Balls Touching prompt')
check(state.touching.partnerId === 'rest-api' && state.touching.gates === 1, `prompt names the partner and gates (got ${state.touching.partnerId}, ${state.touching.gates})`)
check(JSON.stringify(state.touching.choices) === JSON.stringify(['Extra shot', 'Newton cradle']), 'prompt offers Extra shot and Newton cradle')
check((await status()) === 'BALLS TOUCHING', `status pill shows the rule (got ${await status()})`)
let eventLine = await page.locator('#event').innerText()
check(
  eventLine.includes('Equal-gate hit') && eventLine.includes('Extra shot') && eventLine.includes('Knockoff') && eventLine.includes('[1]') && eventLine.includes('[2]'),
  `event line explains the choice (got "${eventLine}")`,
)
await page.screenshot({ path: `${SHOTS}/touching-prompt.png` })

await page.keyboard.down('Space')
await page.waitForTimeout(250)
const refusedPill = await status()
await page.keyboard.up('Space')
check(refusedPill === 'BALLS TOUCHING', `shot is refused while the choice is pending (status=${refusedPill})`)
check((await snap()).touching.awaiting === true && (await snap()).turns === 0, 'refused shot changed nothing')

await page.keyboard.press('Digit1')
state = await waitFor(s => s.touching.awaiting === false)
check(state !== null, 'Digit1 resolves the prompt')
check(state.party.activePlayerId === 'generic', 'extra shot keeps the turn with Generic')
check((await status()) === 'AIMING', `play returns to AIMING after the extra shot (got ${await status()})`)
eventLine = await page.locator('#event').innerText()
check(eventLine.includes('takes the extra shot'), `event line confirms the extra shot (got "${eventLine}")`)
check(state.turns === 0, 'resolving the prompt does not count as a shot')

// --- 5. Newton's cradle, clean hit: the other ball is blasted ---------------
state = await snap()
check(await page.evaluate(() => window.__wembly.debugTouching.check()) === false, 'same gate cannot award a second contact bonus')
check(await page.evaluate(() => window.__wembly.debugTouching.arm('rest-api', 2) && window.__wembly.debugTouching.check()) === true, 'next gate reopens the contact bonus')
state = await snap()
const cleanTarget = ballOf(state, 'rest-api')
const cleanShooter = ballOf(state, 'generic')
const clean = await page.evaluate(() => window.__wembly.debugTouching.choose(1, { outcome: 0.01, medicine: 0.99 }))
check(clean === true, 'Newton cradle chosen with an injected clean-hit roll')
const cleanLog = await page.evaluate(() => [...window.__wembly.eventLog])
check(cleanLog.some(l => l.includes("NEWTON'S CRADLE") && l.includes('clean hit')), `event log reports the clean cradle strike (log: ${JSON.stringify(cleanLog.slice(-3))})`)
await page.screenshot({ path: `${SHOTS}/touching-clean.png` })
const cleanSettled = await waitSettled(s => s.party.activePlayerId === 'rest-api', 25000)
check(cleanSettled.sawPlay === true && cleanSettled.state !== null, 'blasted ball settles and the turn passes to REST-API')
ho = await handoffInfo()
check(ho.visible === true && ho.title === 'REST-API', 'pass-the-device prompt also shows after the turn changes')
await page.keyboard.press('Enter')
await page.waitForTimeout(100)
check((await handoffInfo()).visible === false && (await status()) === 'AIMING', 'Enter closes the prompt after the turn changes')
state = await snap()
const blasted = ballOf(state, 'rest-api')
const blastDistance = dist(blasted, cleanTarget)
check(blastDistance > 0.5, `clean hit blasted the other ball down the field (moved ${blastDistance.toFixed(2)} m)`)
check(dist(ballOf(state, 'generic'), cleanShooter) < 0.01, 'clean hit leaves the shooter ball where it was snapped')
check(Number.isFinite(blasted.x) && Number.isFinite(blasted.z), 'positions finite after the blast')
check(ballOf(state, 'generic').sitOut === 0, 'clean hit does not cost the shooter a turn')
check(state.turns === 0, 'cradle strike does not count as a shot')
await waitSettled(() => true, 5000)

// --- 6. Newton's cradle, foot hit: pain + urgent medicating ------------------
state = await restart()
check(state !== null, 'restart for the foot-hit check')
await page.evaluate(() => window.__wembly.debugTouching.arm('crazyjew666', 0))
check(await page.evaluate(() => window.__wembly.debugTouching.check()) === false, 'no contact bonus before the first gate')
check(await page.evaluate(() => window.__wembly.debugTouching.arm('crazyjew666', 1) && window.__wembly.debugTouching.check()) === true, 'contact bonus available after gate 1')
const otherBefore = ballOf(await snap(), 'crazyjew666')
await page.evaluate(() => {
  window.__wembly.eventLog.length = 0
})
const foot = await page.evaluate(() => window.__wembly.debugTouching.choose(1, { outcome: 0.9, medicine: 0.1 }))
check(foot === true, 'Newton cradle chosen with an injected foot-hit + medicating roll')
const footLog = await page.evaluate(() => [...window.__wembly.eventLog])
check(footLog.some(l => l.includes('OUCH') && l.includes('own foot')), `event log reports the foot hit (log: ${JSON.stringify(footLog.slice(-3))})`)
check(footLog.some(l => l.includes('misses the next turn for urgent medicating')), 'event log reports the urgent medicating sit-out')
await page.screenshot({ path: `${SHOTS}/touching-foot.png` })
const footSettled = await waitSettled(s => s.party.activePlayerId === 'rest-api', 30000)
check(footSettled.sawPlay === true && footSettled.state !== null, 'dribbled own ball settles and the turn passes to REST-API')
await dismissHandoff()
state = await snap()
const otherAfter = ballOf(state, 'crazyjew666')
check(dist(otherAfter, otherBefore) < 0.01, `foot hit left the other ball untouched (moved ${dist(otherAfter, otherBefore).toFixed(3)} m)`)
check(ballOf(state, 'generic').sitOut === 1, 'foot hit puts the shooter on a one-turn medicating sit-out')
rows = await scoreRows()
check(rows.find(r => r.id === 'generic')?.medicating === 'true', 'scoreboard marks the medicating sit-out')
check(rows.find(r => r.id === 'generic')?.text.includes('MEDICATING'), 'scoreboard shows MEDICATING next to the player')
check(rows.find(r => r.id === 'generic')?.turn === 'false', 'medicating player is not marked for the current turn')
check(state.party.players.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)), 'positions finite after the foot hit')

// The rotation really skips the medicating player: give the turn to the last
// roster player, let that turn end, and Generic's turn is passed over.
const handed = await page.evaluate(() => window.__wembly.debugParty.setActive('garden-hippy'))
check(handed === true, 'turn handed to the last roster player to test the rotation wrap')
const turnsBefore = (await snap()).turns
await quickShot()
const wrapped = await waitSettled(s => s.turns === turnsBefore + 1 && s.party.activePlayerId === 'rest-api', 30000)
check(wrapped.sawPlay === true && wrapped.state !== null, 'rotation wraps past the medicating player to REST-API')
state = await snap()
const wrapLog = await page.evaluate(() => [...window.__wembly.eventLog])
check(wrapLog.some(l => l.includes('Generic Croquet Player misses the turn for urgent medicating')), 'event log says Generic misses the turn for urgent medicating')
check(ballOf(state, 'generic').sitOut === 0, 'the sit-out is spent when the turn is skipped')
check(state.party.activePlayerId === 'rest-api', `Generic is skipped, REST-API is next (got ${state.party.activePlayerId})`)
rows = await scoreRows()
check(rows.find(r => r.id === 'generic')?.medicating === 'false' && !rows.find(r => r.id === 'generic')?.text.includes('MEDICATING'), 'scoreboard clears the medicating tag when the sit-out is spent')
check(rows.filter(r => r.turn === 'true').length === 1 && rows.find(r => r.turn === 'true')?.id === 'rest-api', 'scoreboard marks REST-API for the new turn')

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
