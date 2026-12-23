/**
 * Full-club turn presentation smoke (B5): boots the production bundle and
 * verifies through the real UI + the read-only game snapshot:
 *   1. HUD nameplate shows the active player's name/portrait in club colour
 *   2. active player's full club is out and colour-coded (grip/marker/accent)
 *   3. every non-active roster member waits with their club stowed
 *   4. charge winds the club up; the swing drives it through the ball,
 *      and the club stays visible through the whole motion
 * Zero console/page/HTTP errors required throughout.
 */
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const SHOTS = 'shots-verify'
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

await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForFunction(() => !!window.__wembly, null, { timeout: 15000 })
await startGame(page)

// --- 1. HUD nameplate ------------------------------------------------------
const plate = await page.evaluate(() => {
  const name = document.getElementById('player-name')
  const portrait = document.getElementById('portrait')
  const wrap = document.getElementById('nameplate')
  return {
    name: name?.textContent ?? null,
    portrait: portrait?.textContent ?? null,
    playerVar: wrap ? getComputedStyle(wrap).getPropertyValue('--player').trim() : null,
    nameColor: name ? getComputedStyle(name).color : null,
  }
})
check(plate.name === 'Generic Croquet Player', `nameplate shows active player name (got "${plate.name}")`)
check(plate.portrait === 'G', `nameplate portrait initial (got "${plate.portrait}")`)
check(plate.playerVar === '#4fa3d1', `nameplate --player accent is the club colour (got "${plate.playerVar}")`)
check(plate.nameColor === 'rgb(79, 163, 209)', `name text rendered in club colour (got ${plate.nameColor})`)
await page.screenshot({ path: `${SHOTS}/club-nameplate.png` })

// --- 2. active club out + colour-coded, others stowed ----------------------
const state = await page.evaluate(() => window.__wembly.debugState())
check(state.activePlayerId === 'generic', `active player is generic (got ${state.activePlayerId})`)
check(state.clubShown === true, 'active player club is shown')
const C = 0x4fa3d1
const hex = v => `0x${(v ?? 0).toString(16).padStart(6, '0')}`
check(state.clubColors?.grip === C, `grip carries identity colour (got ${hex(state.clubColors?.grip)})`)
check(state.clubColors?.marker === C, `head marker carries identity colour (got ${hex(state.clubColors?.marker)})`)
const accent = state.clubColors?.accent ?? 0
check(
  accent !== C && ((accent >> 16) & 0xff) < ((C >> 16) & 0xff),
  `shaft accent is a darker shade of the identity (got ${hex(accent)})`,
)
check(state.stowed.length === 5, `five non-active roster members wait (got ${state.stowed.length})`)
check(state.stowed.every(s => s.clubShown === false), 'all non-active clubs stowed')
check(
  state.stowed.map(s => s.playerId).join(',') === 'rest-api,crazyjew666,ukko,garden-hippy,mma-mike',
  `stowed ids match roster (got ${state.stowed.map(s => s.playerId).join(',')})`,
)
await page.screenshot({ path: `${SHOTS}/club-aim.png` })

// --- 3. charge: club winds up and stays out --------------------------------
await page.keyboard.down('Space')
await page.waitForTimeout(420)
const charging = await page.evaluate(() => ({
  rot: window.__wembly.character.userData.mallet.rotation.x,
  shown: window.__wembly.debugState().clubShown,
}))
check(charging.rot > 0.1, `club winds up while charging (rot=${charging.rot.toFixed(3)})`)
check(charging.shown === true, 'club stays out during charge')
await page.screenshot({ path: `${SHOTS}/club-charge.png` })

// --- 4. swing: drives through the ball, club never disappears --------------
// Record every animation frame from inside the page instead of sampling on an
// 80 ms grid: the downswing trough lasts less than one grid step, so an
// external poll can miss it under load (same race-avoidance as reading the
// eventLog in verify-styles). The assertion itself is unchanged.
await page.keyboard.up('Space')
const swing = await page.evaluate(
  () =>
    new Promise(resolve => {
      const samples = []
      const start = performance.now()
      const tick = () => {
        samples.push({
          rot: window.__wembly.character.userData.mallet.rotation.x,
          shown: window.__wembly.debugState().clubShown,
        })
        if (samples.length < 120 && performance.now() - start < 1200) requestAnimationFrame(tick)
        else resolve(samples)
      }
      requestAnimationFrame(tick)
    }),
)
check(swing.some(s => s.rot < -0.2), `club drives through the ball on the swing (${swing.length} frames, min rot ${Math.min(...swing.map(s => s.rot)).toFixed(2)})`)
check(swing.every(s => s.shown), 'club stays visible through the whole swing')
const inPlay = await page.evaluate(() => document.getElementById('status')?.textContent)
check(inPlay === 'BALL IN PLAY' || inPlay === 'AIMING', `shot launched (status=${inPlay})`)

// --- 5. after settle: club still out, roster still stowed ------------------
await page.waitForFunction(() => document.getElementById('status')?.textContent === 'AIMING', null, { timeout: 25000 })
const settled = await page.evaluate(() => window.__wembly.debugState())
check(settled.clubShown === true, 'club still out after the shot settles')
check(settled.stowed.every(s => s.clubShown === false), 'roster clubs remain stowed after the shot')
await page.screenshot({ path: `${SHOTS}/club-settled.png` })

// --- 6. orbit camera toward the waiting roster for a visual check ----------
await page.evaluate(() => {
  for (let i = 0; i < 6; i += 1) window.__wembly.rig.orbit(0.6, 0)
})
await page.waitForTimeout(250)
await page.screenshot({ path: `${SHOTS}/club-roster.png` })

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
await browser.close()
process.exit(fails.length === 0 ? 0 : 1)
