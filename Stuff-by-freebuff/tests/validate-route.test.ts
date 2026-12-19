import { describe, expect, it } from 'vitest'
import courseJson from '../wembly-course.json'
import { loadCourse, gatesInOrder } from '../src/game/world'
import type { CourseObject, CourseObjectType, WemblyCourse } from '../src/game/world'
import { MAX_JUMP_CLEARANCE, validateRoute } from '../src/editor/validateRoute'

// --- fixture ---------------------------------------------------------------
// One gate dead centre of a 120×80 field. World waypoints:
//   START = (-45.6, 28.8) · G1 = (0, 0) · FINISH = (45.6, -28.8)
// A vertical wall at x = -22.8 (half-way to G1) spanning the full field depth
// separates START from G1/FINISH. Big-tree inflation is
// 2.4 + 0.22 + 0.1 = 2.72 m, so trees 4 m apart seal it; deleting any one
// leaves a 2.56 m opening — well over the ball's width.

const START = { x: -45.6, z: 28.8 }
const GATE = { x: 0, z: 0 }
const FINISH = { x: 45.6, z: -28.8 }

const toNorm = (p: { x: number; z: number }) => ({ x: p.x / 120 + 0.5, z: p.z / 80 + 0.5 })

function obj(
  id: string,
  type: CourseObjectType,
  world: { x: number; z: number },
  properties: Record<string, unknown> = {},
  scale = 1,
): CourseObject {
  const n = toNorm(world)
  return {
    id,
    type,
    label: id,
    locked: false,
    transform: { x: n.x, y: 0, z: n.z, rotationY: 0, scale },
    properties,
  }
}

function course(objects: CourseObject[]): WemblyCourse {
  return {
    version: 1,
    name: 'Fixture',
    bounds: { width: 120, depth: 80 },
    seed: 1,
    grassHeight: 0.9,
    valley: { x: 0.5, z: 0.5, width: 0.6, depth: 0.6, fixed: true },
    objects: [obj('g1', 'gate', GATE, { width: 3.2 }), ...objects],
    orderedGates: ['g1'],
  }
}

/** Wall of big trees at x = -22.8, z = -38…38 step 4 (20 trees, sealed). */
function wall(extras: Record<string, { z: number; replace?: CourseObject }> = {}): CourseObject[] {
  const trees: CourseObject[] = []
  for (let k = 0; k < 20; k += 1) {
    const z = -38 + k * 4
    const id = `w${k}`
    const override = extras[id]
    if (override?.replace) {
      trees.push(override.replace)
      continue
    }
    trees.push(obj(id, 'big-tree', { x: -22.8, z }))
  }
  return trees
}

// --- tests -----------------------------------------------------------------

describe('validateRoute — bundled default course', () => {
  const bundled = loadCourse(courseJson)

  it('is open: every waypoint reachable, terrain finite', () => {
    const result = validateRoute(bundled)
    expect(result.status).toBe('open')
    expect(result.blocking).toEqual([])
    expect(result.terrainOk).toBe(true)
    expect(result.segments.length).toBe(gatesInOrder(bundled).length + 1)
    expect(result.segments[0].from).toBe('START')
    expect(result.segments[result.segments.length - 1].to).toBe('FINISH')
    expect(result.segments.every(s => s.status === 'open')).toBe(true)
  })
})

