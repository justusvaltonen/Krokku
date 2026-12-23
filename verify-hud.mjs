/**
 * Desktop HUD layout smoke: boots the production bundle with a five-player
 * party and checks the HUD at typical desktop and narrow sizes:
 *   1. desktop sizes (1280x720, 1366x768, 1920x1080): every party scoreboard
 *      row and every controls card button stays fully on screen inside the
 *      HUD column, is hit-testable (not covered), and its text is not clipped
 *   2. 1920x1080 with the key list open: the keys, the toggle and the buttons
 *      also stay on screen and readable
 *   3. narrow sizes (320x568, 360x640, 720x900): the HUD and the scoreboard
 *      rows stay inside the viewport, nothing overflows horizontally (page,
 *      HUD column, topbar, scoreboard rows), and the controls card is hidden
 *      as designed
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

const DESKTOP = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]
const NARROW = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 720, height: 900 },
]
const CONTROL_BUTTONS = ['controls-toggle', 'vectors-toggle', 'style-cycle', 'party-cycle', 'open-editor', 'restart']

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
await page.waitForTimeout(500)

// Five-player party through the real key path; dismiss the handoff prompt.
for (let i = 0; i < 4; i += 1) {
  await page.keyboard.press('KeyP')
  await page.waitForTimeout(120)
}
await page.waitForFunction(() => window.__wembly.debugState().party.size === 5, null, { timeout: 10000 })
if (await page.locator('#handoff').isVisible()) {
  await page.locator('#handoff-start').click()
  await page.waitForTimeout(120)
}
check((await page.locator('#scoreboard').isVisible()), 'party scoreboard is visible in a five-player party')

/** Sample layout facts at the current viewport. */
const measure = () =>
  page.evaluate(ids => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const rect = el => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
    }
    const clip = el => ({
      w: el.scrollWidth - el.clientWidth,
      h: el.scrollHeight - el.clientHeight,
    })
    const vis = el => {
      if (!el) return false
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0
    }
    const hit = el => {
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return !!top && (top === el || el.contains(top) || top.contains(el))
    }
    const hud = document.querySelector('.hud')
    const topbar = document.querySelector('.topbar')
    const rows = [...document.querySelectorAll('#scoreboard .score-row')].map(el => {
      const name = el.querySelector('.score-name')
      const gates = el.querySelector('.score-gates')
      return {
        id: el.dataset.playerId,
        visible: vis(el),
        rect: rect(el),
        clipped: clip(el),
        nameClipped: name ? name.scrollWidth - name.clientWidth : 0,
        gatesRect: gates ? rect(gates) : null,
        hit: vis(el) ? hit(el) : false,
        fontSize: parseFloat(getComputedStyle(el).fontSize),
        text: el.innerText.trim(),
      }
    })
    const buttons = ids.map(id => {
      const el = document.getElementById(id)
      if (!vis(el)) return { id, visible: false }
      const label = el.innerText.trim()
      return {
        id,
        visible: true,
        rect: rect(el),
        clipped: clip(el),
        hit: hit(el),
        fontSize: parseFloat(getComputedStyle(el).fontSize),
        text: label,
      }
    })
    const keys = [...document.querySelectorAll('#controls-keys p')].filter(vis).map(el => ({
      rect: rect(el),
      clipped: clip(el),
      hit: hit(el),
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    }))
    return {
      vw,
      vh,
      doc: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight },
      body: { sw: document.body.scrollWidth },
      hud: { visible: vis(hud), rect: rect(hud), sw: hud.scrollWidth, cw: hud.clientWidth, sh: hud.scrollHeight, ch: hud.clientHeight },
      topbar: { rect: rect(topbar), sw: topbar.scrollWidth, cw: topbar.clientWidth },
      scoreboardVisible: vis(document.getElementById('scoreboard')),
      controlsVisible: vis(document.querySelector('.controls')),
      keysVisible: vis(document.getElementById('controls-keys')),
      rows,
      buttons,
      keys,
    }
  }, CONTROL_BUTTONS)

const inViewport = (r, m, margin = 0) =>
  r.left >= -margin && r.top >= -margin && r.right <= m.vw + margin && r.bottom <= m.vh + margin && r.width > 0 && r.height > 0

