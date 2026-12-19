import { describe, expect, it } from 'vitest'
import courseJson from '../wembly-course.json'
import { loadCourse } from '../src/game/world'
import {
  PALETTE,
  PLAYABLE_MARGIN,
  addObject,
  beginEdit,
  createEditor,
  deleteObject,
  exportCourse,
  importCourse,
  nudge,
  redo,
  reorderGate,
  rotate,
  scaleBy,
  select,
  snapWorld,
  touchesTerrain,
  undo,
  updateCourse,
  updateLabel,
  updateProperties,
  updateTransform,
} from '../src/editor/model'

const course = loadCourse(courseJson)
const fresh = (): ReturnType<typeof createEditor> => createEditor(loadCourse(courseJson))

describe('snapWorld', () => {
  it('snaps to the grid when enabled and passes through when disabled', () => {
    expect(snapWorld(5.9, 4, true, 120)).toBe(4)
    expect(snapWorld(5.9, 4, false, 120)).toBeCloseTo(5.9, 10)
    expect(snapWorld(-5.9, 4, true, 120)).toBe(-4)
    expect(snapWorld(0, 4, true, 120)).toBe(0)
  })

  it('clamps into the playable area (field half-extent minus margin)', () => {
    const limit = 120 / 2 - PLAYABLE_MARGIN
    expect(snapWorld(1000, 4, false, 120)).toBe(limit)
    expect(snapWorld(-1000, 4, false, 120)).toBe(-limit)
    // Snap must not push the value back outside the clamp.
    expect(snapWorld(1000, 4, true, 120)).toBeLessThanOrEqual(limit)
    // Non-finite input falls back to the field centre.
    expect(snapWorld(Number.NaN, 4, true, 120)).toBe(0)
  })
})

