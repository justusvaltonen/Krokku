/**
 * Chairs + clubs against the **rebuilt editor build** (BACKLOG P2: "verify
 * chairs, clubs, and store against the rebuilt editor build once P0 lands" —
 * the store half stays deferred per P2.5, menus are a non-priority).
 *
 * Boots ?mode=editor on the production bundle and verifies the whole editor →
 * Test Play → game → back-to-editor loop through the real UI:
 *   1. editor: a chair placed through the real palette pointer path lands in
 *      the doc (grid-snapped), the bundled chairs survive, ROUTE stays OPEN
 *   2. Test Play boots the draft: every chair becomes a runtime obstacle with
 *      the right radius; club presentation holds in the draft-built game
 *      (nameplate colours, active club out, non-active roster stowed)
 *   3. a real charged shot at the target chair: CHAIR MOVED, exactly one
 *      ~0.2 m nudge, moved flag set, no NaN — every other chair untouched
 *   4. a second real shot at the moved chair: CHAIR BANK, zero movement
 *   5. BACK TO EDITOR restores the draft round-trip (target transform intact)
 * Zero console/page/HTTP errors required throughout.
 *
 * Like the other smokes, the aim bearing and starting power are set through
 * the game's debug handle so the *shot* itself (charge → swing → contact →
 * collision → settle) runs the real player path deterministically.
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

const obstacles = () =>
  page.evaluate(() =>
    window.__wembly.obstacles.map(o => ({
      id: o.id,
      kind: o.kind,
      moved: o.moved,
      radius: o.radius,
      x: o.mesh.position.x,
      z: o.mesh.position.z,
    })),
  )
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

// Charge → release → wait for the shot to settle. "Settled" = the status pill
// left the in-flight states (no big-tree in this draft, so no wrestling can
// hijack the pill — deterministic).
async function takeShot(holdMs) {
  await page.keyboard.down('Space')
  await page.waitForTimeout(holdMs)
  await page.keyboard.up('Space')
  let sawPlay = false
  let settled = false
  for (let i = 0; i < 60 && !settled; i += 1) {
    await page.waitForTimeout(300)
    const pill = (await page.locator('#status').innerText()).trim()
    if (pill === 'BALL IN PLAY' || pill === 'STRIKE') sawPlay = true
    if (sawPlay && pill !== 'BALL IN PLAY' && pill !== 'STRIKE' && pill !== 'CHARGING') settled = true
  }
  return { sawPlay, settled }
}

// --- 1. editor: chair via the real palette pointer path --------------------
await page.goto(`${BASE}/?mode=editor`, { waitUntil: 'networkidle' })
await page.waitForSelector('.ed-palette', { timeout: 30000 })
await page.waitForFunction(() => !!window.__wemblyEditor, null, { timeout: 15000 })

const palette = await page.$$eval('.ed-item', els => els.map(e => e.dataset.arm))
check(palette.includes('chair'), `palette offers the chair type (got ${JSON.stringify(palette)})`)

const bundled = await page.evaluate(() =>
  window.__wemblyEditor.state.doc.objects.filter(o => o.type === 'chair').map(o => o.id),
)
check(bundled.length >= 1, `bundled course ships chairs (got ${JSON.stringify(bundled)})`)

const placed = await page.evaluate(() => {
  const canvas = document.querySelector('canvas')
  window.__wemblyEditor.arm('chair')
  const at = { bubbles: true, clientX: 1000, clientY: 620, button: 0, pointerId: 7 }
  canvas.dispatchEvent(new PointerEvent('pointerdown', { ...at }))
  canvas.dispatchEvent(new PointerEvent('pointerup', { ...at }))
  const doc = window.__wemblyEditor.state.doc
  const chair = doc.objects.filter(o => o.type === 'chair').at(-1)
  const W = doc.bounds.width
  const D = doc.bounds.depth
  return {
    count: doc.objects.filter(o => o.type === 'chair').length,
    id: chair?.id,
    wx: chair ? (chair.transform.x - 0.5) * W : null,
    wz: chair ? (chair.transform.z - 0.5) * D : null,
    limitX: W / 2 - 5,
    limitZ: D / 2 - 5,
  }
})
check(placed.count === bundled.length + 1, `pointer placement added exactly one chair (got ${placed.count})`)
const isSnapped = v => Math.abs(v / 4 - Math.round(v / 4)) < 1e-6
const snapped =
  placed.wx !== null &&
  (isSnapped(placed.wx) || Math.abs(Math.abs(placed.wx) - placed.limitX) < 1e-6) &&
  (isSnapped(placed.wz) || Math.abs(Math.abs(placed.wz) - placed.limitZ) < 1e-6)
check(snapped, `placed chair is grid-snapped (world ${placed.wx?.toFixed(2)}, ${placed.wz?.toFixed(2)})`)

// Relocate the pointer-placed chair off the shot line (drag-equivalent, keeps
// it in the doc) and inject the deterministic target chair 4 m from START
// along the game's initial aim (0.35 rad), oversized (scale 1.4) so terrain
// drift can't turn this into a physics flake.
const target = await page.evaluate(() => {
  const editor = window.__wemblyEditor
  const doc = editor.state.doc
  const W = doc.bounds.width
  const D = doc.bounds.depth
  const pointerChair = doc.objects.filter(o => o.type === 'chair').at(-1)
  const start = { x: (0.12 - 0.5) * W, z: (0.86 - 0.5) * D }
  const dir = { x: Math.sin(0.35), z: Math.cos(0.35) }
  const wx = start.x + dir.x * 4
  const wz = start.z + dir.z * 4
  const safe = { x: (20 / W) + 0.5, z: (20 / D) + 0.5 }
  editor.apply(s => ({
    ...s,
    doc: {
      ...s.doc,
      objects: s.doc.objects.map(o =>
        o.id === pointerChair.id
          ? { ...o, transform: { ...o.transform, x: safe.x, z: safe.z } }
          : o,
      ).concat([
        {
          id: 'chair-test',
          type: 'chair',
          label: 'Chair TEST',
          locked: false,
          transform: { x: wx / W + 0.5, y: 0, z: wz / D + 0.5, rotationY: 0, scale: 1.4 },
          properties: { collision: 'stable-once-hit', movement: 'one-valid-hit' },
        },
      ]),
    },
  }))
  const after = editor.state.doc.objects.find(o => o.id === 'chair-test')
  return {
    pointerChairId: pointerChair.id,
    norm: { x: after.transform.x, z: after.transform.z },
    scale: after.transform.scale,
  }
})
const chairsBefore = await page.evaluate(() =>
  window.__wemblyEditor.state.doc.objects.filter(o => o.type === 'chair').map(o => ({
    id: o.id,
    x: o.transform.x,
    z: o.transform.z,
  })),
)
check(
  chairsBefore.some(o => o.id === 'chair-test' && o.x === target.norm.x && o.z === target.norm.z),
  'target chair injected at the computed spot on the aim line',
)
await page.waitForFunction(() => document.querySelector('#ed-route')?.classList.contains('open'), null, {
  timeout: 5000,
})
check(true, 'ROUTE stays OPEN with the extra chairs (single chairs cannot seal the field)')
await page.screenshot({ path: `${SHOTS}/chairs-clubs-editor.png` })

// --- 2. Test Play boots the draft -------------------------------------------
await Promise.all([
  page.waitForURL('**?mode=play', { timeout: 30000 }),
  page.click('[data-act="play"]'),
])
await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30000 })
await startGame(page)
await page.waitForTimeout(1200)

const runtime = await obstacles()
const runtimeChairs = runtime.filter(o => o.kind === 'chair')
check(
  runtimeChairs.length === chairsBefore.length,
  `every draft chair became a runtime obstacle (${runtimeChairs.length} chairs of ${runtime.length} obstacles)`,
)
const target0 = runtime.find(o => o.id === 'chair-test')
check(Boolean(target0), 'target chair exists as a runtime obstacle')
check(
  target0 !== undefined && Math.abs(target0.radius - 0.95 * target.scale) < 1e-6,
  `target chair carries its scaled collision radius (got ${target0?.radius}, want ${0.95 * target.scale})`,
)
const ballStart = await page.evaluate(() => {
  const b = window.__wembly.ball.position
  return { x: b.x, z: b.z }
})
check(dist(target0, ballStart) < 5, `target chair sits ~4 m from the ball (got ${dist(target0, ballStart).toFixed(2)} m)`)

// Club presentation (B5) inside the *draft-built* game.
const plate = await page.evaluate(() => ({
  name: document.getElementById('player-name')?.textContent,
  portrait: document.getElementById('portrait')?.textContent,
  playerVar: getComputedStyle(document.getElementById('nameplate')).getPropertyValue('--player').trim(),
}))
check(plate.name === 'Generic Croquet Player', `nameplate shows the active player (got "${plate.name}")`)
check(plate.portrait === 'G', `nameplate portrait initial (got "${plate.portrait}")`)
check(plate.playerVar === '#4fa3d1', `nameplate carries the club colour (got "${plate.playerVar}")`)
const state0 = await page.evaluate(() => window.__wembly.debugState())
check(state0.clubShown === true, 'active club is out in the draft-built game')
check(state0.clubColors?.grip === 0x4fa3d1 && state0.clubColors?.marker === 0x4fa3d1, 'club grip + head marker carry the identity colour')
check(
  state0.clubColors?.accent !== 0x4fa3d1 && ((state0.clubColors.accent >> 16) & 0xff) < ((0x4fa3d1 >> 16) & 0xff),
  'shaft accent is a darker shade of the identity colour',
)
check(state0.stowed.length === 5 && state0.stowed.every(s => s.clubShown === false), 'all non-active roster clubs stowed')
await page.screenshot({ path: `${SHOTS}/chairs-clubs-play.png` })

// --- 3. real shot 1: chair moves exactly once -------------------------------
const aim = await page.evaluate(({ cx, cz }) => {
  const g = window.__wembly
  const b = g.ball.position
  g.angle = Math.atan2(cx - b.x, cz - b.z)
  g.power = 0.05
  return { angle: g.angle, bx: b.x, bz: b.z }
}, { cx: target0.x, cz: target0.z })
await page.waitForTimeout(150)
const hudAngle = await page.evaluate(() => document.getElementById('angle')?.textContent)
check(hudAngle === `${Math.round((aim.angle * 180) / Math.PI)}°`, `HUD aim follows the target bearing (got ${hudAngle})`)

const windup = await (async () => {
  await page.keyboard.down('Space')
  await page.waitForTimeout(350)
  const w = await page.evaluate(() => ({
    rot: window.__wembly.character.userData.mallet.rotation.x,
    shown: window.__wembly.debugState().clubShown,
  }))
  await page.waitForTimeout(650)
  await page.keyboard.up('Space')
  return w
})()
check(windup.rot > 0.1, `club winds up during the charge (rot=${windup.rot.toFixed(3)})`)
check(windup.shown === true, 'club stays out during the charge')

let shot1 = { sawPlay: false, settled: false }
{
  // takeShot already released above; poll for this shot's settle instead.
  let sawPlay = false
  let settled = false
  for (let i = 0; i < 60 && !settled; i += 1) {
    await page.waitForTimeout(300)
    const pill = (await page.locator('#status').innerText()).trim()
    if (pill === 'BALL IN PLAY' || pill === 'STRIKE') sawPlay = true
    if (sawPlay && pill !== 'BALL IN PLAY' && pill !== 'STRIKE' && pill !== 'CHARGING') settled = true
  }
  shot1 = { sawPlay, settled }
}
check(shot1.sawPlay, 'shot 1 was actually struck (BALL IN PLAY observed)')
check(shot1.settled, 'shot 1 settles')

const after1 = await obstacles()
const log1 = await page.evaluate(() => [...window.__wembly.eventLog])
const t1 = after1.find(o => o.id === 'chair-test')
check(log1.some(l => l.includes('CHAIR MOVED')), `event line reports CHAIR MOVED (log head: ${JSON.stringify(log1.slice(0, 5))})`)
check(t1.moved === true, 'target chair carries the moved flag after its one valid hit')
const nudge1 = dist(t1, target0)
check(nudge1 > 0.05 && nudge1 < 0.5, `chair nudged once, ~0.2 m along the contact normal (got ${nudge1.toFixed(3)} m)`)
const ball1 = await page.evaluate(() => {
  const b = window.__wembly.ball.position
  return { x: b.x, z: b.z }
})
check(dist(target0, ball1) > 0.3, 'ball actually travelled to the chair')
check(Number.isFinite(t1.x) && Number.isFinite(t1.z) && Number.isFinite(ball1.x) && Number.isFinite(ball1.z), 'chair + ball positions are finite (no NaN)')
const othersUnmoved = after1.every(o => o.id === 'chair-test' || !runtime.find(r => r.id === o.id) || (o.x === runtime.find(r => r.id === o.id).x && o.z === runtime.find(r => r.id === o.id).z))
check(othersUnmoved, 'every other chair stayed exactly where it was')
await page.screenshot({ path: `${SHOTS}/chairs-clubs-chair-moved.png` })

// --- 4. real shot 2: the chair banks, never moves again ---------------------
const aim2 = await page.evaluate(({ cx, cz }) => {
  const g = window.__wembly
  const b = g.ball.position
  g.angle = Math.atan2(cx - b.x, cz - b.z)
  g.power = 0.05
  return { dist: Math.hypot(cx - b.x, cz - b.z) }
}, { cx: t1.x, cz: t1.z })
const hold2 = Math.max(280, Math.min(1250, ((Math.min(Math.max((aim2.dist + 1.5) / 8.5, 0.3), 0.85) - 0.05) * 1.6 * 1000)))
await page.evaluate(() => {
  window.__wembly.eventLog.length = 0
})
const shot2 = await takeShot(Math.round(hold2))
check(shot2.sawPlay, 'shot 2 was actually struck (BALL IN PLAY observed)')
check(shot2.settled, 'shot 2 settles')

const after2 = await obstacles()
const log2 = await page.evaluate(() => [...window.__wembly.eventLog])
const t2 = after2.find(o => o.id === 'chair-test')
check(log2.some(l => l.includes('CHAIR BANK')), `event line reports CHAIR BANK on the second contact (log head: ${JSON.stringify(log2.slice(0, 5))})`)
check(!log2.some(l => l.includes('CHAIR MOVED')), 'no second CHAIR MOVED — the one-nudge contract holds')
check(dist(t2, t1) < 1e-9, `chair position unchanged by contact 2 (moved ${dist(t2, t1)} m)`)
check(t2.moved === true, 'moved flag persists through the bank')
check(Number.isFinite(t2.x) && Number.isFinite(t2.z), 'chair position still finite after contact 2')
const state2 = await page.evaluate(() => window.__wembly.debugState())
check(state2.clubShown === true, 'club still out after the second shot')
check(state2.stowed.every(s => s.clubShown === false), 'roster clubs remain stowed')
await page.screenshot({ path: `${SHOTS}/chairs-clubs-chair-banked.png` })

// --- 5. BACK TO EDITOR restores the draft round-trip ------------------------
await page.evaluate(() => {
  window.location.search = '?mode=editor'
})
await page.waitForFunction(() => !!window.__wemblyEditor, null, { timeout: 30000 })
const restored = await page.evaluate(() => ({
  chairs: window.__wemblyEditor.state.doc.objects
    .filter(o => o.type === 'chair')
    .map(o => ({ id: o.id, x: o.transform.x, z: o.transform.z })),
}))
const targetBack = restored.chairs.find(o => o.id === 'chair-test')
check(
  restored.chairs.length === chairsBefore.length,
  `editor draft retains every chair after the round trip (got ${restored.chairs.length}, want ${chairsBefore.length})`,
)
check(
  targetBack !== undefined && targetBack.x === target.norm.x && targetBack.z === target.norm.z,
  'target chair transform survives export → play → load unchanged (play-time nudge never leaks into the draft)',
)
await page.screenshot({ path: `${SHOTS}/chairs-clubs-back-editor.png` })

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)

await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
