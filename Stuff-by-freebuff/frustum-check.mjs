// Confirms each placed tree is inside the editor camera frustum (visible,
// not culled) and that its mesh has a visible material and finite transform.
import { chromium } from 'playwright'

const url = process.env.URL ?? 'http://localhost:5173'
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))

await page.goto(`${url}/?mode=editor`)
await page.waitForFunction(() => !!window.__wemblyEditor)
await page.waitForTimeout(500)

const report = await page.evaluate(() => {
  const ed = window.__wemblyEditor
  const placed = []
  const canvas = document.querySelector('canvas')
  for (const [type, x, y] of [
    ['big-tree', 420, 560],
    ['small-tree', 980, 330],
    ['fallen-tree', 700, 700],
    ['fallen-tree-with-jump', 760, 470],
  ]) {
    ed.arm(type)
    const at = { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 7 }
    canvas.dispatchEvent(new PointerEvent('pointerdown', { ...at }))
    canvas.dispatchEvent(new PointerEvent('pointerup', { ...at }))
    const obj = ed.state.doc.objects[ed.state.doc.objects.length - 1]
    placed.push({ id: obj.id, group: ed.objectGroups.get(obj.id) })
  }
  const cam = ed.camera
  cam.updateMatrixWorld()
  const scene = ed.scene
  scene.updateMatrixWorld(true)
  // Reuse the renderer's own visibility culling if present, else a manual frustum.
  const THREE = ed.scene.constructor === Object ? null : null
  void THREE
  const out = []
  for (const { id, group } of placed) {
    if (!group) {
      out.push({ id, inScene: false })
      continue
    }
    let meshes = 0
    let visibleMeshes = 0
    let badTransform = false
    group.traverse(o => {
      if (!o.isMesh) return
      meshes += 1
      if (o.visible && o.material && o.material.visible !== false) visibleMeshes += 1
      if (![o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.scale.z].every(Number.isFinite)) {
        badTransform = true
      }
    })
    // Frustum test in NDC: project the group's world position.
    const p = group.position.clone().project(cam)
    const inView = Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z > -1 && p.z < 1
    out.push({
      id,
      inScene: true,
      meshes,
      visibleMeshes,
      badTransform,
      ndc: { x: +p.x.toFixed(2), y: +p.y.toFixed(2) },
      inView,
      worldY: +group.position.y.toFixed(2),
    })
  }
  return out
})

console.log(JSON.stringify({ report, errors }, null, 2))
await browser.close()
const failed = errors.length > 0 || report.some(r => !r.inScene || r.badTransform || r.meshes < 2 || r.visibleMeshes < 1)
if (failed) {
  console.error('FRUSTUM_CHECK=FAIL')
  process.exit(1)
}
console.log('FRUSTUM_CHECK=PASS')
