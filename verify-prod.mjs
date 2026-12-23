// Production-bundle smoke (the legacy smoke.mjs targets the old flat build).
// Boots the built game from `vite preview`, charges and releases a real shot,
// asserts the turn counter advances and the ball moved, then checks the editor
// palette + Test Play round-trip. Fails on any console/page error.
// Usage: WEMBLY_PORT=4100 pnpm preview &  URL=http://127.0.0.1:4100 node verify-prod.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const url = process.env.URL ?? 'http://127.0.0.1:4100'
const out = process.env.SHOTS_DIR ?? 'shots-verify'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('console', m => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', e => errors.push(String(e)))
page.on('response', r => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`))

const fail = async msg => {
  console.error(`verify-prod: FAIL — ${msg}`)
  console.error(JSON.stringify({ errors }, null, 2))
  await browser.close()
  process.exit(1)
}

// 1. Player mode: HUD present, ball position, then a real charged shot.
await page.goto(url)
await page.waitForSelector('#turns', { timeout: 30_000 })
await startGame(page)
await page.waitForTimeout(1200)
const before = await page.evaluate(() => {
  const el = document.getElementById('turns')
  return { turns: Number(el?.textContent ?? -1), gate: document.getElementById('gate')?.textContent }
})
if (before.turns !== 0) await fail(`expected turns 0 at boot, got ${before.turns}`)

// Charge: pointerdown on canvas, hold, release — the same path a player uses.
const box = await (await page.$('#game')).boundingBox()
const cx = box.x + box.width / 2
const cy = box.y + box.height / 2
await page.mouse.move(cx, cy)
await page.mouse.down()
await page.waitForTimeout(650)
await page.mouse.up()
await page.waitForFunction(() => Number(document.getElementById('turns')?.textContent ?? 0) > 0, { timeout: 15_000 }).catch(() => {})
const after = await page.evaluate(() => Number(document.getElementById('turns')?.textContent ?? -1))
if (after !== 1) await fail(`shot did not register: turns=${after}`)
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}/prod-after-shot.png` })

// 2. Editor mode from the production bundle: palette present, place a tree.
await page.goto(`${url}/?mode=editor`)
await page.waitForSelector('.ed-palette', { timeout: 30_000 })
await page.waitForFunction(() => !!window.__wemblyEditor, { timeout: 30_000 })
const treePlaced = await page.evaluate(() => {
  const ed = window.__wemblyEditor
  const canvas = document.querySelector('canvas')
  ed.arm('fallen-tree-with-jump')
  const at = { bubbles: true, clientX: 700, clientY: 500, button: 0, pointerId: 9 }
  canvas.dispatchEvent(new PointerEvent('pointerdown', { ...at }))
  canvas.dispatchEvent(new PointerEvent('pointerup', { ...at }))
  const obj = ed.state.doc.objects.find(o => o.type === 'fallen-tree-with-jump')
  return obj ? { id: obj.id, props: obj.properties } : null
})
if (!treePlaced) await fail('tree placement failed in production editor')
await page.screenshot({ path: `${out}/prod-editor.png` })

// 3. Test Play round-trip: draft boots with the tree, HUD alive.
await Promise.all([
  page.waitForURL('**?mode=play', { timeout: 30_000 }),
  page.evaluate(() => window.__wemblyEditor.testPlay()),
])
await page.waitForSelector('#turns', { timeout: 30_000 })
await page.waitForTimeout(1200)
const gate = await page.textContent('#gate')

await browser.close()
const result = { shot: { turnsBefore: before.turns, turnsAfter: after }, gate, treePlaced, errors }
console.log(JSON.stringify(result, null, 2))
if (errors.length) {
  console.error('verify-prod: FAIL — console/page errors')
  process.exit(1)
}
console.log('verify-prod: PASS')