const insideHud = (r, m, margin = 1) =>
  r.left >= m.hud.rect.left - margin && r.right <= m.hud.rect.right + margin && r.top >= m.hud.rect.top - margin && r.bottom <= m.hud.rect.bottom + margin

// --- 1. desktop sizes with the key list closed ------------------------------
for (const vp of DESKTOP) {
  const tag = `${vp.width}x${vp.height}`
  await page.setViewportSize(vp)
  await page.waitForTimeout(200)
  const m = await measure()

  check(m.scoreboardVisible, `${tag}: party scoreboard is visible`)
  check(m.controlsVisible && m.keysVisible === false, `${tag}: controls card is visible with keys closed`)
  check(m.hud.visible && inViewport(m.hud.rect, m), `${tag}: HUD column stays on screen`)

  const rows = m.rows
  check(rows.length === 5, `${tag}: scoreboard lists five players (got ${rows.length})`)
  check(
    rows.every(r => r.visible && inViewport(r.rect, m) && insideHud(r.rect, m)),
    `${tag}: every scoreboard row stays on screen inside the HUD column (${JSON.stringify(
      rows.filter(r => !(r.visible && inViewport(r.rect, m) && insideHud(r.rect, m))).map(r => r.id),
    )})`,
  )
  check(
    rows.every(r => r.hit),
    `${tag}: no scoreboard row is covered (${JSON.stringify(rows.filter(r => !r.hit).map(r => r.id))})`,
  )
  check(
    rows.every(r => r.clipped.w <= 1 && r.clipped.h <= 1),
    `${tag}: scoreboard rows have no clipped text (${JSON.stringify(rows.map(r => [r.id, r.clipped]))})`,
  )
  check(
    rows.every(r => r.nameClipped <= 1),
    `${tag}: player names are not truncated (${JSON.stringify(rows.filter(r => r.nameClipped > 1).map(r => r.id))})`,
  )
  check(
    rows.every(r => r.gatesRect && r.gatesRect.right <= r.rect.right + 0.5 && r.gatesRect.left >= r.rect.left - 0.5),
    `${tag}: gate counts stay inside each row`,
  )
  check(
    rows.every(r => /[0-9]+ \/ [0-9]+/.test(r.text) && r.fontSize >= 10),
    `${tag}: scoreboard rows are readable (font ${Math.min(...rows.map(r => r.fontSize))}px)`,
  )

  const buttons = m.buttons
  check(
    buttons.every(b => b.visible),
    `${tag}: all controls buttons are visible (${JSON.stringify(buttons.filter(b => !b.visible).map(b => b.id))})`,
  )
  check(
    buttons.every(b => b.visible && inViewport(b.rect, m) && insideHud(b.rect, m)),
    `${tag}: every controls button stays on screen inside the HUD column (${JSON.stringify(
      buttons.filter(b => b.visible && !(inViewport(b.rect, m) && insideHud(b.rect, m))).map(b => b.id),
    )})`,
  )
  check(
    buttons.every(b => b.visible && b.hit),
    `${tag}: no controls button is covered (${JSON.stringify(buttons.filter(b => b.visible && !b.hit).map(b => b.id))})`,
  )
  check(
    buttons.every(b => b.visible && b.clipped.w <= 1 && b.clipped.h <= 1 && b.fontSize >= 9 && b.text.length > 0),
    `${tag}: controls buttons have readable, unclipped labels (${JSON.stringify(
      buttons.filter(b => b.visible && !(b.clipped.w <= 1 && b.clipped.h <= 1 && b.fontSize >= 9 && b.text.length > 0)).map(b => b.id),
    )})`,
  )

  if (vp.width === 1280) {
    await page.screenshot({ path: `${SHOTS}/hud-desktop-${tag}.png` })
  }
}

