import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startGame } from './smoke-menu.mjs'
const base = process.env.KROKKU_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base)
  await page.locator('#menu-party').click()
  await startGame(page)
  const handoff = async () => { if (await page.locator('#handoff-start').isVisible()) await page.locator('#handoff-start').click() }
  await handoff()
  await page.locator('#ball-kit summary').click()
  await page.locator('#ball-size').selectOption('4')
  await page.locator('#ball-weight').selectOption('2')
  assert.deepEqual(await page.evaluate(() => [window.__wembly.activeBall.size, window.__wembly.activeBall.weight, window.__wembly.activeBall.mesh.scale.x]), [4, 2, 1.1])
  const before = await page.evaluate(() => window.__wembly.activeBall.mesh.position.toArray())
  await page.locator('#drop-ball').click()
  assert.match(await page.locator('#event').innerText(), /one penalty stroke/)
  assert.deepEqual(await page.evaluate(() => [window.__wembly.activeIndex, window.__wembly.activeBall.hits, window.__wembly.activeBall.sitOut]), [0, 1, 0])
  assert.notDeepEqual(await page.evaluate(() => window.__wembly.activeBall.mesh.position.toArray()), before)
  const place = (goal, hits) => page.evaluate(async ({ goal, hits }) => {
    const { groundY } = await import('/src/game/world.ts')
    const game = window.__wembly, ball = game.activeBall
    const z = goal === 'lava' ? game.course.bounds.depth / 2 - game.ballRadius(ball) - .1 : 0
    ball.mesh.position.set(0, groundY(0, z, game.course) + game.ballRadius(ball), z)
    if (goal === 'finish') {
      ball.cleared = game.gates.length
      game.finish.set(0, groundY(0, .6, game.course), .6)
      ball.hits = hits
    }
    game.angle = 0
    game.handleHeight = .05
    Math.random = () => .99
    document.activeElement?.blur()
  }, { goal, hits })
  const strike = () => page.keyboard.press('Space', { delay: 250 })
  for (const [first, second, winner] of [[4, 3, 1], [4, 4, null]]) {
    await place('finish', first)
    await strike()
    await page.waitForFunction(() => window.__wembly.activeIndex === 1 && !window.__wembly.won)
    assert.match(await page.locator('#event').innerText(), /Consorta/)
    await handoff()
    await place('finish', second)
    await strike()
    await page.waitForFunction(() => window.__wembly.won, null, { timeout: 10000 }).catch(async error => {
      console.error(await page.evaluate(() => { const g = window.__wembly; return { active:g.activeIndex, handoff:g.handoff, state:g.shotInMotion, covered:g.shotInputCovered(), blocked:g.isPlayBlocked(), charging:g.charging, striking:g.striking, tutorial:g.tutorialOpen, activeElement:document.activeElement?.outerHTML.slice(0,100), strikes:g.turns, pos:g.activeBall.mesh.position.toArray(), finish:g.finish.toArray(), consorta:g.consorta, notice:document.querySelector('#event').textContent } }))
      throw error
    })
    assert.equal(await page.evaluate(winner => window.__wembly.winnerId === (winner === null ? null : window.__wembly.balls[winner].playerId), winner), true)
    await page.locator('#restart').click()
    await handoff()
  }
  const kit = await page.evaluate(() => JSON.stringify(window.__wembly.kitFor(window.__wembly.activeBall.playerId)))
  await place('lava', 0)
  await strike()
  await page.waitForFunction(() => window.__wembly.won)
  assert.match(await page.locator('#event').innerText(), /hit lava.*No equipment damaged/)
  assert.equal(await page.evaluate(() => window.__wembly.balls[0].eliminated && !!window.__wembly.scene.getObjectByName('island-lava')), true)
  assert.equal(await page.evaluate(() => JSON.stringify(window.__wembly.kitFor(window.__wembly.balls[0].playerId))), kit)
  assert.deepEqual(errors, [])
  console.log('Chrome: ball selection, one-stroke drop, Consorta win and tie, lava loss and preserved kit passed')
} finally { await browser.close() }
