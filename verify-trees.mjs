// One-off visual verification: opens the editor at URL (default the safe
// preview fallback http://127.0.0.1:4100), places all
// four tree types through the real pointer path, screenshots editor + play
// modes, and fails on any console error. Outputs to ./shots/.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const url = process.env.URL ?? 'http://127.0.0.1:4100'
const out = process.env.SHOTS_DIR ?? 'shots-verify'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('console', m => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', e => errors.push(String(e)))

// 1. Editor: place every tree type via palette-arm + canvas pointer.
await page.goto(`${url}/?mode=editor`)
await page.waitForSelector('#editor .ed-palette', { timeout: 30_000 })
await page.waitForFunction(() => !!window.__wemblyEditor)
await page.evaluate(() => {
  const canvas = document.querySelector('canvas')
  const place = (type, x, y) => {
    window.__wemblyEditor.arm(type)
    const at = { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 7 }
    canvas.dispatchEvent(new PointerEvent('pointerdown', { ...at }))
    canvas.dispatchEvent(new PointerEvent('pointerup', { ...at }))
  }
  place('big-tree', 420, 560)
  place('small-tree', 980, 330)
  place('fallen-tree', 700, 700)
  place('fallen-tree-with-jump', 760, 470)
  const jt = window.__wemblyEditor.state.doc.objects.find(o => o.type === 'fallen-tree-with-jump')
  window.__wemblyEditor.apply(s => ({ ...s, selectedId: jt.id }))
})
await page.waitForTimeout(900)
await page.screenshot({ path: `${out}/editor-trees.png` })

const palette = await page.$$eval('.ed-item', els => els.map(e => e.dataset.arm))
const trees = await page.evaluate(() =>
  window.__wemblyEditor.state.doc.objects.filter(o => o.type.includes('tree')).map(o => ({ id: o.id, props: o.properties })),
)

// 2. Test Play through the editor's own save path, which stores the draft
// and navigates to player mode.
await Promise.all([
  page.waitForURL('**?mode=play', { timeout: 30_000 }),
  page.evaluate(() => window.__wemblyEditor.testPlay()),
])
await page.waitForSelector('#turns', { timeout: 30_000 })
await startGame(page)
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/play-with-trees.png` })
const hud = await page.textContent('#gate')

// 3. Back to editor must restore the draft intact.
await page.goto(`${url}/?mode=editor`)
await page.waitForFunction(() => !!window.__wemblyEditor)
const restored = await page.evaluate(() =>
  window.__wemblyEditor.state.doc.objects.filter(o => o.type.includes('tree')).map(o => o.type),
)

console.log(JSON.stringify({ palette: palette.length, paletteHasTrees: palette.filter(p => p.includes('tree')).length, trees, hud, restored, errors }, null, 2))
await browser.close()
if (errors.length) {
  console.error('FAIL: console errors')
  process.exit(1)
}