// --- 2. 1920x1080 with the key list open ------------------------------------
{
  const tag = '1920x1080 keys open'
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(150)
  await page.locator('#controls-toggle').click()
  await page.waitForTimeout(200)
  const m = await measure()
  check(m.keysVisible, `${tag}: key list opens`)
  check(m.keys.length >= 10, `${tag}: key list has its lines (got ${m.keys.length})`)
  check(
    m.keys.every(k => inViewport(k.rect, m) && insideHud(k.rect, m)),
    `${tag}: every key line stays on screen inside the HUD column`,
  )
  check(
    m.keys.every(k => k.clipped.w <= 1 && k.clipped.h <= 1 && k.hit && k.fontSize >= 10),
    `${tag}: every key line is readable and not covered`,
  )
  const buttons = m.buttons
  check(
    buttons.every(b => b.visible && inViewport(b.rect, m) && insideHud(b.rect, m) && b.hit && b.clipped.w <= 1 && b.clipped.h <= 1),
    `${tag}: every controls button stays on screen and readable (${JSON.stringify(
      buttons.filter(b => !(b.visible && inViewport(b.rect, m) && insideHud(b.rect, m) && b.hit && b.clipped.w <= 1 && b.clipped.h <= 1)).map(b => b.id),
    )})`,
  )
  check(
    m.rows.every(r => r.visible && inViewport(r.rect, m) && insideHud(r.rect, m) && r.nameClipped <= 1),
    `${tag}: scoreboard rows stay on screen with the keys open`,
  )
  await page.locator('#controls-toggle').click()
  await page.waitForTimeout(150)
}

// --- 3. narrow sizes --------------------------------------------------------
for (const vp of NARROW) {
  const tag = `${vp.width}x${vp.height}`
  await page.setViewportSize(vp)
  await page.waitForTimeout(200)
  const m = await measure()

  check(m.doc.sw <= m.vw && m.body.sw <= m.vw, `${tag}: the page does not overflow horizontally (doc ${m.doc.sw}, body ${m.body.sw}, viewport ${m.vw})`)
  check(m.hud.sw <= m.hud.cw + 1, `${tag}: the HUD column does not overflow horizontally (${m.hud.sw} vs ${m.hud.cw})`)
  check(m.hud.visible && inViewport(m.hud.rect, m), `${tag}: the HUD column stays inside the viewport`)
  check(m.topbar.rect.left >= 0 && m.topbar.rect.right <= m.vw + 0.5, `${tag}: the top bar stays inside the viewport (right ${m.topbar.rect.right.toFixed(1)} / ${m.vw})`)
  check(m.topbar.sw <= m.topbar.cw + 1, `${tag}: the top bar does not overflow horizontally (${m.topbar.sw} vs ${m.topbar.cw})`)
  check(m.controlsVisible === false, `${tag}: the controls card is hidden on narrow screens`)
  check(m.scoreboardVisible, `${tag}: the scoreboard stays visible on narrow screens`)

  const rows = m.rows
  check(rows.length === 5, `${tag}: scoreboard lists five players (got ${rows.length})`)
  check(
    rows.every(r => r.visible && r.rect.left >= m.hud.rect.left - 1 && r.rect.right <= m.vw + 1 && r.rect.left >= 0),
    `${tag}: every scoreboard row stays inside the HUD column and viewport (${JSON.stringify(
      rows.filter(r => !(r.visible && r.rect.left >= m.hud.rect.left - 1 && r.rect.right <= m.vw + 1 && r.rect.left >= 0)).map(r => r.id),
    )})`,
  )
  check(
    rows.every(r => r.clipped.w <= 1 && r.clipped.h <= 1),
    `${tag}: scoreboard rows have no clipped text (${JSON.stringify(rows.map(r => [r.id, r.clipped]))})`,
  )
  check(
    rows.every(r => r.gatesRect && r.gatesRect.right <= r.rect.right + 0.5 && r.gatesRect.left >= r.rect.left - 0.5),
    `${tag}: gate counts stay inside each row`,
  )
  // The HUD may scroll vertically on short screens; it must not be cut off.
  check(m.hud.rect.bottom <= m.vh && m.hud.rect.top >= 0, `${tag}: the HUD column fits between the top and bottom of the screen`)

  if (vp.width === 360) {
    await page.screenshot({ path: `${SHOTS}/hud-narrow-${tag}.png` })
  }
}

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
await browser.close()
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
process.exit(fails.length === 0 ? 0 : 1)
