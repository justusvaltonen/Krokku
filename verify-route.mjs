/**
 * Route-validation smoke (B6/B9): boots the production bundle in ?mode=editor
 * and verifies through the real UI:
 *   1. default course shows ROUTE OPEN, Test Play navigates away
 *   2. injecting a sealing wall flips the card to ROUTE BLOCKED with labels
 *   3. TEST PLAY button is refused while blocked (stays in editor, logs why)
 *   4. removing the wall restores ROUTE OPEN and Test Play launches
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

await page.goto(`${BASE}/?mode=editor`, { waitUntil: 'networkidle' })
await page.waitForSelector('#ed-route', { timeout: 15000 })

// --- 1. default course: OPEN ---------------------------------------------
let card = await page.locator('#ed-route').evaluate(el => ({ cls: el.className, text: el.innerText }))
check(card.cls.includes('open'), `default course card is open (got "${card.cls}")`)
check(card.text.includes('ROUTE OPEN'), `default course shows ROUTE OPEN (got "${card.text.trim()}")`)
await page.screenshot({ path: `${SHOTS}/route-open.png` })

// --- 2. inject a sealing wall through the editor's own apply() -------------
const wallInfo = await page.evaluate(() => {
  const editor = window.__wemblyEditor
  if (!editor) return { error: 'no editor handle' }
  const doc = editor.state.doc
  const W = doc.bounds.width
  const D = doc.bounds.depth
  const start = { x: (0.12 - 0.5) * W, z: (0.86 - 0.5) * D }
  const finish = { x: (0.88 - 0.5) * W, z: (0.14 - 0.5) * D }
  const others = doc.objects
    .filter(o => o.type === 'gate')
    .map(o => ({ x: (o.transform.x - 0.5) * W, z: (o.transform.z - 0.5) * D }))
    .concat([finish])
  const toNorm = (x, z) => ({ x: x / W + 0.5, z: z / D + 0.5 })

  const make = (id, wx, wz) => {
    const n = toNorm(wx, wz)
    return {
      id,
      type: 'big-tree',
      label: `Wall ${id}`,
      locked: false,
      transform: { x: n.x, y: 0, z: n.z, rotationY: 0, scale: 1 },
      properties: { fixed: true, immovable: true, collision: 'solid' },
    }
  }

  const wall = []
  let axis = null
  const maxOtherZ = Math.max(...others.map(p => p.z))
  const minOtherX = Math.min(...others.map(p => p.x))
  if (maxOtherZ < start.z) {
    // Horizontal wall between START and every other waypoint, full width.
    const wz = (start.z + maxOtherZ) / 2
    for (let k = 0; k <= Math.ceil(W / 3); k += 1) wall.push(make(`h${k}`, -W / 2 + k * 3, wz))
    axis = 'z'
  } else if (minOtherX > start.x) {
    const wx = (start.x + minOtherX) / 2
    for (let k = 0; k <= Math.ceil(D / 3); k += 1) wall.push(make(`v${k}`, wx, -D / 2 + k * 3))
    axis = 'x'
  }
  if (!axis) return { error: 'no sealing axis available' }

  editor.apply(s => ({ ...s, doc: { ...s.doc, objects: [...s.doc.objects, ...wall] } }))
  return { axis, count: wall.length, objects: editor.state.doc.objects.length }
})
check(!wallInfo.error, `wall injected via editor apply (${JSON.stringify(wallInfo)})`)

// --- 3. card flips to BLOCKED ---------------------------------------------
await page.waitForFunction(() => document.querySelector('#ed-route')?.classList.contains('blocked'), null, {
  timeout: 5000,
})
card = await page.locator('#ed-route').evaluate(el => ({ cls: el.className, text: el.innerText }))
check(card.text.includes('ROUTE BLOCKED'), `blocked card shows ROUTE BLOCKED (got "${card.text.trim()}"`) 
check(/Wall h\d+|Wall v\d+|Crate|Tree|Rock/.test(card.text), 'blocked card names blocking objects')
await page.screenshot({ path: `${SHOTS}/route-blocked.png` })

// --- 4. TEST PLAY is refused while blocked --------------------------------
const searchBefore = await page.evaluate(() => window.location.search)
await page.click('[data-act="play"]')
await page.waitForTimeout(600)
const afterBlocked = await page.evaluate(() => ({
  search: window.location.search,
  log: document.querySelector('#ed-log')?.innerText ?? '',
}))
check(afterBlocked.search === searchBefore, `Test Play refused while blocked (stayed on "${afterBlocked.search}")`)
check(
  afterBlocked.log.includes('TEST PLAY BLOCKED'),
  `log explains the refusal (log: ${afterBlocked.log.split('\n')[0]})`,
)
check(
  await page.isVisible('[data-act="play"]'),
  'editing remains available (Test Play control still visible/usable)',
)

// --- 5. remove the wall → OPEN again --------------------------------------
await page.evaluate(() => {
  const editor = window.__wemblyEditor
  editor.apply(s => ({ ...s, doc: { ...s.doc, objects: s.doc.objects.filter(o => !/^Wall /.test(o.label)) } }))
})
await page.waitForFunction(() => document.querySelector('#ed-route')?.classList.contains('open'), null, {
  timeout: 5000,
})
card = await page.locator('#ed-route').evaluate(el => el.innerText)
check(card.includes('ROUTE OPEN'), `route revalidates to OPEN after deletion (${card.trim()})`)

// --- 6. Test Play now launches --------------------------------------------
await page.click('[data-act="play"]')
await page.waitForFunction(() => window.location.search.includes('mode=play'), null, { timeout: 8000 })
await startGame(page)
await page.waitForTimeout(1200) // let the game boot
const playState = await page.evaluate(() => ({
  search: window.location.search,
  hud: document.body.innerText.slice(0, 400),
}))
check(playState.search.includes('mode=play'), `Test Play navigates once the route is open (${playState.search})`)
check(/TURNS|GATE|WEMBLY/i.test(playState.hud), 'game boots with its HUD after Test Play')
await page.screenshot({ path: `${SHOTS}/route-play-launch.png` })

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)

await browser.close()
if (fails.length) {
  console.error(`\nverify-route: FAIL (${fails.length})`)
  process.exit(1)
}
console.log('\nverify-route: PASS')
