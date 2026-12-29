/**
 * Visual regression smoke (F8): captures the key UI views and compares each
 * one with its committed reference in tests/visual/<platform>/, with a pixel
 * tolerance.
 *
 *   Views: play (solo HUD), editor, hud (5-player party HUD), handoff
 *          (party "PASS THE DEVICE" prompt), tutorial (first-run overlay),
 *          win (course complete), touching (Balls Touching prompt).
 *   The WebGL canvas is hidden before each shot, so only deterministic DOM
 *   UI is compared (scene rendering is covered by the other smokes).
 *   Comparison: 4x4 block averages, per-channel tolerance TOL, fail when more
 *   than MAX_RATIO of the blocks differ. Saves the actual shot to
 *   shots-verify/visual-<name>.png on a mismatch or missing reference.
 *
 *   References are per platform (win32, linux) because font rasterisation
 *   differs between operating systems. CI (ubuntu-latest) uses linux/.
 *
 *   node verify-visual.mjs             # compare against references
 *   node verify-visual.mjs --update    # rewrite the references (UPDATE_VISUALS=1)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const PLATFORM = process.platform
const REF_DIR = `tests/visual/${PLATFORM}`
const OUT = process.env.SHOTS_DIR ?? 'shots-verify'
const UPDATE = process.argv.includes('--update') || process.env.UPDATE_VISUALS === '1'
const VIEWPORT = { width: 1440, height: 900 }
const BLOCK = 4
const TOL = 18
const MAX_RATIO = 0.02

mkdirSync(REF_DIR, { recursive: true })
mkdirSync(OUT, { recursive: true })

const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${msg}`)
}

// Fixed rendering flags: sRGB colour, grayscale text, no hinting. Keeps the
// raster output the same between runs on the same platform.
const browser = await chromium.launch({
  args: [
    '--ignore-gpu-blocklist',
    '--force-color-profile=srgb',
    '--disable-lcd-text',
    '--font-render-hinting=none',
  ],
})
const errors = []

async function openPage(path) {
  const context = await browser.newContext({ viewport: VIEWPORT })
  const page = await context.newPage()
  page.on('console', m => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('response', r => r.status() >= 400 && errors.push(`http ${r.status()} ${r.url()}`))
  await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 30_000 })
  return page
}

/**
 * Wait for web fonts and hide the WebGL canvas so only DOM UI is captured.
 * `pill`: 'signed-out' waits for the SYNC pill to settle; 'hidden' is for the
 * editor view, where the account panel never starts and the pill stays hidden.
 */
async function prepareShot(page, { pill: pillMode = 'signed-out' } = {}) {
  if (pillMode === 'signed-out') {
    // Let the session check settle so the SYNC pill shows a final label
    // (not the initial "SYNC —" placeholder or a transitional "SYNC …").
    const pill = await page
      .waitForFunction(
        () => {
          const el = document.getElementById('sync-pill')
          if (!el || el.classList.contains('hidden')) return false
          const text = (el.textContent ?? '').trim()
          return ['SIGNED OUT', 'OFFLINE · LOCAL PLAY', 'SYNCED', 'SYNC REBASED'].includes(text) ? text : false
        },
        null,
        { timeout: 15_000 },
      )
      .then(h => h.jsonValue())
      .catch(() => '(timeout)')
    check(pill === 'SIGNED OUT', `sync pill settled to SIGNED OUT (got "${pill}")`)
  } else {
    const absent = await page.evaluate(() => {
      const el = document.getElementById('sync-pill')
      return !el || el.classList.contains('hidden')
    })
    check(absent, 'account sync pill not shown (editor view)')
  }

  // Google web fonts come from the network; retry until they are ready.
  const fonts = await page.evaluate(async () => {
    const wanted = ['500 12px "DM Mono"', '600 12px "Space Grotesk"']
    const ready = () => wanted.every(f => document.fonts.check(f))
    for (let i = 0; i < 30; i += 1) {
      try {
        await Promise.all(wanted.map(f => document.fonts.load(f, 'AZaz09')))
      } catch {
        /* retried below */
      }
      if (ready()) return true
      await new Promise(r => setTimeout(r, 500))
    }
    return false
  })
  check(fonts, 'Google web fonts (DM Mono, Space Grotesk) loaded')
  await page.addStyleTag({ content: 'canvas { visibility: hidden !important; }' })
  await page.waitForTimeout(400)
}

const shot = page => page.screenshot({ animations: 'disabled', caret: 'hide' })

/** Compare two PNG buffers in the browser; returns block stats and the diff ratio. */
const compare = (page, actual, ref) =>
  page.evaluate(
    async ({ a, b, block, tol }) => {
      const load = async b64 => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
        const c = new OffscreenCanvas(bitmap.width, bitmap.height)
        const g = c.getContext('2d', { willReadFrequently: true })
        g.drawImage(bitmap, 0, 0)
        return { w: bitmap.width, h: bitmap.height, d: g.getImageData(0, 0, bitmap.width, bitmap.height).data }
      }
      const A = await load(a)
      const B = await load(b)
      if (A.w !== B.w || A.h !== B.h) return { sizeMismatch: `${A.w}x${A.h} vs ${B.w}x${B.h}` }
      const bw = Math.floor(A.w / block)
      const bh = Math.floor(A.h / block)
      let bad = 0
      for (let by = 0; by < bh; by += 1) {
        for (let bx = 0; bx < bw; bx += 1) {
          let d = 0
          for (let ch = 0; ch < 4; ch += 1) {
            let sa = 0
            let sb = 0
            for (let y = 0; y < block; y += 1) {
              const row = ((by * block + y) * A.w + bx * block) * 4
              for (let x = 0; x < block; x += 1) {
                sa += A.d[row + x * 4 + ch]
                sb += B.d[row + x * 4 + ch]
              }
            }
            const delta = Math.abs(sa - sb) / (block * block)
            if (delta > d) d = delta
          }
          if (d > tol) bad += 1
        }
      }
      const total = bw * bh
      return { blocks: total, bad, ratio: bad / total }
    },
    { a: actual.toString('base64'), b: ref.toString('base64'), block: BLOCK, tol: TOL },
  )

