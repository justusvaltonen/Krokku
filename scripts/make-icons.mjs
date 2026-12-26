/**
 * Draw the Wembly home-screen icons into public/icons/ (192 + 512 PNG).
 * The art sits inside the central safe zone so the same icons work as
 * `any maskable`. Run with: node scripts/make-icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = 'public/icons'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()

async function icon(size) {
  const dataUrl = await page.evaluate(s => {
    const c = document.createElement('canvas')
    c.width = s
    c.height = s
    const g = c.getContext('2d')
    // Full-bleed dark green background with a warm glow.
    g.fillStyle = '#1b2425'
    g.fillRect(0, 0, s, s)
    const glow = g.createRadialGradient(s * 0.5, s * 0.42, s * 0.04, s * 0.5, s * 0.5, s * 0.62)
    glow.addColorStop(0, 'rgba(255, 211, 92, 0.3)')
    glow.addColorStop(1, 'rgba(27, 36, 37, 0)')
    g.fillStyle = glow
    g.fillRect(0, 0, s, s)
    // Grass.
    g.fillStyle = '#2c6b4f'
    g.beginPath()
    g.ellipse(s * 0.5, s * 0.84, s * 0.42, s * 0.14, 0, 0, Math.PI * 2)
    g.fill()
    // Gold croquet gate (arch).
    g.strokeStyle = '#ffd35c'
    g.lineWidth = s * 0.07
    g.lineCap = 'round'
    g.beginPath()
    g.arc(s * 0.5, s * 0.58, s * 0.19, Math.PI, 0)
    g.stroke()
    g.beginPath()
    g.moveTo(s * 0.31, s * 0.58)
    g.lineTo(s * 0.31, s * 0.72)
    g.moveTo(s * 0.69, s * 0.58)
    g.lineTo(s * 0.69, s * 0.72)
    g.stroke()
    // Coral ball rolling through the gate.
    const bx = s * 0.5
    const by = s * 0.72
    const br = s * 0.13
    g.fillStyle = '#ff7a5c'
    g.beginPath()
    g.arc(bx, by, br, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    g.lineWidth = s * 0.022
    g.beginPath()
    g.arc(bx, by, br * 0.62, -0.4, Math.PI * 0.95)
    g.stroke()
    g.fillStyle = 'rgba(255, 255, 255, 0.55)'
    g.beginPath()
    g.arc(bx - br * 0.35, by - br * 0.4, br * 0.2, 0, Math.PI * 2)
    g.fill()
    return c.toDataURL('image/png')
  }, size)
  const bytes = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
  writeFileSync(`${OUT}/icon-${size}.png`, bytes)
  console.log(`wrote ${OUT}/icon-${size}.png (${bytes.length} bytes)`)
}

await icon(192)
await icon(512)
await browser.close()
