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
} finally {
  await browser.close()
}
