import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import courseJson from '../wembly-course.json'
import { loadCourse } from '../src/game/world'
import type { CourseObject } from '../src/game/world'
import {
  addObject,
  createEditor,
  exportCourse,
  importCourse,
  select,
  setJumpOverlay,
  updateProperties,
  updateTransform,
} from '../src/editor/model'
import type { EditorState } from '../src/editor/model'
import {
  createJumpIndicator,
  isJumpObject,
  jumpOverlayVisible,
  jumpThreshold,
  jumpThresholdLabel,
  rawJumpClearance,
} from '../src/editor/jumpOverlay'

const fresh = (): EditorState => createEditor(loadCourse(courseJson))

/** Place a jump log and return it (defaults from OBJECT_SPECS: jumpClearance 0.7, scale 1). */
const withJump = (state = fresh()): { state: EditorState; obj: CourseObject } => {
  const next = addObject(state, 'fallen-tree-with-jump', 0, 0)
  const obj = next.doc.objects.find(o => o.type === 'fallen-tree-with-jump')!
  return { state: next, obj }
}

describe('threshold math (mirrors game physics: raw × scale)', () => {
  it('recognizes only fallen-tree-with-jump', () => {
    const { obj } = withJump()
    expect(isJumpObject(obj)).toBe(true)
    expect(isJumpObject({ ...obj, type: 'big-tree' })).toBe(false)
    expect(isJumpObject(null)).toBe(false)
    expect(isJumpObject(undefined)).toBe(false)
  })

  it('reads the authored raw clearance, rejecting missing/invalid values', () => {
    const { obj } = withJump()
    expect(rawJumpClearance(obj)).toBe(0.7)
    expect(rawJumpClearance({ ...obj, properties: { ...obj.properties, jumpClearance: 0 } })).toBeNull()
    expect(rawJumpClearance({ ...obj, properties: { ...obj.properties, jumpClearance: -1 } })).toBeNull()
    expect(rawJumpClearance({ ...obj, properties: { ...obj.properties, jumpClearance: 'abc' } })).toBeNull()
    expect(rawJumpClearance({ ...obj, properties: {} })).toBeNull()
    expect(rawJumpClearance({ ...obj, properties: { jumpClearance: 1.25 } })).toBe(1.25)
  })

  it('multiplies raw × scale for the world threshold', () => {
    const { state, obj } = withJump()
    expect(jumpThreshold(obj)).toBeCloseTo(0.7, 10)
    const scaled = updateTransform(state, obj.id, { scale: 2 })
    expect(jumpThreshold(scaled.doc.objects.find(o => o.id === obj.id)!)).toBeCloseTo(1.4, 10)
    const half = updateTransform(state, obj.id, { scale: 0.5 })
    expect(jumpThreshold(half.doc.objects.find(o => o.id === obj.id)!)).toBeCloseTo(0.35, 10)
  })

  it('never clears (null) when the raw value is invalid, at any scale', () => {
    const { state, obj } = withJump()
    const broken = updateProperties(state, obj.id, { jumpClearance: 0 })
    const brokenObj = broken.doc.objects.find(o => o.id === obj.id)!
    expect(jumpThreshold(brokenObj)).toBeNull()
    const scaled = updateTransform(broken, obj.id, { scale: 3 })
    expect(jumpThreshold(scaled.doc.objects.find(o => o.id === obj.id)!)).toBeNull()
  })

  it('formats the numeric label, including the scale composition', () => {
    const { state, obj } = withJump()
    expect(jumpThresholdLabel(obj)).toBe('≥ 0.70 m')
    const scaled = updateTransform(state, obj.id, { scale: 2 })
    expect(jumpThresholdLabel(scaled.doc.objects.find(o => o.id === obj.id)!)).toBe('≥ 1.40 m (0.70 × 2.00)')
    const broken = updateProperties(state, obj.id, { jumpClearance: -3 })
    expect(jumpThresholdLabel(broken.doc.objects.find(o => o.id === obj.id)!)).toContain('ALWAYS COLLIDES')
  })
})

