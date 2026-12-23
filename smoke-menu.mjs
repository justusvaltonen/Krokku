/** Shared smoke helper: dismiss the title screen when it is visible. */
export async function startGame(page, timeout = 30000) {
  await page.waitForSelector('#main-menu', { timeout })
  const open = await page.locator('#main-menu').evaluate(el => !el.classList.contains('hidden'))
  if (!open) return
  await page.click('#menu-start')
  await page.waitForFunction(() => document.getElementById('main-menu')?.classList.contains('hidden'), null, {
    timeout: 5000,
  })
}
