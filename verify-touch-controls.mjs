import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
import { readFile } from 'node:fs/promises'

const base = process.env.URL || 'http://127.0.0.1:4100'
const course = await readFile(new URL('./wembly-course.json', import.meta.url))
const share = new URL(`?mode=play#course=${course.toString('base64url')}`, base)
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ ...devices['iPhone SE'], defaultBrowserType: 'chromium' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(share.href)
  await page.locator('#menu-start').tap()
  const snapshot = () => page.evaluate(() => window.__wembly.debugState())
  const initial = await snapshot()
  assert.equal(initial.party.size, 1)
  assert.equal(initial.menuOpen, false)
  assert.equal(new URL(page.url()).hash, '', 'the shared course link was consumed')

  // Touch wording: the tutorial and the HUD hints must not name keyboard keys.
  await page.evaluate(() => window.__wembly.debugTutorial.open())
  const tutorialSteps = []
  for (let i = 0; i < 4; i += 1) {
    tutorialSteps.push({
      body: (await page.locator('#tutorial-body').innerText()).trim(),
      keys: (await page.locator('#tutorial-keys').innerText()).trim(),
      next: (await page.locator('#tutorial-next').innerText()).trim(),
    })
    await page.locator('#tutorial-next').tap()
  }
  for (const step of tutorialSteps) {
    assert.doesNotMatch(`${step.body} ${step.keys}`, /\bSPACE\b|\bENTER\b|Press [A-Z]\b|\bA D\b|\bW S\b/, `touch tutorial step has no key names: ${step.body}`)
  }
  assert.match(tutorialSteps[0].body, /Tap ← →/i)
  assert.match(tutorialSteps[0].keys, /Aim/)
  assert.equal(tutorialSteps[0].next, 'NEXT')
  assert.match(tutorialSteps[1].body, /HOLD TO STRIKE/i)
  assert.match(tutorialSteps[1].keys, /Hold to strike/i)
  assert.match(tutorialSteps[2].keys, /HITTING STYLE/)
  assert.match(tutorialSteps[3].body, /START TURN/i)
  assert.match(tutorialSteps[3].body, /title screen/i)
  assert.equal(tutorialSteps[3].next, 'GOT IT')
  assert.equal(await page.locator('#tutorial').isHidden(), true, 'the last tap closes the tutorial')
  console.log('PASS — touch tutorial uses touch wording and never lists keyboard keys')

  const hints = await page.evaluate(() => ({
    undo: document.querySelector('#undo-shot')?.textContent?.trim(),
    undoTitle: document.querySelector('#undo-shot')?.title,
    replay: document.querySelector('#replay-shot')?.textContent?.trim(),
    replayTitle: document.querySelector('#replay-shot')?.title,
    style: document.querySelector('#style-cycle')?.textContent?.trim(),
    party: document.querySelector('#party-cycle')?.textContent?.trim(),
  }))
  assert.equal(hints.undo, 'UNDO')
  assert.equal(hints.undoTitle, 'Undo the last shot')
  assert.equal(hints.replay, 'REPLAY')
  assert.equal(hints.replayTitle, 'Replay the last shot')
  assert.match(hints.style, /TAP TO CYCLE/)
  assert.doesNotMatch(hints.style, /H TO CYCLE/)
  assert.match(hints.party, /TAP TO CHANGE/)
  assert.doesNotMatch(hints.party, /\bP TO CHANGE/)
  console.log('PASS — touch HUD buttons say TAP instead of showing key names')

  const height = await page.locator('#height').innerText()
  await page.locator('#touch-right').tap()
  await page.waitForFunction(angle => window.__wembly.debugState().aimAngle > angle, initial.aimAngle)
  await page.locator('#touch-raise').tap()
  await page.waitForFunction(value => document.querySelector('#height').textContent !== value, height)
  console.log('PASS — real touch taps adjust aim and handle height on the shared course')

  const strike = page.locator('#touch-strike')
  const box = await strike.boundingBox()
  assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= page.viewportSize().width)
  const cdp = await page.context().newCDPSession(page)
  const press = () => cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  })
  const end = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] })
  const charged = () => page.waitForFunction(() => document.querySelector('#status').textContent === 'CHARGING'
    && Number.parseFloat(document.querySelector('#power-fill').style.width) > 0)

  await press()
  await charged()
  assert.equal((await snapshot()).turns, 0, 'holding does not shoot')
  await end('touchCancel')
  await page.waitForFunction(() => document.querySelector('#status').textContent !== 'CHARGING'
    && Number.parseFloat(document.querySelector('#power-fill').style.width) === 0)
  assert.equal((await snapshot()).turns, 0, 'pointercancel does not shoot')
  console.log('PASS — a cancelled touch clears the charge without taking a turn')

  await press()
  await charged()
  await end('touchEnd')
  await page.waitForFunction(() => window.__wembly.debugState().turns === 1)
  await page.waitForFunction(({ x, z }) => {
    const ball = window.__wembly.debugState().ball
    return Math.hypot(ball.x - x, ball.z - z) > 0.1
  }, initial.ball)
  console.log('PASS — releasing takes one shot and moves the ball')
  assert.deepEqual(errors, [], 'no uncaught game errors')
  await page.close()

  const desktop = await browser.newPage()
  await desktop.goto(base)
  await desktop.locator('#menu-start').click()
  assert.equal(await desktop.locator('#touch-strike').isHidden(), true)
  await desktop.keyboard.down('Space')
  await desktop.waitForFunction(() => document.querySelector('#status').textContent === 'CHARGING')
  await desktop.keyboard.up('Space')
  await desktop.waitForFunction(() => window.__wembly.debugState().turns === 1)
  console.log('PASS — desktop controls stay hidden and Space still strikes')

  // Desktop wording stays keyboard-first.
  const desktopHints = await desktop.evaluate(() => ({
    undo: document.querySelector('#undo-shot')?.textContent?.trim(),
    replay: document.querySelector('#replay-shot')?.textContent?.trim(),
    style: document.querySelector('#style-cycle')?.textContent?.trim(),
    party: document.querySelector('#party-cycle')?.textContent?.trim(),
  }))
  assert.equal(desktopHints.undo, 'UNDO — U')
  assert.equal(desktopHints.replay, 'REPLAY — B')
  assert.match(desktopHints.style, /\bH TO CYCLE/)
  assert.match(desktopHints.party, /\bP TO CHANGE/)
  await desktop.evaluate(() => window.__wembly.debugTutorial.open())
  await desktop.locator('#tutorial-next').click()
  assert.match(await desktop.locator('#tutorial-body').innerText(), /Hold SPACE/)
  await desktop.locator('#tutorial-skip').click()
  console.log('PASS — desktop hints and tutorial keep the keyboard wording')

  // Coarse-pointer tablet: the controls card swaps its key list for touch hints.
  const tablet = await browser.newPage({ ...devices['iPad (gen 7)'], defaultBrowserType: 'chromium' })
  try {
    await tablet.goto(base, { waitUntil: 'networkidle' })
    await tablet.locator('#menu-start').tap()
    await tablet.locator('#controls-toggle').tap()
    await tablet.waitForSelector('#controls-keys:not(.hidden)')
    const tabletKeys = await tablet.evaluate(() => {
      const shown = el => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0
      }
      const touch = document.querySelector('#controls-keys .keys-touch')
      return {
        touchShown: shown(touch),
        keyboardLinesShown: [...document.querySelectorAll('#controls-keys > p')].filter(shown).length,
        text: touch.innerText,
      }
    })
    assert.equal(tabletKeys.touchShown, true, 'touch key list is shown on a tablet')
    assert.equal(tabletKeys.keyboardLinesShown, 0, 'keyboard key lines are hidden on a tablet')
    assert.match(tabletKeys.text, /Hold to strike/)
    assert.doesNotMatch(tabletKeys.text, /SPACE|A D|W S/)
    console.log('PASS — tablet controls card lists touch hints instead of keyboard keys')
  } finally {
    await tablet.close()
  }

  // Home-screen install: web app manifest and icons.
  const manifest = await desktop.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]')
    if (!link) return { error: 'no manifest link' }
    const res = await fetch(link.href)
    if (!res.ok) return { error: `manifest HTTP ${res.status}` }
    const data = await res.json()
    const icons = []
    for (const icon of data.icons ?? []) {
      const r = await fetch(new URL(icon.src, res.url))
      icons.push({ sizes: icon.sizes, purpose: icon.purpose ?? '', ok: r.ok, type: r.headers.get('content-type') ?? '', bytes: (await r.blob()).size })
    }
    return { href: link.href, name: data.name, shortName: data.short_name, display: data.display, start: data.start_url, theme: data.theme_color, icons }
  })
  assert.equal(manifest.error, undefined, `manifest loads (${manifest.error})`)
  assert.match(manifest.name, /Wembly/)
  assert.equal(manifest.shortName, 'Wembly')
  assert.equal(manifest.display, 'fullscreen')
  assert.equal(manifest.start, './')
  assert.equal(manifest.theme, '#1b2425')
  assert.deepEqual(manifest.icons.map(i => i.sizes).sort(), ['192x192', '512x512'])
  for (const icon of manifest.icons) {
    assert.ok(icon.ok && icon.bytes > 1000, `icon ${icon.sizes} loads (${icon.bytes} bytes)`)
    assert.match(icon.type, /image\/png/)
    assert.match(icon.purpose, /maskable/)
  }
  assert.equal(await desktop.locator('link[rel="apple-touch-icon"]').count(), 1)
  console.log('PASS — web app manifest and maskable icons load for Add to home screen')
} finally {
  await browser.close()
}
