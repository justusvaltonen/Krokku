import { describe, expect, it } from 'vitest'
import courseJson from '../wembly-course.json'
import { loadCourse } from '../src/game/world'
import type { WemblyCourse } from '../src/game/world'
import {
  buildFieldCells,
  forceArrowLength,
  trueForceAt,
  visibleArrowLength,
  visibleDirection,
  visibleOpacity,
} from '../src/editor/forces'

const course = loadCourse(courseJson)

/** A course with one raised slope zone and a negligible valley, to isolate the zone. */
function zoneCourse(strength = 1.2): WemblyCourse {
  return loadCourse({
    ...courseJson,
    grassHeight: 1,
    valley: { x: 0.5, z: 0.5, width: 0.0001, depth: 0.0001, fixed: true },
    objects: [
      {
        id: 'slope-1',
        type: 'slope-zone',
        label: 'Slope 1',
        locked: false,
        transform: { x: 0.5, y: 0, z: 0.5, rotationY: 0, scale: 1 },
        properties: { radius: 10, strength },
      },
    ],
    orderedGates: [],
  })
}

const times = Array.from({ length: 64 }, (_, i) => i * 0.37)

describe('visibleArrowLength (spec §5)', () => {
  it('is deterministic and always within the documented envelope', () => {
    const base = 2.4
    for (const t of times) {
      const a = visibleArrowLength(base, t, 1.1, 42)
      const b = visibleArrowLength(base, t, 1.1, 42)
      expect(a).toBe(b)
      expect(a).toBeGreaterThanOrEqual(base * 0.22 - 1e-12)
      expect(a).toBeLessThanOrEqual(base * 1.18 + 1e-12)
      expect(Number.isFinite(a)).toBe(true)
    }
  })

  it('actually animates (short and long states both occur)', () => {
    const values = times.map(t => visibleArrowLength(2.4, t, 2.2, 7))
    const min = Math.min(...values)
    const max = Math.max(...values)
    expect(max - min).toBeGreaterThan(0.5)
  })

  it('varies per cell (phase and seed both matter) — no terrain input exists', () => {
    const base = 2.4
    const at3 = visibleArrowLength(base, 3, 0, 1)
    expect(visibleArrowLength(base, 3, 0, 99)).not.toBe(at3)
    expect(visibleArrowLength(base, 3, 5, 1)).not.toBe(at3)
  })
})

describe('visibleOpacity (spec §5)', () => {
  it('stays within readable bounds and animates over time', () => {
    const values = times.map(t => visibleOpacity(t, 0.9))
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0.18 - 1e-12)
      expect(value).toBeLessThanOrEqual(0.92 + 1e-12)
    }
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.2)
  })
})

describe('visibleDirection (spec §5)', () => {
  it('always returns a normalized vector', () => {
    for (const t of times) {
      const dir = visibleDirection({ x: 1, z: 0 }, 123, t)
      expect(Math.hypot(dir.x, dir.z)).toBeCloseTo(1, 10)
    }
  })

  it('is not the true direction — the decoy mix pulls it elsewhere', () => {
    let diverged = 0
    for (const t of times) {
      const dir = visibleDirection({ x: 1, z: 0 }, 123, t)
      // Compare against the true unit direction: normalized dot < 1 means rotated.
      const dot = dir.x
      if (dot < 0.999) diverged += 1
    }
    expect(diverged).toBeGreaterThan(50)
  })

  it('is deterministic for the same inputs', () => {
    expect(visibleDirection({ x: 0.2, z: -0.9 }, 5, 4.2)).toEqual(visibleDirection({ x: 0.2, z: -0.9 }, 5, 4.2))
  })
})

describe('buildFieldCells', () => {
  it('covers the field with evenly spaced cells inside the bounds', () => {
    const cells = buildFieldCells(course, 10)
    expect(cells).toHaveLength(Math.round(120 / 10) * Math.round(80 / 10))
    for (const cell of cells) {
      expect(cell.u).toBeGreaterThan(0)
      expect(cell.u).toBeLessThan(1)
      expect(cell.v).toBeGreaterThan(0)
      expect(cell.v).toBeLessThan(1)
      expect(Number.isFinite(cell.phase)).toBe(true)
      expect(cell.cellSeed).toBeGreaterThanOrEqual(0)
    }
    // Distinct phases: an all-identical grid would make the animation uniform.
    const phases = new Set(cells.map(c => c.phase))
    expect(phases.size).toBeGreaterThan(cells.length / 2)
  })

  it('follows bounds when the field is resized (normalized layout)', () => {
    const small = buildFieldCells({ ...course, bounds: { width: 80, depth: 120 } }, 10)
    expect(small).toHaveLength(8 * 12)
    for (const cell of small) expect(Math.abs(cell.wx)).toBeLessThanOrEqual(40)
  })
})

describe('trueForceAt (editor Test mode only)', () => {
  it('is deterministic for a course and finite everywhere sampled', () => {
    const a = trueForceAt(course, 10, -20)
    const b = trueForceAt(course, 10, -20)
    expect(a).toEqual(b)
    expect(Number.isFinite(a.dx)).toBe(true)
    expect(Number.isFinite(a.dz)).toBe(true)
    expect(Number.isFinite(a.slope)).toBe(true)
    expect(Math.hypot(a.dx, a.dz)).toBeCloseTo(a.slope > 0 ? 1 : 0, 10)
  })

  it('points downhill away from a raised slope zone (zone strength matters)', () => {
    const zoned = zoneCourse(1.2)
    const flat = zoneCourse(0) // same course, zone neutralized
    const probe = trueForceAt(zoned, 6, 0) // east of the zone centre (0,0)
    const control = trueForceAt(flat, 6, 0)
    expect(probe.dx).toBeGreaterThan(0) // downhill = away from the raised centre
    expect(probe.slope).toBeGreaterThan(control.slope + 0.03)
    // West side mirrors: force points the other way.
    const west = trueForceAt(zoned, -6, 0)
    expect(west.dx).toBeLessThan(0)
  })

  it('a deeper zone pushes harder than a shallower one', () => {
    const strong = trueForceAt(zoneCourse(2), 6, 0).slope
    const weak = trueForceAt(zoneCourse(0.4), 6, 0).slope
    expect(strong).toBeGreaterThan(weak)
  })
})

describe('forceArrowLength', () => {
  it('is bounded and monotonic in slope', () => {
    expect(forceArrowLength(0)).toBeGreaterThanOrEqual(0.5)
    expect(forceArrowLength(100)).toBeLessThanOrEqual(3.4)
    expect(forceArrowLength(0.1)).toBeLessThan(forceArrowLength(0.3))
    expect(Number.isFinite(forceArrowLength(Number.NaN))).toBe(true)
  })
})
