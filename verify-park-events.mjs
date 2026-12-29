import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const base = process.env.KROKKU_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base)
  await page.getByRole('button', { name: 'KIWA', exact: true }).click()
  await page.locator('#kiwa[open]').waitFor()
  assert.match(await page.locator('#kiwa-stock').innerText(), /in stock|out of stock/i)
  await page.locator('#kiwa button').click()
  await page.getByRole('button', { name: 'SIDEGAMES', exact: true }).click()
  const wrestling = page.getByRole('link', { name: 'Play Smack and Wrestling' })
  assert.equal((await page.request.get(new URL(await wrestling.getAttribute('href'), base).href)).ok(), true)
  await page.locator('#sidegames').getByRole('button', { name: 'BACK', exact: true }).click()
  await page.goto(new URL('?mode=editor', base).href)
  await page.waitForFunction(() => window.__wemblyEditor)
  await page.evaluate(() => window.__wemblyEditor.apply(state => ({ ...state, selectedId: 'starter-big-tree' })))
  await page.locator('[data-op=wrestling-event]').selectOption('geese')
  await page.locator('[data-act=play]').click()
  await startGame(page)
  await page.keyboard.press('Space', { delay: 120 })
  await page.waitForFunction(() => window.__wembly.scene.getObjectByName('park-event-geese') && window.__wembly.scene.getObjectByName('park-event-yoga'))
  const notice = await page.locator('#park-event-status').innerText()
  assert.match(notice, /Goose Invasion/)
  assert.match(notice, /Blackmetal Yoga Crew/)
  assert.deepEqual(await page.evaluate(() => ({
    grass: window.__wembly.grass,
    spots: window.__wembly.scene.getObjectByName('park-event-geese').children.filter(object => object.isMesh).length,
  })), { grass: 'Trimmed', spots: 80 })
  await page.keyboard.press('KeyR')
  await page.waitForFunction(() => !window.__wembly.scene.getObjectByName('park-event-geese') && !window.__wembly.scene.getObjectByName('park-event-yoga') && window.__wembly.grass === 'High')
  assert.deepEqual(errors, [])
  console.log('Chrome: KIWA, Sidegames, editor to real shot, both events, clipped grass and restart passed')
} finally {
  await browser.close()
}