describe('visibility rules', () => {
  it('shows only for a selected jump object while the overlay is on', () => {
    const { state, obj } = withJump()
    const tree = state.doc.objects.find(o => o.type === 'big-tree')!
    expect(jumpOverlayVisible(obj, true)).toBe(true)
    expect(jumpOverlayVisible(obj, false)).toBe(false)
    expect(jumpOverlayVisible(tree, true)).toBe(false)
    expect(jumpOverlayVisible(null, true)).toBe(false)
    // Selecting it in the editor model makes it the selected object.
    const selected = select(state, obj.id)
    const selectedObj = selected.doc.objects.find(o => o.id === selected.selectedId)!
    expect(jumpOverlayVisible(selectedObj, selected.jumpOverlay)).toBe(true)
    // Toggling the overlay off hides it even while selected.
    expect(jumpOverlayVisible(selectedObj, setJumpOverlay(selected, false).jumpOverlay)).toBe(false)
  })

  it('setJumpOverlay flips only the UI flag (no doc/history side effects)', () => {
    const state = fresh()
    expect(state.jumpOverlay).toBe(true)
    const off = setJumpOverlay(state, false)
    expect(off.jumpOverlay).toBe(false)
    expect(off.doc).toBe(state.doc)
    expect(off.undoStack).toBe(state.undoStack)
    expect(off.redoStack).toBe(state.redoStack)
    expect(setJumpOverlay(off, true).jumpOverlay).toBe(true)
  })
})

describe('serialization', () => {
  it('round-trips through export/import with the threshold intact', () => {
    const { state, obj } = withJump()
    const edited = updateTransform(state, obj.id, { scale: 1.5 })
    const reloaded = importCourse(fresh(), exportCourse(edited))
    const restored = reloaded.doc.objects.find(o => o.id === obj.id)!
    expect(restored.type).toBe('fallen-tree-with-jump')
    expect(jumpThreshold(restored)).toBeCloseTo(1.05, 10)
    expect(jumpThresholdLabel(restored)).toBe('≥ 1.05 m (0.70 × 1.50)')
  })
})

describe('indicator geometry (injectable label factory — no DOM)', () => {
  type Made = { sprite: THREE.Sprite; text: string; color: string }
  const made: Made[] = []
  const makeLabel = (text: string, color: string): THREE.Sprite => {
    const sprite = new THREE.Sprite()
    sprite.name = text
    made.push({ sprite, text, color })
    return sprite
  }

  it('builds column + base + cap + label parts', () => {
    made.length = 0
    const indicator = createJumpIndicator(makeLabel)
    // Column ×2 + base + cap are built eagerly; the label sprite is lazy.
    expect(indicator.group.children).toHaveLength(4)
    expect(indicator.group.getObjectByName('base')).toBeTruthy()
    expect(indicator.group.getObjectByName('cap')).toBeTruthy()
    expect(indicator.group.getObjectByName('label')).toBeUndefined()
    indicator.setThreshold(0.7, '≥ 0.70 m')
    expect(indicator.group.getObjectByName('label')).toBeTruthy()
    expect(made).toHaveLength(1)
    indicator.dispose()
  })

  it('setThreshold scales the column, moves the cap/label, and keeps the label cached', () => {
    made.length = 0
    const indicator = createJumpIndicator(makeLabel)
    indicator.setThreshold(0.7, '≥ 0.70 m')
    const column = indicator.group.children[0] as THREE.Mesh
    expect(column.scale.y).toBe(0.7)
    expect(indicator.group.getObjectByName('cap')!.position.y).toBeCloseTo(0.72, 10)
    expect(indicator.group.getObjectByName('label')!.position.y).toBeCloseTo(1.35, 10)

    const firstLabel = indicator.group.getObjectByName('label')
    // Same text → same sprite instance (no per-frame rebuilds).
    indicator.setThreshold(0.9, '≥ 0.70 m')
    expect(indicator.group.getObjectByName('label')).toBe(firstLabel)
    expect(made).toHaveLength(1)
    // New text → rebuilt sprite, old one detached.
    indicator.setThreshold(0.9, '≥ 0.90 m')
    expect(indicator.group.getObjectByName('label')).not.toBe(firstLabel)
    expect(firstLabel!.parent).toBeNull()
    expect(made).toHaveLength(2)
    expect(made[1].color).toBe('#ffe2b0')
    indicator.dispose()
  })

  it('null threshold renders the red always-collides state at a fallback height', () => {
    made.length = 0
    const indicator = createJumpIndicator(makeLabel)
    indicator.setThreshold(null, 'ALWAYS COLLIDES — no jump clearance')
    const column = indicator.group.children[0] as THREE.Mesh
    const material = column.material as THREE.MeshBasicMaterial
    expect(column.scale.y).toBe(1.1)
    expect(material.color.getHex()).toBe(0xff6b5e)
    expect(made[0].color).toBe('#ff9a90')
    // Back to a real threshold → mint again.
    indicator.setThreshold(0.7, '≥ 0.70 m')
    expect(material.color.getHex()).toBe(0x8be8af)
    indicator.dispose()
  })

  it('dispose detaches the indicator from its parent', () => {
    const indicator = createJumpIndicator(makeLabel)
    const host = new THREE.Group()
    host.add(indicator.group)
    indicator.dispose()
    expect(indicator.group.parent).toBeNull()
  })
})
