import { describe, expect, it } from 'vitest'
import courseJson from '../wembly-course.json'
import { CONFIG } from '../src/game/config'
import { rng } from '../src/game/rng'
import {
  elevationSamples,
  gatesInOrder,
  groundY,
  loadCourse,
  toWorldX,
  toWorldZ,
} from '../src/game/world'
import type { WemblyCourse } from '../src/game/world'
import { objectRadius } from '../src/game/render'

const course = loadCourse(courseJson)

describe('CONFIG.player', () => {
  it('exposes finite tuning with downward gravity', () => {
    expect(Number.isFinite(CONFIG.player.jumpSpeed)).toBe(true)
    expect(Number.isFinite(CONFIG.player.walkSpeed)).toBe(true)
    expect(CONFIG.player.gravity).toBeLessThan(0)
  })
})

describe('groundY', () => {
  it('is deterministic and finite across the field', () => {
    for (let nx = 0; nx <= 1; nx += 0.125) {
      for (let nz = 0; nz <= 1; nz += 0.125) {
        const x = toWorldX(nx, course)
        const z = toWorldZ(nz, course)
        const a = groundY(x, z, course)
        expect(Number.isFinite(a)).toBe(true)
        expect(a).toBe(groundY(x, z, course))
      }
    }
  })

  it('has no boundary discontinuity across the width', () => {
    const z = 0
    let prev = groundY(toWorldX(0, course), z, course)
    for (let nx = 0.1; nx <= 1; nx += 0.05) {
      const next = groundY(toWorldX(nx, course), z, course)
      expect(Math.abs(next - prev)).toBeLessThan(1.0)
      prev = next
    }
  })

  it('dips at the fixed Wembly valley', () => {
    const cx = toWorldX(course.valley.x, course)
    const cz = toWorldZ(course.valley.z, course)
    const noValley: WemblyCourse = {
      ...course,
      valley: { ...course.valley, x: 0, z: 0, width: 0.0001, depth: 0.0001 },
    }
    expect(groundY(cx, cz, course)).toBeLessThan(groundY(cx, cz, noValley) - 0.5)
  })
})

describe('elevationSamples', () => {
  it('is deterministic for a seed', () => {
    expect(elevationSamples(course, 8)).toEqual(elevationSamples(course, 8))
    expect(elevationSamples(course, 8)).toHaveLength(8)
    const other: WemblyCourse = { ...course, seed: course.seed + 1 }
    expect(elevationSamples(other, 8)).not.toEqual(elevationSamples(course, 8))
  })
})

describe('gatesInOrder', () => {
  it('follows the authored orderedGates circuit', () => {
    const ordered = gatesInOrder(course).map(g => g.id)
    expect(ordered).toEqual(course.orderedGates)
  })

  it('falls back to scene order when orderedGates is empty', () => {
    const gatesOnly: WemblyCourse = { ...course, orderedGates: [] }
    const expected = course.objects.filter(o => o.type === 'gate').map(g => g.id)
    expect(gatesInOrder(gatesOnly).map(g => g.id)).toEqual(expected)
  })

  it('ignores unknown gate ids and appends missing ones', () => {
    const withUnknown: WemblyCourse = { ...course, orderedGates: ['ghost', ...course.orderedGates] }
    const ordered = gatesInOrder(withUnknown).map(g => g.id)
    expect(ordered).not.toContain('ghost')
    const allGates = course.objects.filter(o => o.type === 'gate').map(g => g.id)
    for (const id of allGates) expect(ordered).toContain(id)
  })
})

describe('coordinates', () => {
  it('round-trips normalized <-> world', () => {
    const wx = toWorldX(0.25, course)
    const wz = toWorldZ(0.75, course)
    expect(wx / course.bounds.width + 0.5).toBeCloseTo(0.25, 10)
    expect(wz / course.bounds.depth + 0.5).toBeCloseTo(0.75, 10)
  })
})

describe('loadCourse', () => {
  it('throws on a non-object root', () => {
    expect(() => loadCourse(null)).toThrow()
    expect(() => loadCourse('nope')).toThrow()
  })

  it('applies defaults for a minimal course', () => {
    const minimal = loadCourse({ objects: [] })
    expect(minimal.name).toBe('Wembly')
    expect(minimal.bounds.width).toBe(120)
    expect(minimal.bounds.depth).toBe(80)
    expect(minimal.valley.fixed).toBe(true)
  })

  it('normalizes a crate with a missing transform to the field centre', () => {
    const parsed = loadCourse({ objects: [{ type: 'crate' }] })
    expect(parsed.objects[0].transform.x).toBe(0.5)
    expect(parsed.objects[0].transform.z).toBe(0.5)
  })

  it('parses the real Wembly course with six ordered gates', () => {
    expect(course.name).toBe('Wembly')
    expect(course.objects.filter(o => o.type === 'gate')).toHaveLength(6)
    expect(course.orderedGates).toHaveLength(6)
    expect(course.valley.fixed).toBe(true)
  })
})

describe('objectRadius', () => {
  it('gives Nap-Man a larger collision radius than a rock', () => {
    const nap = course.objects.find(o => o.type === 'nap-man')!
    const rock = course.objects.find(o => o.type === 'rock')!
    expect(objectRadius(nap)).toBeGreaterThan(objectRadius(rock))
  })

  it('gives every course object a positive radius', () => {
    for (const obj of course.objects) expect(objectRadius(obj)).toBeGreaterThan(0)
  })
})

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = rng(7)
    const b = rng(7)
    for (let i = 0; i < 5; i += 1) expect(a()).toBe(b())
  })
})
