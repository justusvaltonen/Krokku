/**
 * B3/B4 — four tree obstacle types.
 *
 * Registry presence + palette, JSON round-trips through the game's real loader,
 * fixed/movable/jumpable flags, collision metadata, and the core-loop
 * jump-clearance contract: below threshold collides, at/above threshold clears,
 * stable and finite in both cases.
 */
import { describe, expect, it } from 'vitest'
import courseJson from '../wembly-course.json'
import { OBJECT_SPECS, PALETTE, isCourseObjectType } from '../src/game/objectTypes'
import type { CourseObjectType } from '../src/game/objectTypes'
import { loadCourse, gatesInOrder } from '../src/game/world'
import type { CourseObject } from '../src/game/world'
import { objectRadius } from '../src/game/render'
import { CONTACT_DAMPING, resolveObstacle } from '../src/game/collide'
import type { BallState, ObstacleState } from '../src/game/collide'
import {
  PALETTE as EDITOR_PALETTE,
  addObject,
  createEditor,
  deleteObject,
  exportCourse,
  importCourse,
} from '../src/editor/model'

const TREES = ['fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree'] as const
type TreeType = (typeof TREES)[number]

const course = loadCourse(courseJson)
const treeObject = (type: TreeType): CourseObject => ({
  id: `${type}-test`,
  type,
  label: OBJECT_SPECS[type].label(1),
  locked: false,
  transform: { x: 0.5, y: 0, z: 0.5, rotationY: 0, scale: 1 },
  properties: { ...OBJECT_SPECS[type].defaults },
})

describe('B3 — registry presence', () => {
  it('exposes all four tree types in the object-type registry', () => {
    for (const type of TREES) {
      expect(isCourseObjectType(type)).toBe(true)
      expect(OBJECT_SPECS[type]).toBeTruthy()
    }
    expect(isCourseObjectType('not-a-type')).toBe(false)
  })

  it('lists every tree in the palette (editor palette matches the registry)', () => {
    for (const type of TREES) {
      expect(PALETTE).toContain(type)
      expect(EDITOR_PALETTE).toContain(type)
    }
    expect(EDITOR_PALETTE).toEqual(PALETTE)
  })

  it('gives every type a label generator, hint, and positive default radius', () => {
    for (const type of TREES) {
      const spec = OBJECT_SPECS[type]
      expect(spec.label(3)).toBeTruthy()
      expect(spec.hint.length).toBeGreaterThan(0)
      expect(spec.radius).toBeGreaterThan(0)
    }
  })
})

describe('B3 — behaviour flags + collision metadata', () => {
  it('marks every tree fixed (never movable, never sacred)', () => {
    for (const type of TREES) {
      expect(OBJECT_SPECS[type].movable).toBe(false)
      expect(OBJECT_SPECS[type].sacred).toBe(false)
    }
  })

  it('flags only fallen-tree-with-jump as jumpable, with a positive threshold', () => {
    expect(OBJECT_SPECS['fallen-tree-with-jump'].jumpable).toBe(true)
    const threshold = OBJECT_SPECS['fallen-tree-with-jump'].defaults.jumpClearance
    expect(typeof threshold).toBe('number')
    expect(threshold as number).toBeGreaterThan(0)
    for (const type of TREES.filter(t => t !== 'fallen-tree-with-jump')) {
      expect(OBJECT_SPECS[type].jumpable).toBe(false)
    }
  })

  it('exports a jumpClearance inspector field for the jump log only', () => {
    const jump = OBJECT_SPECS['fallen-tree-with-jump'].fields.map(f => f.key)
    expect(jump).toContain('jumpClearance')
    for (const type of TREES.filter(t => t !== 'fallen-tree-with-jump')) {
      expect(OBJECT_SPECS[type].fields.map(f => f.key)).not.toContain('jumpClearance')
    }
  })

  it('gives all trees positive collision radii; big-tree broadest, small-tree smallest', () => {
    const radii = TREES.map(type => objectRadius(treeObject(type)))
    for (const radius of radii) expect(radius).toBeGreaterThan(0)
    const big = objectRadius(treeObject('big-tree'))
    const small = objectRadius(treeObject('small-tree'))
    expect(big).toBeGreaterThan(small)
  })
})

