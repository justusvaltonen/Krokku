/**
 * Jump-clearance overlay smoke (B7): boots the production bundle in ?mode=editor
 * and verifies through the real UI + the read-only editor snapshot:
 *   1. selecting a fallen-tree-with-jump shows the overlay with the physics
 *      threshold (raw jumpClearance × scale), plus the inspector legend note
 *   2. inspector edits (jumpClearance, scale) update the 3-D label + legend live
 *   3. the overlay stays readable in the top-down camera
 *   4. the JUMP GUIDE toggle, deselection and non-jump selections hide it
 *   5. an invalid jumpClearance reports ALWAYS COLLIDES (mirrors game physics)
 * Zero console/page/HTTP errors required throughout.
 */
import { chromium } from 'playwright'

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

const snap = () => page.evaluate(() => window.__wemblyEditor.debugState())
const waitSnap = pred =>
  page.waitForFunction(
    `() => { const s = window.__wemblyEditor.debugState(); return (${pred})(s) }`,
    null,
    { timeout: 5000 },
  )
const setField = (sel, value) =>
  page.evaluate(
    ([s, v]) => {
      const input = document.querySelector(s)
      input.value = v
      input.dispatchEvent(new Event('change', { bubbles: true }))
    },
    [sel, String(value)],
  )

await page.goto(`${BASE}/?mode=editor`, { waitUntil: 'networkidle' })
await page.waitForSelector('#ed-route', { timeout: 15000 })

// --- 1. inject a jump log at the field centre and select it ----------------
const placed = await page.evaluate(() => {
  const editor = window.__wemblyEditor
  const id = 'jump-log-b7'
  editor.apply(s => ({
    ...s,
    doc: {
      ...s.doc,
      objects: [
        ...s.doc.objects,
        {
          id,
          type: 'fallen-tree-with-jump',
          label: 'B7 Jump log',
          locked: false,
          transform: { x: 0.5, y: 0, z: 0.5, rotationY: 0, scale: 1 },
          properties: { fixed: true, collision: 'jump-clearance', jumpClearance: 0.7 },
        },
      ],
    },
  }))
  editor.apply(s => ({ ...s, selectedId: id }))
  const other = editor.state.doc.objects.find(o => o.id !== id)
  return { count: editor.state.doc.objects.length, otherId: other?.id ?? null }
})
check(placed.count > 0, `jump log injected + selectable via editor apply (${JSON.stringify(placed)})`)

await waitSnap('s => s.overlayVisible === true')
let state = await snap()
check(state.selectedId === 'jump-log-b7', `jump log is selected (got ${state.selectedId})`)
check(state.overlayVisible === true, 'overlay is visible for the selected jump log')
check(
  state.jump && Math.abs(state.jump.threshold - 0.7) < 1e-9,
  `threshold is the physics value 0.7 m (got ${state.jump?.threshold})`,
)
check(state.jump?.label === '≥ 0.70 m', `label reads ≥ 0.70 m (got "${state.jump?.label}")`)

// --- 2. inspector legend ---------------------------------------------------
let legend = await page.locator('#ed-inspector').innerText()
check(legend.includes('JUMP CLEARANCE'), 'inspector shows the JUMP CLEARANCE legend note')
check(legend.includes('≥ 0.70 m'), `legend names the threshold (got …${legend.match(/.{0,24}≥ 0\.70 m.{0,24}/)?.[0] ?? 'nothing'})`)
await page.screenshot({ path: `${SHOTS}/jump-angled.png` })

// --- 3. inspector edits sync the 3-D overlay -------------------------------
await setField('[data-op="prop"][data-key="jumpClearance"]', '0.9')
await waitSnap('s => s.jump && Math.abs(s.jump.threshold - 0.9) < 1e-9')
state = await snap()
check(state.jump?.threshold === 0.9, `jumpClearance 0.9 → threshold 0.9 (got ${state.jump?.threshold})`)
check(state.jump?.label === '≥ 0.90 m', `label follows to ≥ 0.90 m (got "${state.jump?.label}")`)
legend = await page.locator('#ed-inspector').innerText()
check(legend.includes('≥ 0.90 m'), 'legend note follows the inspector edit')

await setField('[data-op="scale"]', '1.5')
await waitSnap('s => s.jump && Math.abs(s.jump.threshold - 1.35) < 1e-9')
state = await snap()
check(state.jump?.threshold === 1.35, `scale 1.5 × 0.9 → threshold 1.35 (got ${state.jump?.threshold})`)
check(
  state.jump?.label === '≥ 1.35 m (0.90 × 1.50)',
  `label shows the scale composition (got "${state.jump?.label}")`,
)

// --- 4. top-down camera keeps it readable ----------------------------------
await page.keyboard.press('2')
await waitSnap('s => s.jumpOverlayOn === true && s.overlayVisible === true')
state = await snap()
check(state.overlayVisible === true, 'overlay still visible in top-down camera')
await page.screenshot({ path: `${SHOTS}/jump-top.png` })
await page.keyboard.press('1')

// --- 5. toggle off/on ------------------------------------------------------
await page.click('#ed-jump')
await waitSnap('s => s.jumpOverlayOn === false && s.overlayVisible === false')
state = await snap()
check(!state.jumpOverlayOn && !state.overlayVisible, 'JUMP GUIDE toggle hides the overlay')
await page.click('#ed-jump')
await waitSnap('s => s.jumpOverlayOn === true && s.overlayVisible === true')
check((await snap()).overlayVisible === true, 'toggling back on restores the overlay')

// --- 6. non-jump selection and deselection hide it -------------------------
await page.evaluate(id => window.__wemblyEditor.apply(s => ({ ...s, selectedId: id })), placed.otherId)
await waitSnap('s => s.overlayVisible === false')
state = await snap()
check(state.jump === null && !state.overlayVisible, 'selecting a non-jump object hides the overlay')
await page.evaluate(() => window.__wemblyEditor.apply(s => ({ ...s, selectedId: 'jump-log-b7' })))
await waitSnap('s => s.overlayVisible === true')
await page.evaluate(() => window.__wemblyEditor.apply(s => ({ ...s, selectedId: null })))
await waitSnap('s => s.overlayVisible === false')
check(true, 'deselecting hides the overlay; reselecting showed it again')

// --- 7. invalid clearance reports ALWAYS COLLIDES --------------------------
await page.evaluate(() => window.__wemblyEditor.apply(s => ({ ...s, selectedId: 'jump-log-b7' })))
await waitSnap('s => s.overlayVisible === true')
await setField('[data-op="prop"][data-key="jumpClearance"]', '0')
await waitSnap('s => s.jump && s.jump.threshold === null')
state = await snap()
check(state.jump?.threshold === null, 'invalid jumpClearance → threshold null (game: always collides)')
check(
  typeof state.jump?.label === 'string' && state.jump.label.includes('ALWAYS COLLIDES'),
  `label reports ALWAYS COLLIDES (got "${state.jump?.label}")`,
)
await page.screenshot({ path: `${SHOTS}/jump-collides.png` })

await browser.close()

const errorSummary = errors.length ? `\nErrors:\n${errors.join('\n')}` : ''
console.log(`\n${fails.length === 0 ? 'ALL CHECKS PASSED' : `${fails.length} CHECK(S) FAILED`}${errorSummary}`)
if (errors.length > 0) fails.push(...errors)
process.exit(fails.length === 0 ? 0 : 1)
