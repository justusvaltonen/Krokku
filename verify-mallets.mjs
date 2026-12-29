import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const base = process.env.KROKKU_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base)
  await startGame(page)
  await page.getByText('Mallet workshop', { exact: true }).click()
  const select = page.locator('#mallet-select')
  const status = page.locator('#mallet-status')
  assert.match(await status.innerText(), /Carpenter locked/)
  assert.equal(await page.locator('#mallet-repair').isDisabled(), true)
  const snap = () => page.evaluate(() => window.__wembly.debugState().ball)
  const breakEquipped = async () => {
    await page.evaluate(() => { Math.random = () => .001; document.activeElement?.blur() })
    const before = await snap()
    await page.keyboard.down('Space')
    await page.getByText(/OVERCHARGE · [1-9]/).waitFor({ timeout: 10000 })
    await page.keyboard.up('Space')
    assert.match(await page.locator('#event').innerText(), /snapped/)
    assert.deepEqual(await snap(), before)
  }
  await breakEquipped()
  assert.match(await status.innerText(), /Carpenter unlocked.*Broken wood saved/)
  await page.locator('#mallet-repair').click()
  assert.equal(await select.inputValue(), 'tuned')
  await select.selectOption('special')
  await breakEquipped()
  assert.match(await status.innerText(), /Special destroyed/)
  assert.equal(await select.inputValue(), 'default')
  assert.equal(await select.locator('option[value=special]').evaluate(option => option.disabled), true)
  await page.reload()
  await startGame(page)
  await page.getByText('Mallet workshop', { exact: true }).click()
  assert.match(await status.innerText(), /Carpenter unlocked · Special destroyed/)
  assert.equal(await select.locator('option[value=tuned]').evaluate(option => option.disabled), false)
  assert.deepEqual(errors, [])
  console.log('Chrome: overcharge warning, no launch on break, spare, Carpenter unlock, repair, permanent special loss and reload passed')
} finally { await browser.close() }