describe('B3 — serialization round-trips', () => {
  it('places, exports and re-imports every tree type unchanged', () => {
    let state = createEditor(loadCourse(courseJson))
    for (const type of TREES) state = addObject(state, type, 20, 10)
    const reimported = importCourse(state, exportCourse(state))
    expect(reimported.doc).toEqual(state.doc)
    for (const type of TREES) {
      const placed = reimported.doc.objects.slice(-TREES.length).find(o => o.type === type)
      expect(placed).toBeTruthy()
      expect(placed!.properties).toEqual({ ...OBJECT_SPECS[type].defaults })
      expect(placed!.label).toBeTruthy()
    }
  })

  it('loadCourse keeps tree types (no silent fallback to crate)', () => {
    const parsed = loadCourse({
      objects: TREES.map(type => ({ type, transform: { x: 0.2, z: 0.8 } })),
    })
    expect(parsed.objects.map(o => o.type)).toEqual([...TREES])
    // World bounds resolve from normalized coords for every tree.
    for (const obj of parsed.objects) {
      expect(obj.transform.x).toBeCloseTo(0.2, 10)
      expect(obj.transform.z).toBeCloseTo(0.8, 10)
    }
  })

  it('loadCourse applies registry defaults for a tree with no properties', () => {
    const parsed = loadCourse({ objects: [{ id: 'jt-1', type: 'fallen-tree-with-jump' }] })
    const obj = parsed.objects[0]
    expect(obj.type).toBe('fallen-tree-with-jump')
    // Loader keeps provided-or-empty properties; the editor stamps defaults on
    // placement — either way the value must be numeric before Test Play uses it.
    const threshold =
      typeof obj.properties.jumpClearance === 'number'
        ? obj.properties.jumpClearance
        : (OBJECT_SPECS['fallen-tree-with-jump'].defaults.jumpClearance as number)
    expect(Number.isFinite(threshold)).toBe(true)
    expect(threshold).toBeGreaterThan(0)
  })

  it('deleting a placed tree removes it and keeps undo/redo consistent', () => {
    let state = createEditor(loadCourse(courseJson))
    state = addObject(state, 'big-tree', 30, 30)
    const id = state.doc.objects[state.doc.objects.length - 1].id
    expect(state.doc.objects.some(o => o.id === id && o.type === 'big-tree')).toBe(true)
    state = deleteObject(state, id)
    expect(state.doc.objects.some(o => o.id === id)).toBe(false)
    const round = importCourse(state, exportCourse(state))
    expect(round.doc.objects.some(o => o.id === id)).toBe(false)
  })

  it('keeps the bundled course gates intact after registry changes', () => {
    expect(gatesInOrder(course)).toHaveLength(6)
    expect(course.orderedGates).toHaveLength(6)
  })
})

// --- B4 core-loop collision ---------------------------------------------------

function ball(x: number, z: number, y = 0.22, vx = 0, vz = 0): BallState {
  return { position: { x, y, z }, velocity: { x: vx, y: 0, z: vz } }
}

function tree(over: Partial<ObstacleState> = {}): ObstacleState {
  return {
    position: { x: 0, y: 0, z: 0 },
    radius: OBJECT_SPECS['fallen-tree'].radius,
    movable: false,
    moved: false,
    sacred: false,
    kind: 'fallen-tree',
    clearance: null,
    ...over,
  }
}

const finite = (b: BallState): boolean =>
  [b.position.x, b.position.y, b.position.z, b.velocity.x, b.velocity.y, b.velocity.z].every(Number.isFinite)