describe('add / delete objects', () => {
  it('adds a snapped, in-bounds object with a unique id and label', () => {
    let state = fresh()
    const before = state.doc.objects.length
    state = addObject(state, 'rock', 6.2, -3.1)
    const added = state.doc.objects[state.doc.objects.length - 1]
    expect(state.doc.objects).toHaveLength(before + 1)
    expect(added.id).toMatch(/^rock-\d+$/)
    const ids = state.doc.objects.map(o => o.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(added.label).toBeTruthy()
    expect(state.selectedId).toBe(added.id)
    // Placed positions land on the 4-unit grid (snap is on by default).
    const wx = (added.transform.x - 0.5) * state.doc.bounds.width
    const wz = (added.transform.z - 0.5) * state.doc.bounds.depth
    expect(Math.abs(wx / 4 - Math.round(wx / 4))).toBeLessThan(1e-9)
    expect(Math.abs(wz / 4 - Math.round(wz / 4))).toBeLessThan(1e-9)
    expect(wx).toBeGreaterThanOrEqual(-(state.doc.bounds.width / 2 - PLAYABLE_MARGIN))
    expect(wz).toBeLessThanOrEqual(state.doc.bounds.depth / 2 - PLAYABLE_MARGIN)
  })

  it('appends placed gates to orderedGates and removes deleted gates from it', () => {
    let state = fresh()
    const gateCount = state.doc.objects.filter(o => o.type === 'gate').length
    state = addAt(state, 'gate', 10, 10)
    const added = state.doc.objects[state.doc.objects.length - 1]
    expect(state.doc.orderedGates).toContain(added.id)
    expect(state.doc.objects.filter(o => o.type === 'gate')).toHaveLength(gateCount + 1)
    const afterDelete = deleteObject(state, added.id)
    expect(afterDelete.doc.orderedGates).not.toContain(added.id)
    expect(afterDelete.selectedId).toBeNull()
  })

  it('refuses to delete locked objects and to move them', () => {
    let state = fresh()
    const locked = state.doc.objects.find(o => o.locked)
    expect(locked).toBeTruthy()
    const before = state.doc.objects.length
    const after = deleteObject(state, locked!.id)
    expect(after.doc.objects).toHaveLength(before)
    const moved = updateTransform(state, locked!.id, { x: 0, z: 0 })
    expect(moved.doc.objects.find(o => o.id === locked!.id)!.transform).toEqual(locked!.transform)
    expect(moved.undoStack).toHaveLength(state.undoStack.length)
  })
})

describe('updateTransform', () => {
  it('snaps, clamps, and normalizes positions', () => {
    let state = fresh()
    state = { ...state, snap: true, grid: 4 }
    state = updateTransform(state, 'crate-1', { x: 6.2, z: -3.1 })
    const t = state.doc.objects.find(o => o.id === 'crate-1')!.transform
    expect((t.x - 0.5) * state.doc.bounds.width).toBeCloseTo(8, 6) // world 6.2 → snap 8
    expect((t.z - 0.5) * state.doc.bounds.depth).toBeCloseTo(-4, 6) // world -3.1 → snap -4
    // Far out-of-bounds input clamps to the playable margin.
    const clamped = updateTransform(state, 'crate-1', { x: 5000, z: -5000 })
    const c = clamped.doc.objects.find(o => o.id === 'crate-1')!.transform
    const limitX = state.doc.bounds.width / 2 - PLAYABLE_MARGIN
    const limitZ = state.doc.bounds.depth / 2 - PLAYABLE_MARGIN
    expect(c.x).toBeCloseTo(limitX / state.doc.bounds.width + 0.5, 10)
    expect(c.z).toBeCloseTo(-limitZ / state.doc.bounds.depth + 0.5, 10)
  })

  it('rotates and scales with clamped scale bounds', () => {
    let state = fresh()
    state = rotate(state, 'crate-1', Math.PI / 2)
    expect(state.doc.objects.find(o => o.id === 'crate-1')!.transform.rotationY).toBeCloseTo(Math.PI / 2, 10)
    state = scaleBy(state, 'crate-1', 2)
    expect(state.doc.objects.find(o => o.id === 'crate-1')!.transform.scale).toBe(2)
    state = scaleBy(state, 'crate-1', 0.01) // drive below the floor
    expect(state.doc.objects.find(o => o.id === 'crate-1')!.transform.scale).toBeGreaterThanOrEqual(0.3)
  })

  it('live updates (history=false) do not touch the undo stack', () => {
    let state = fresh()
    const before = state.undoStack.length
    state = updateTransform(state, 'crate-1', { x: 1, z: 1 }, false)
    expect(state.undoStack).toHaveLength(before)
    expect(state.doc.objects.find(o => o.id === 'crate-1')!.transform.x).not.toBe(0.27)
  })

  it('nudge moves by world-space deltas', () => {
    let state = fresh()
    state = { ...state, snap: false }
    const startX = state.doc.objects.find(o => o.id === 'crate-1')!.transform.x
    state = nudge(state, 'crate-1', 1, 0)
    const endX = state.doc.objects.find(o => o.id === 'crate-1')!.transform.x
    expect((endX - startX) * state.doc.bounds.width).toBeCloseTo(1, 8)
  })
})

describe('undo / redo', () => {
  it('restores the previous document and honours redo', () => {
    let state = fresh()
    const originalCount = state.doc.objects.length
    state = addAt(state, 'rock', 12, 8)
    expect(state.doc.objects).toHaveLength(originalCount + 1)
    state = undo(state)
    expect(state.doc.objects).toHaveLength(originalCount)
    state = redo(state)
    expect(state.doc.objects).toHaveLength(originalCount + 1)
    state = undo(state)
    expect(state.doc.objects).toHaveLength(originalCount)
    expect(state.redoStack).toHaveLength(1)
  })

  it('a new edit clears the redo stack', () => {
    let state = fresh()
    state = addAt(state, 'rock', 12, 8)
    state = undo(state)
    expect(state.redoStack).toHaveLength(1)
    state = addAt(state, 'crate', 20, 20)
    expect(state.redoStack).toHaveLength(0)
  })

  it('beginEdit snapshots once for a whole drag gesture', () => {
    let state = fresh()
    const before = state.undoStack.length
    state = beginEdit(state)
    expect(state.undoStack).toHaveLength(before + 1)
    const snapshotLength = state.undoStack.length
    for (let i = 0; i < 10; i += 1) state = updateTransform(state, 'crate-1', { x: i, z: i }, false)
    expect(state.undoStack).toHaveLength(snapshotLength)
    state = undo(state)
    const restored = state.doc.objects.find(o => o.id === 'crate-1')!.transform
    expect(restored.x).toBeCloseTo(0.27, 10) // untouched original position
  })

  it('undo with an empty stack is a no-op', () => {
    const state = fresh()
    expect(undo(state)).toBe(state)
    expect(redo(state)).toBe(state)
  })

  it('keeps the selection valid across undo', () => {
    let state = fresh()
    state = addAt(state, 'rock', 12, 8)
    const newId = state.doc.objects[state.doc.objects.length - 1].id
    state = select(state, newId)
    state = undo(state)
    expect(state.selectedId).toBeNull()
  })
})

describe('gate order', () => {
  it('swaps gates up and down and stops at the ends', () => {
    let state = fresh()
    const gates = state.doc.objects.filter(o => o.type === 'gate').map(o => o.id)
    expect(gates.length).toBeGreaterThan(1)
    const orderBefore = [...state.doc.orderedGates]
    state = reorderGate(state, orderBefore[0], 1)
    expect(state.doc.orderedGates[1]).toBe(orderBefore[0])
    // Walk it back to the front, then refuse to go further up.
    state = reorderGate(state, orderBefore[0], -1)
    expect(state.doc.orderedGates).toEqual(orderBefore)
    const first = state.doc.orderedGates[0]
    expect(reorderGate(state, first, -1).doc.orderedGates).toEqual(orderBefore)
    const last = state.doc.orderedGates[state.doc.orderedGates.length - 1]
    expect(reorderGate(state, last, 1).doc.orderedGates).toEqual(orderBefore)
  })
})

describe('course-level edits', () => {
  it('edits name, seed, grass height and bounds while keeping the valley fixed', () => {
    let state = fresh()
    state = updateCourse(state, { name: 'Test Course', seed: 99, grassHeight: 5, bounds: { width: 80, depth: 120 } })
    expect(state.doc.name).toBe('Test Course')
    expect(state.doc.seed).toBe(99)
    expect(state.doc.grassHeight).toBe(2) // clamped to max 2
    expect(state.doc.bounds).toEqual({ width: 80, depth: 120 })
    expect(state.doc.valley.fixed).toBe(true)
  })

  it('never lets the valley become unfixed', () => {
    let state = fresh()
    state = updateCourse(state, { valley: { x: 0.5, z: 0.5, width: 0.4, depth: 0.4 } })
    expect(state.doc.valley.fixed).toBe(true)
  })
})

describe('inspector edits', () => {
  it('updates labels and properties immutably', () => {
    const state = fresh()
    const labelled = updateLabel(state, 'crate-1', 'My Crate')
    expect(labelled.doc.objects.find(o => o.id === 'crate-1')!.label).toBe('My Crate')
    expect(state.doc.objects.find(o => o.id === 'crate-1')!.label).toBe('Crate 1')

    const withProps = updateProperties(labelled, 'crate-1', { collision: 'trigger', hp: 3 })
    expect(withProps.doc.objects.find(o => o.id === 'crate-1')!.properties).toEqual({
      collision: 'trigger',
      hp: 3,
    })
    // Both edits are undoable independently.
    expect(withProps.undoStack).toHaveLength(2)
  })

  it('starts from the bundled course exactly as loaded', () => {
    expect(fresh().doc).toEqual(course)
  })
})

describe('serialization', () => {
  it('export → import round-trips through loadCourse unchanged', () => {
    let state = fresh()
    state = addAt(state, 'nap-man', 30, 40)
    state = updateCourse(state, { seed: 4242 })
    const reimported = importCourse(state, exportCourse(state))
    expect(reimported.doc).toEqual(state.doc)
  })

  it('import rejects malformed JSON loudly', () => {
    const state = fresh()
    expect(() => importCourse(state, '{ not json')).toThrow()
    expect(() => importCourse(state, '"a string"')).toThrow()
  })
})

describe('touchesTerrain', () => {
  it('flags terrain-affecting changes and ignores pure object moves', () => {
    let state = fresh()
    const moved = updateTransform(state, 'crate-1', { x: 0.5, z: 0.5 })
    expect(touchesTerrain(state.doc, moved.doc)).toBe(false)
    const reseeded = updateCourse(state, { seed: state.doc.seed + 1 })
    expect(touchesTerrain(state.doc, reseeded.doc)).toBe(true)
    const zoned = addAt(state, 'slope-zone', 40, 40)
    expect(touchesTerrain(state.doc, zoned.doc)).toBe(true)
    const resized = updateCourse(state, { bounds: { width: 140, depth: 90 } })
    expect(touchesTerrain(state.doc, resized.doc)).toBe(true)
    const grown = updateCourse(state, { grassHeight: state.doc.grassHeight + 0.1 })
    expect(touchesTerrain(state.doc, grown.doc)).toBe(true)
  })
})

describe('palette', () => {
  it('covers every placeable type from the spec, including the four tree types', () => {
    expect(PALETTE).toEqual([
      'gate',
      'chair',
      'bicycle',
      'crate',
      'rock',
      'nap-man',
      'fallen-tree',
      'fallen-tree-with-jump',
      'big-tree',
      'small-tree',
      'slope-zone',
    ])
  })
})

// --- helpers -----------------------------------------------------------------

function addAt(
  state: ReturnType<typeof createEditor>,
  type: (typeof PALETTE)[number],
  x: number,
  z: number,
): ReturnType<typeof createEditor> {
  return addObject(state, type, x, z)
}
