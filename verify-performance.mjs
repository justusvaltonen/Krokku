/**
 * Performance budget smoke (F9): boots the production bundle with the game's
 * own low-end profile (CPU throttled, small viewport), plays a real shot in a
 * five-player party while the game loop records every frame interval, then
 * asserts the frame-time budget from src/game/perfBudget.ts:
 *   - enough frames were sampled
 *   - mean, p95 and worst frame time stay inside the budget
 *   - the game's own budget verdict passes
 * Zero console/page/HTTP errors required throughout.
 */
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'

const BASE = process.env.URL || 'http://127.0.0.1:4100'
const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${msg}`)
}
const ms = value => `${value.toFixed(1)} ms`

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await context.newPage()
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

const snapshot = () => page.evaluate(() => window.__wembly.debugPerf.snapshot())
const profile = (await snapshot()).profile
check(profile.cpuThrottle > 1, `low-end profile throttles the CPU (${profile.cpuThrottle}x)`)
check(
  profile.runMs > 0 && profile.width > 0 && profile.height > 0,
  `low-end profile is a small device (${profile.width}x${profile.height}, ${profile.runMs} ms sample)`,
)

// Five-player party: the heaviest HUD (scoreboard rows + bench clubs) on screen.
await page.setViewportSize({ width: profile.width, height: profile.height })
await page.evaluate(() => window.__wembly.debugParty.setSize(5))
await page.waitForTimeout(200)
await page.locator('#handoff-start').click()
await page.waitForTimeout(150)
const before = await page.evaluate(() => window.__wembly.debugState())
check(before.party.size === 5, `five-player party is active (got ${before.party.size})`)

// Low-end profile: CPU throttled through the browser's own CDP control.
const cdp = await context.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuThrottle })
await page.waitForTimeout(300)

// Measure one real shot: hold to charge, release, then let the ball roll.
await page.evaluate(() => window.__wembly.debugPerf.reset())
await page.keyboard.down('Space')
await page.waitForTimeout(500)
await page.keyboard.up('Space')
await page.waitForTimeout(profile.runMs)
const perf = await snapshot()
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

const { summary, budget, verdict } = perf
console.log(`  frames ${summary.count}, mean ${ms(summary.meanMs)}, p95 ${ms(summary.p95Ms)}, worst ${ms(summary.worstMs)}`)
check(summary.count >= budget.minFrames, `enough frames sampled (${summary.count} >= ${budget.minFrames})`)
check(summary.meanMs <= budget.meanMs, `mean frame time is inside the ${budget.meanMs} ms budget (got ${ms(summary.meanMs)})`)
check(summary.p95Ms <= budget.p95Ms, `p95 frame time is inside the ${budget.p95Ms} ms budget (got ${ms(summary.p95Ms)})`)
check(summary.worstMs <= budget.worstMs, `worst frame is inside the ${budget.worstMs} ms budget (got ${ms(summary.worstMs)})`)
check(
  verdict.ok && verdict.failures.length === 0,
  `game budget verdict passes${verdict.failures.length ? ` — ${verdict.failures.join('; ')}` : ''}`,
)

// The sample held a real shot: once it settles, the turn moves on.
await page.waitForFunction(turns => window.__wembly.debugState().turns > turns, before.turns, { timeout: 15000 }).catch(() => {})
const after = await page.evaluate(() => window.__wembly.debugState())
check(after.turns > before.turns, `a real shot fired during the sample (turns ${before.turns} -> ${after.turns})`)

check(errors.length === 0, `zero console/page/HTTP errors${errors.length ? ` — ${errors.join(' | ')}` : ''}`)
console.log(fails.length === 0 ? '\nALL CHECKS PASSED' : `\n${fails.length} CHECK(S) FAILED`)
await browser.close()
process.exit(fails.length === 0 ? 0 : 1)