describe('validateRoute — reachability verdicts', () => {
  it('reports an untouched course as open', () => {
    const result = validateRoute(course([]))
    expect(result.status).toBe('open')
    expect(result.blocking).toEqual([])
    expect(result.segments.every(s => s.status === 'open')).toBe(true)
  })

  it('lets the route go around a lone obstacle on the straight line', () => {
    // A single tree in open field does NOT block every viable route.
    const result = validateRoute(course([obj('t1', 'big-tree', { x: -22.8, z: 14.4 })]))
    expect(result.status).toBe('open')
    expect(result.blocking).toEqual([])
  })

  it('blocks when a sealed wall of trees separates START from the gates', () => {
    const result = validateRoute(course(wall()))
    expect(result.status).toBe('blocked')
    expect(result.terrainOk).toBe(true)
    expect(result.segments[0].status).toBe('blocked')
    expect(result.blocking.length).toBeGreaterThan(0)
    // Blocking ids are unique wall trees on the affected segment's line.
    expect(new Set(result.blocking.map(b => b.id)).size).toBe(result.blocking.length)
    for (const b of result.blocking) expect(b.type).toBe('big-tree')
  })

  it('calls a wall with a valid jump log difficult: rolling closed, jump route open', () => {
    const jumpLog = obj('jump-gap', 'fallen-tree-with-jump', { x: -22.8, z: 14 }, { jumpClearance: 0.7 })
    const result = validateRoute(course(wall({ w13: { z: 14, replace: jumpLog } })))
    expect(result.status).toBe('difficult')
    expect(result.blocking).toEqual([])
    expect(result.segments[0].status).toBe('difficult')
    expect(result.segments[0].jumpCleared.map(b => b.id)).toEqual(['jump-gap'])
    expect(result.segments[0].rolling.map(b => b.id)).toContain('jump-gap')
  })

  it('blocks a wall whose jump log threshold is beyond reachable ball height', () => {
    const skyHigh = obj('jump-high', 'fallen-tree-with-jump', { x: -22.8, z: 14 }, { jumpClearance: 99 })
    const result = validateRoute(course(wall({ w13: { z: 14, replace: skyHigh } })))
    expect(result.status).toBe('blocked')
    expect(result.blocking.map(b => b.id)).toEqual(['jump-high'])
    expect(result.segments[0].unjumpable.map(b => b.id)).toEqual(['jump-high'])
  })

  it('keeps the reachable-jump ceiling between the default and absurd clearances', () => {
    expect(MAX_JUMP_CLEARANCE).toBeGreaterThan(0.7)
    expect(MAX_JUMP_CLEARANCE).toBeLessThan(99)
  })

  it('derives blocking ids without duplicates from overlapping placements', () => {
    const overlapping = obj('w-extra', 'small-tree', { x: -22.8, z: 14.4 })
    const result = validateRoute(course([...wall(), overlapping]))
    expect(result.status).toBe('blocked')
    expect(result.blocking.map(b => b.id)).toEqual(['w13', 'w-extra'])
    expect(new Set(result.blocking.map(b => b.id)).size).toBe(result.blocking.length)
  })

  it('ignores non-colliding types (gates, slope-zones)', () => {
    const result = validateRoute(
      course([
        obj('g2', 'gate', { x: -22.8, z: 14.4 }),
        obj('s1', 'slope-zone', { x: -22.8, z: 14.4 }, { radius: 8, strength: 0.6 }),
      ]),
    )
    expect(result.status).toBe('open')
    expect(result.blocking).toEqual([])
  })
})

describe('validateRoute — revalidation after move / delete', () => {
  it('follows the blocking tree as it is moved off the wall, then after deletion', () => {
    const blocked = validateRoute(course(wall()))
    expect(blocked.status).toBe('blocked')
    const culprit = blocked.blocking[0]

    // Move the blocking tree off the wall → route opens.
    const moved: WemblyCourse = {
      ...course(wall()),
      objects: course(wall()).objects.map(o =>
        o.id === culprit.id ? { ...o, transform: { ...o.transform, ...toNorm({ x: 10, z: 0 }) } } : o,
      ),
    }
    expect(validateRoute(moved).status).toBe('open')

    // Delete the same blocking tree → route opens.
    const source = course(wall())
    const deleted: WemblyCourse = { ...source, objects: source.objects.filter(o => o.id !== culprit.id) }
    expect(validateRoute(deleted).status).toBe('open')
  })
})

describe('validateRoute — spawn and finish are on the route', () => {
  it('an obstacle covering the START pentagram blocks with itself reported', () => {
    const result = validateRoute(course([obj('r1', 'rock', START)]))
    expect(result.status).toBe('blocked')
    expect(result.segments[0].from).toBe('START')
    expect(result.blocking.map(b => b.id)).toEqual(['r1'])
  })

  it('an obstacle covering the FINISH stick blocks the final leg', () => {
    const result = validateRoute(course([obj('r1', 'rock', FINISH)]))
    expect(result.status).toBe('blocked')
    const last = result.segments[result.segments.length - 1]
    expect(last.to).toBe('FINISH')
    expect(last.status).toBe('blocked')
    expect(result.blocking.map(b => b.id)).toEqual(['r1'])
  })

  it('a jump log covering the finish is only difficult (jump route reaches it)', () => {
    const result = validateRoute(
      course([obj('j1', 'fallen-tree-with-jump', FINISH, { jumpClearance: 0.7 })]),
    )
    expect(result.status).toBe('difficult')
    expect(result.blocking).toEqual([])
    const last = result.segments[result.segments.length - 1]
    expect(last.status).toBe('difficult')
    expect(last.jumpCleared.map(b => b.id)).toEqual(['j1'])
  })
})
