// End-to-end smoke test for the Wembly editor. Builds must exist in dist/ (pnpm build).
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 120_000)
function cleanup() { clearTimeout(guard); try { server.kill('SIGTERM') } catch {} }
async function fail(message) { console.error(`smoke: FAIL — ${message}`); await browser?.close().catch(() => {}); cleanup(); process.exit(1) }
async function waitForServer() { for (let i = 0; i < 60; i += 1) { try { if ((await fetch(url)).ok) return } catch {} await new Promise(resolve => setTimeout(resolve, 250)) } throw new Error('preview server did not start') }
async function openEditor(context, errors) {
  const page = await context.newPage()
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  page.on('pageerror', error => errors.push(String(error)))
  page.on('response', response => response.status() >= 400 && errors.push(`HTTP ${response.status()} ${response.url()}`))
  await page.goto(url)
  await page.waitForSelector('.editor-shell', { timeout: 30_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    if (document.title !== 'Wembly Field Forces · Course Editor') throw new Error('unexpected editor title')
    if (document.querySelectorAll('[data-palette]').length !== 10) throw new Error('palette is incomplete')
    if (![...document.fonts].some(face => face.family === 'Manus' && face.status === 'loaded')) throw new Error('Bundled font did not load')
  })
  return page
}
try {
  await waitForServer()
  browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] }).catch(() => chromium.launch({ args: ['--ignore-gpu-blocklist'], channel: 'chrome' }))
  const errors = []
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await openEditor(desktop, errors)
  await page.screenshot({ path: `${out}/01-editor.png` })
  await page.click('[data-palette="gate"]')
  await page.waitForSelector('.selected-heading')
  await page.click('[data-palette="fallen-tree"]')
  await page.waitForSelector('.selected-heading')
  await page.evaluate(() => { for (const selector of ['[data-action="view:top"]', '[data-action="force"]', '[data-action="test"]']) document.querySelector(selector)?.click() })
  await page.waitForTimeout(250)
  if (!(await page.locator('.viewport-chip').textContent()).includes('TRUE FORCES')) throw new Error('test mode did not reveal true forces')
  await page.evaluate(() => document.querySelector('[data-action="test"]')?.click())
  await page.screenshot({ path: `${out}/02-editor-test.png` })
  await desktop.close()
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const phonePage = await openEditor(phone, errors)
  await phonePage.screenshot({ path: `${out}/03-phone-editor.png` })
  await phone.close()
  if (errors.length) throw new Error(`console errors:\n  ${errors.join('\n  ')}`)
  await browser.close(); cleanup(); console.log(`smoke: OK — screenshots in ${out}/`)
} catch (error) { await fail(error?.message ?? String(error)) }
