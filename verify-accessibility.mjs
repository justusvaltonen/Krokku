/**
 * Accessibility smoke (F10): boots the production bundle with the wrestling
 * fixture course (Big Tree present) and verifies through the real UI + the
 * read-only game snapshot:
 *   1. title screen switches: PLAYER COLOURS (standard / colour-blind safe)
 *      and MOTION (full / reduced)
 *   2. colour-blind palette reaches every party view: balls, scoreboard rows,
 *      nameplates, handoff prompt and the active club
 *   3. both switches persist across a reload and can be turned off again
 *   4. reduced motion holds the wrestling stage on its first frame and keeps
 *      the player camera still (no stage camera move); full motion plays the
 *      show and moves the camera
 *   5. the standard palette returns when the switch is off
 *   6. CHANGE KEYS panel: reserved keys are rejected, a new strike key works
 *      for a real shot while the old key does nothing, a taken key swaps,
 *      remaps persist across a reload and RESET KEYS restores the defaults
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
const waitMenu = () =>
  page.waitForFunction(
    () => !!window.__wembly && !document.getElementById('main-menu')?.classList.contains('hidden'),
    null,
    { timeout: 15000 },
  )
const waitState = async (pred, timeout = 15000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const s = await snap()
    if (pred(s)) return s
    await page.waitForTimeout(120)
  }
  return null
}
const cssVar = (selector, name = '--player') =>
  page.$eval(selector, (el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name)
const scoreRowColour = playerId => cssVar(`#scoreboard .score-row[data-player-id="${playerId}"]`)
const handoff = () =>
  page.evaluate(() => {
    const el = document.getElementById('handoff')
    return {
      visible: !el.classList.contains('hidden'),
      title: document.getElementById('handoff-name').textContent.trim(),
      colour: getComputedStyle(el).getPropertyValue('--player').trim(),
    }
  })
const trigger = () =>
  page.evaluate(() => window.__wembly.debugWrestling.attempt('watering', true, [0.1, 0.1, 0.9, 0.9]))
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

// --- 0. fixture course + title screen switches ------------------------------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate(json => sessionStorage.setItem('wembly.editor.draft', json), JSON.stringify(fixture))
await page.goto(`${BASE}/?mode=play`, { waitUntil: 'networkidle' })
await waitMenu()

const coloursBtn = page.locator('#menu-colours')
const motionBtn = page.locator('#menu-motion')
check((await coloursBtn.innerText()).trim() === 'PLAYER COLOURS: STANDARD', 'title screen colour switch starts at STANDARD')
check((await coloursBtn.getAttribute('aria-pressed')) === 'false', 'colour switch aria-pressed is false by default')
check((await motionBtn.innerText()).trim() === 'MOTION: FULL', 'title screen motion switch starts at FULL')
check((await motionBtn.getAttribute('aria-pressed')) === 'false', 'motion switch aria-pressed is false by default')

// --- 0b. key remapping panel: bind strike to F, reserved key rejected ------
const keyBtn = action => page.locator(`#keybind-list .keybind-btn[data-action="${action}"]`)
await page.click('#menu-keys')
await page.waitForSelector('#keybind-modal:not(.hidden)')
check((await page.locator('#keybind-list .keybind-row').count()) === 10, 'key panel lists ten remappable controls')
check((await keyBtn('strike').innerText()).trim() === 'SPACE', 'strike starts on SPACE')
await keyBtn('strike').click()
check((await keyBtn('strike').innerText()).trim() === 'PRESS A KEY…', 'clicking a control waits for a key press')
await page.keyboard.press('r')
check((await page.locator('#keybind-msg').innerText()).includes('reserved'), 'reserved key R is rejected')
check((await keyBtn('strike').innerText()).trim() === 'SPACE', 'strike stays on SPACE after a reserved key')
await keyBtn('strike').click()
await page.keyboard.press('f')
check((await keyBtn('strike').innerText()).trim() === 'F', 'strike is rebound to F')
check((await page.locator('#keybind-msg').innerText()).includes('Hold to strike is now F'), 'key panel confirms the new strike key')
const strikeState = await snap()
check(strikeState.keymap.strike === 'KeyF', 'game snapshot reports strike on KeyF')
await keyBtn('aim-left').click()
await page.keyboard.press('d')
check((await keyBtn('aim-left').innerText()).trim() === 'D' && (await keyBtn('aim-right').innerText()).trim() === 'A', 'binding a taken key swaps the two controls')
await keyBtn('aim-left').click()
await page.keyboard.press('a')
check((await keyBtn('aim-left').innerText()).trim() === 'A' && (await keyBtn('aim-right').innerText()).trim() === 'D', 'swapping back restores aim left A and aim right D')
await page.click('#keybind-close')
check(await page.locator('#keybind-modal').evaluate(el => el.classList.contains('hidden')), 'key panel closes')

await coloursBtn.click()
await motionBtn.click()
await page.waitForTimeout(120)
check((await coloursBtn.innerText()).trim() === 'PLAYER COLOURS: COLOUR-BLIND SAFE', 'colour switch shows COLOUR-BLIND SAFE')
check((await coloursBtn.getAttribute('aria-pressed')) === 'true', 'colour switch aria-pressed is true when on')
check((await motionBtn.innerText()).trim() === 'MOTION: REDUCED', 'motion switch shows REDUCED')
check((await motionBtn.getAttribute('aria-pressed')) === 'true', 'motion switch aria-pressed is true when on')
let state = await snap()
check(
  state.accessibility.colourBlind === true && state.accessibility.reducedMotion === true && state.accessibility.colourMode === 'colour-blind',
  `game snapshot reports both switches on (${JSON.stringify(state.accessibility)})`,
)

// --- 1. colour-blind palette in every party view -----------------------------
await page.click('#menu-party')
await page.waitForTimeout(150)
await startGame(page)
await page.waitForTimeout(200)
state = await snap()
check(state.party.size === 2, `two-player party chosen on the title screen (got ${state.party.size})`)
const generic = state.party.players.find(p => p.playerId === 'generic')
const rest = state.party.players.find(p => p.playerId === 'rest-api')
check(generic?.color === 0x56b4e9 && generic?.cssColor === '#56b4e9', `Generic ball uses the colour-blind blue (${generic?.cssColor})`)
check(rest?.color === 0xcc79a7 && rest?.cssColor === '#cc79a7', `REST-API ball uses the colour-blind purple (${rest?.cssColor})`)
check(state.party.players.every(p => p.color !== 0x4fa3d1 && p.color !== 0xa184e0), 'no party ball keeps its standard colour')
check((await cssVar('#nameplate')) === '#56b4e9', `nameplate follows the colour-blind colour (${await cssVar('#nameplate')})`)
check((await cssVar('#style-preview')) === '#56b4e9', 'the hitting-style preview follows the colour-blind colour')
check((await cssVar('#scoreboard .score-row[data-player-id="generic"]')) === '#56b4e9', 'scoreboard row for Generic shows the colour-blind colour')
check((await cssVar('#scoreboard .score-row[data-player-id="rest-api"]')) === '#cc79a7', 'scoreboard row for REST-API shows the colour-blind colour')
let ho = await handoff()
check(ho.visible === true, 'pass-the-device prompt shows after START')
check(ho.title === 'Generic Croquet Player' && ho.colour === '#56b4e9', `handoff prompt uses the colour-blind colour (${ho.colour})`)
check(state.clubColors?.grip === 0x56b4e9 && state.clubColors?.marker === 0x56b4e9, 'active club grip and marker use the colour-blind colour')
await page.screenshot({ path: `${SHOTS}/accessibility-colour-blind.png` })
await page.locator('#handoff-start').click()
await page.waitForTimeout(150)

await page.evaluate(() => window.__wembly.debugParty.setActive('rest-api'))
await page.waitForTimeout(150)
state = await snap()
check((await page.locator('#player-name').innerText()).trim() === 'REST-API', 'nameplate names the new active player')
check((await cssVar('#nameplate')) === '#cc79a7', `nameplate follows REST-API's colour-blind colour (${await cssVar('#nameplate')})`)
check(state.clubColors?.grip === 0xcc79a7 && state.clubColors?.marker === 0xcc79a7, 'active club switches to the colour-blind colour of REST-API')

// --- 1b. remapped strike key takes a real shot; old key does nothing --------
const beforeTurns = (await snap()).turns
await page.keyboard.down('Space')
await page.waitForTimeout(200)
state = await snap()
check(state.charging === false, 'old SPACE key no longer charges a shot')
await page.keyboard.up('Space')
await page.waitForTimeout(100)
check((await snap()).turns === beforeTurns, 'old SPACE key takes no shot')
await page.keyboard.down('f')
await page.waitForTimeout(250)
state = await snap()
check(state.charging === true && state.chargeSource === 'keyboard', 'new F key charges the shot')
check((await page.locator('#event').innerText()).includes('release F to strike'), 'shot hint names the new strike key')
await page.keyboard.up('f')
const shot = await waitState(s => s.turns > beforeTurns, 4000)
check(shot !== null, `new F key releases a real shot (turns ${beforeTurns} → ${shot?.turns})`)
// Restart the round: the shot proved the remapped key, and the balls and the
// camera are back at rest before the reduced-motion wrestling checks.
await page.keyboard.press('r')
await page.waitForSelector('#handoff:not(.hidden)', { timeout: 8000 })
await page.locator('#handoff-start').click()
await page.waitForFunction(
  () => {
    const c = window.__wembly.debugState().camera
    const prev = window.__cameraRest
    window.__cameraRest = c
    return !!prev && Math.hypot(c.x - prev.x, c.y - prev.y, c.z - prev.z) < 0.0005
  },
  null,
  { timeout: 8000 },
)

// --- 2. reduced motion: still camera + frozen wrestling stage ---------------
check((await trigger()) === true, 'forced wrestling event fires on the fixture course')
const shown = await waitState(s => s.wrestling !== null && s.spectacle?.visible === true)
check(shown !== null, 'wrestling stage becomes visible')
check(shown?.spectacle.cameraOn === true, 'raw stage-camera toggle stays on')
check(shown?.spectacle.cameraActive === false, 'reduced motion keeps the stage camera off (no camera move)')
const camBefore = shown.camera
await page.waitForTimeout(600)
state = await snap()
check(state.spectacle?.visible === true && state.spectacle.time === 0, `reduced motion freezes the show on frame 0 (time ${state.spectacle?.time})`)
check(dist(state.camera, camBefore) < 0.01, 'the player camera stays still while the show runs')
await page.screenshot({ path: `${SHOTS}/accessibility-reduced-motion.png` })

// --- 3. preferences persist across a reload ----------------------------------
await page.reload({ waitUntil: 'networkidle' })
await waitMenu()
check((await page.locator('#menu-colours').innerText()).trim() === 'PLAYER COLOURS: COLOUR-BLIND SAFE', 'colour mode persists after reload')
check((await page.locator('#menu-motion').innerText()).trim() === 'MOTION: REDUCED', 'reduced motion persists after reload')
state = await snap()
check(state.accessibility.colourBlind === true && state.accessibility.reducedMotion === true, 'reloaded game reports both switches on')
await page.click('#menu-keys')
await page.waitForSelector('#keybind-modal:not(.hidden)')
check((await keyBtn('strike').innerText()).trim() === 'F', 'remapped strike key persists after reload')
await page.click('#keybind-reset')
check((await keyBtn('strike').innerText()).trim() === 'SPACE', 'RESET KEYS restores SPACE')
state = await snap()
check(state.keymap.strike === 'Space' && state.keymap['aim-left'] === 'KeyA', 'snapshot reports default keys after reset')
await page.click('#keybind-close')

// --- 4. switch both off again: standard palette + full motion ----------------
await page.click('#menu-colours')
await page.click('#menu-motion')
await page.waitForTimeout(120)
check((await page.locator('#menu-colours').innerText()).trim() === 'PLAYER COLOURS: STANDARD', 'colour switch returns to STANDARD')
check((await page.locator('#menu-motion').innerText()).trim() === 'MOTION: FULL', 'motion switch returns to FULL')
await page.click('#menu-party')
await page.waitForTimeout(150)
await startGame(page)
await page.waitForTimeout(200)
state = await snap()
check(state.accessibility.colourBlind === false && state.accessibility.reducedMotion === false, 'game snapshot reports both switches off')
const stdGeneric = state.party.players.find(p => p.playerId === 'generic')
const stdRest = state.party.players.find(p => p.playerId === 'rest-api')
check(stdGeneric?.cssColor === '#4fa3d1' && stdRest?.cssColor === '#a184e0', 'standard ball colours are back')
check((await cssVar('#nameplate')) === '#4fa3d1', 'nameplate is back to the standard colour')
ho = await handoff()
check(ho.visible === true && ho.colour === '#4fa3d1', `handoff prompt is back to the standard colour (${ho.colour})`)
check((await scoreRowColour('generic')) === '#4fa3d1' && (await scoreRowColour('rest-api')) === '#a184e0', 'scoreboard rows are back to the standard colours')
check(state.clubColors?.grip === 0x4fa3d1 && state.clubColors?.marker === 0x4fa3d1, 'active club is back to the standard colour')
await page.locator('#handoff-start').click()
await page.waitForTimeout(100)

// Full motion: the show plays and the camera moves to the stage.
check((await trigger()) === true, 'forced wrestling event fires with full motion')
const playing = await waitState(s => s.wrestling !== null && s.spectacle?.visible === true)
check(playing?.spectacle.cameraActive === true, 'full motion turns the stage camera on')
const fullCamBefore = playing.camera
await page.waitForTimeout(900)
state = await snap()
check(state.spectacle?.visible === true && state.spectacle.time > 0.1, `full motion plays the show (time ${state.spectacle?.time.toFixed(2)})`)
check(dist(state.camera, fullCamBefore) > 0.05, 'full motion moves the camera toward the stage')

// --- 5. off state persists too ------------------------------------------------
await page.reload({ waitUntil: 'networkidle' })
await waitMenu()
check((await page.locator('#menu-colours').innerText()).trim() === 'PLAYER COLOURS: STANDARD', 'STANDARD persists after reload')
check((await page.locator('#menu-motion').innerText()).trim() === 'MOTION: FULL', 'FULL persists after reload')

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