const VIEWS = [
  {
    name: 'play',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      await prepareShot(page)
      return page
    },
  },
  {
    name: 'editor',
    async setup() {
      const page = await openPage('/?mode=editor')
      await page.waitForSelector('#editor .ed-palette', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wemblyEditor, null, { timeout: 30_000 })
      await prepareShot(page, { pill: 'hidden' })
      return page
    },
  },
  {
    name: 'hud',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press('KeyP')
        await page.waitForTimeout(120)
      }
      await page.waitForFunction(() => window.__wembly.debugState().party.size === 5, null, { timeout: 10_000 })
      if (await page.locator('#handoff').isVisible()) {
        await page.locator('#handoff-start').click()
        await page.waitForTimeout(150)
      }
      await prepareShot(page)
      return page
    },
  },
  {
    name: 'handoff',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      await page.keyboard.press('KeyP')
      await page.waitForSelector('#handoff:not(.hidden)', { timeout: 10_000 })
      await prepareShot(page)
      return page
    },
  },
  {
    name: 'tutorial',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      // The first-run tutorial is skipped under automation, so open it directly.
      await page.evaluate(() => window.__wembly.debugTutorial.open())
      await page.waitForSelector('#tutorial:not(.hidden)', { timeout: 10_000 })
      await prepareShot(page)
      return page
    },
  },
  {
    name: 'win',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      // Finish the game through the real finish path (COURSE COMPLETE state).
      const finished = await page.evaluate(() => window.__wembly.debugParty.finish())
      if (!finished) throw new Error('finish hook refused')
      await page.waitForFunction(() => window.__wembly.debugState().won === true, null, { timeout: 10_000 })
      await page.getByText('COURSE COMPLETE', { exact: true }).waitFor({ timeout: 10_000 })
      await prepareShot(page)
      return page
    },
  },
  {
    name: 'touching',
    async setup() {
      const page = await openPage('/?mode=play')
      await page.waitForSelector('#turns', { timeout: 30_000 })
      await page.waitForFunction(() => !!window.__wembly, null, { timeout: 30_000 })
      await startGame(page)
      await page.keyboard.press('KeyP')
      await page.waitForFunction(() => window.__wembly.debugState().party.size === 2, null, { timeout: 10_000 })
      if (await page.locator('#handoff').isVisible()) {
        await page.locator('#handoff-start').click()
        await page.waitForTimeout(150)
      }
      // Equal gates + touching balls raise the BALLS TOUCHING choice prompt.
      const raised = await page.evaluate(() => {
        const g = window.__wembly
        return g.debugTouching.arm('rest-api', 1) && g.debugTouching.check()
      })
      if (!raised) throw new Error('Balls Touching prompt did not open')
      await page.waitForFunction(() => window.__wembly.debugState().touching.awaiting === true, null, {
        timeout: 10_000,
      })
      // Scroll the HUD column to the bottom so the prompt line in the event
      // readout (the Extra shot / Newton cradle choice) is in the shot. Hide
      // the scrollbar so its width (classic vs overlay) cannot change the layout.
      await page.evaluate(() => {
        const hud = document.querySelector('.hud')
        if (!hud) return
        hud.style.overflowY = 'hidden'
        hud.scrollTop = hud.scrollHeight
      })
      await prepareShot(page)
      return page
    },
  },
]

for (const view of VIEWS) {
  const page = await view.setup().catch(err => {
    check(false, `${view.name}: view setup failed — ${err.message}`)
    return null
  })
  if (!page) continue
  const actual = await shot(page)
  const refPath = `${REF_DIR}/${view.name}.png`

  if (UPDATE) {
    writeFileSync(refPath, actual)
    check(true, `${view.name}: reference written to ${refPath}`)
  } else if (!existsSync(refPath)) {
    check(false, `${view.name}: reference missing for ${PLATFORM} — run \`node verify-visual.mjs --update\` on ${PLATFORM}`)
    writeFileSync(`${OUT}/visual-${view.name}.png`, actual)
  } else {
    const stats = await compare(page, actual, readFileSync(refPath))
    const ok = !stats.sizeMismatch && stats.ratio <= MAX_RATIO
    if (stats.sizeMismatch) {
      check(false, `${view.name}: size mismatch (${stats.sizeMismatch})`)
    } else {
      const pct = (stats.ratio * 100).toFixed(2)
      check(ok, `${view.name}: ${stats.bad}/${stats.blocks} blocks differ (${pct}%, limit ${(MAX_RATIO * 100).toFixed(1)}%)`)
    }
    if (!ok) writeFileSync(`${OUT}/visual-${view.name}.png`, actual)
  }
  await page.context().close()
}

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