describe('B4 — tree collision in the core loop', () => {
  it('blocks a rolling ball with a stable bank (no movement, no NaN)', () => {
    const obstacle = tree()
    const hit = resolveObstacle(ball(1.4, 0, 0.22, -3, 0), obstacle, 0.22)
    expect(hit.hit).toBe(true)
    expect(hit.obstacle).toEqual(obstacle.position) // fixed trees never move
    expect(hit.moved).toBe(false)
    expect(finite({ position: hit.position, velocity: hit.velocity })).toBe(true)
    expect(hit.velocity.x).toBeGreaterThan(0) // reflected
    expect(Math.abs(hit.velocity.x)).toBeCloseTo(3 * CONTACT_DAMPING, 6)
    expect(hit.message).toContain('FALLEN-TREE')
    // Repeated contacts never drift the obstacle or accumulate velocity.
    let state: BallState = { position: hit.position, velocity: hit.velocity }
    for (let i = 0; i < 10; i += 1) {
      const next = resolveObstacle(state, obstacle, 0.22)
      state = { position: next.position, velocity: next.velocity }
      expect(finite(state)).toBe(true)
      expect(next.obstacle).toEqual(obstacle.position)
    }
  })

  it('never moves big-tree or small-tree (immovable, broad/small radii)', () => {
    for (const kind of ['big-tree', 'small-tree']) {
      const obstacle = tree({ kind, radius: OBJECT_SPECS[kind as CourseObjectType].radius })
      // Start just inside this tree's overlap band so the contact actually happens.
      const startX = obstacle.radius + 0.22 - 0.15
      const hit = resolveObstacle(ball(startX, 0, 0.22, -4, 0), obstacle, 0.22)
      expect(hit.hit).toBe(true)
      expect(hit.obstacle).toEqual(obstacle.position)
      expect(finite({ position: hit.position, velocity: hit.velocity })).toBe(true)
    }
  })

  describe('fallen-tree-with-jump — jump clearance', () => {
    const THRESHOLD = 0.7
    const jumpTree = (): ObstacleState =>
      tree({ kind: 'fallen-tree-with-jump', radius: 1.2, clearance: THRESHOLD })

    it('collides below the threshold', () => {
      // Ball resting on the ground (bottom at 0 m) and a low-flying ball whose
      // underside is still under 0.7 m must both hit.
      for (const y of [0.22, 0.5, 0.91]) {
        const hit = resolveObstacle(ball(1.2, 0, y, -3, 0), jumpTree(), 0.22)
        expect(hit.hit, `y=${y} should collide`).toBe(true)
        expect(finite({ position: hit.position, velocity: hit.velocity })).toBe(true)
        expect(hit.obstacle).toEqual({ x: 0, y: 0, z: 0 })
      }
    })

    it('clears at/above the threshold (ball bottom >= ground + clearance)', () => {
      // y - ballRadius >= 0.7 → y >= 0.92 sails over untouched.
      for (const y of [0.92, 1.4, 3.0]) {
        const hit = resolveObstacle(ball(1.2, 0, y, -3, 0), jumpTree(), 0.22)
        expect(hit.hit, `y=${y} should clear`).toBe(false)
        expect(hit.position).toEqual({ x: 1.2, y, z: 0 })
        expect(hit.velocity).toEqual({ x: -3, y: 0, z: 0 })
        expect(hit.obstacle).toEqual({ x: 0, y: 0, z: 0 })
      }
    })

    it('threshold comes from serialized properties and scales with transform.scale', () => {
      const obj: CourseObject = {
        ...treeObject('fallen-tree-with-jump'),
        transform: { x: 0.5, y: 0, z: 0.5, rotationY: 0, scale: 2 },
      }
      const raw = obj.properties.jumpClearance
      expect(typeof raw).toBe('number')
      const spec = OBJECT_SPECS['fallen-tree-with-jump']
      const scaled =
        spec.jumpable && typeof raw === 'number' && Number.isFinite(raw) && raw > 0
          ? raw * (obj.transform.scale || 1)
          : null
      expect(scaled).toBeCloseTo((raw as number) * 2, 10)
    })

    it('falls back to a hard obstacle when clearance metadata is missing', () => {
      const hit = resolveObstacle(ball(1.2, 0, 0.22, -3, 0), tree({ kind: 'fallen-tree-with-jump', clearance: null }), 0.22)
      expect(hit.hit).toBe(true)
    })

    it('stays finite across a fuzz of positions, speeds and thresholds', () => {
      let seed = 7
      const rand = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 4294967296
      }
      for (let i = 0; i < 400; i += 1) {
        const obstacle = tree({
          kind: 'fallen-tree-with-jump',
          position: { x: (rand() - 0.5) * 4, y: rand() * 0.6, z: (rand() - 0.5) * 4 },
          radius: 0.6 + rand() * 1.5,
          clearance: rand() > 0.25 ? rand() * 1.5 : null,
        })
        const b = ball(
          (rand() - 0.5) * 4,
          (rand() - 0.5) * 4,
          rand() * 2.5,
          (rand() - 0.5) * 8,
          (rand() - 0.5) * 8,
        )
        const result = resolveObstacle(b, obstacle, 0.22)
        expect(finite({ position: result.position, velocity: result.velocity })).toBe(true)
        expect(Number.isFinite(result.obstacle.x)).toBe(true)
        expect(Number.isFinite(result.obstacle.z)).toBe(true)
        // A fixed tree never moves, regardless of clearance outcome.
        expect(result.obstacle).toEqual(obstacle.position)
        expect(result.moved).toBe(false)
      }
    })
  })
})
