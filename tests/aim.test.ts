import { describe, expect, it } from 'vitest'
import {
  MAX_WINDUP,
  STRIKE_CONTACT_DELAY,
  STRIKE_CONTACT_POINT,
  STRIKE_DURATION,
  STRIKE_STANDOFF_X,
  STRIKE_STANDOFF_Z,
  STRIKER_APPROACH_SPEED,
  THROUGH_BALL,
  chargeWindup,
  previewSpeed,
  strikerPosition,
  swingRotation,
  trajectoryPoints,
} from '../src/game/aim'

describe('swing timing', () => {
  it('contact happens inside the animation and delay is positive', () => {
    expect(STRIKE_CONTACT_POINT).toBeGreaterThan(0)
    expect(STRIKE_CONTACT_POINT).toBeLessThan(1)
    expect(STRIKE_CONTACT_DELAY).toBeGreaterThan(0)
    expect(STRIKE_CONTACT_DELAY).toBeLessThan(STRIKE_DURATION)
  })
})

describe('chargeWindup', () => {
  it('is rest at 0 power and full windup at 1 power', () => {
    expect(chargeWindup(0)).toBe(0)
    expect(chargeWindup(1)).toBeCloseTo(MAX_WINDUP, 6)
  })

  it('is monotone and clamps outside 0..1', () => {
    let prev = -1
    for (let p = 0; p <= 1; p += 0.1) {
      const w = chargeWindup(p)
      expect(w).toBeGreaterThanOrEqual(prev)
      prev = w
    }
    expect(chargeWindup(-3)).toBe(0)
    expect(chargeWindup(7)).toBeCloseTo(MAX_WINDUP, 6)
    expect(chargeWindup(Number.NaN)).toBe(0)
  })
})

describe('swingRotation', () => {
  it('starts at the held windup and settles back to rest', () => {
    expect(swingRotation(0, MAX_WINDUP)).toBeCloseTo(MAX_WINDUP, 6)
    expect(swingRotation(1, MAX_WINDUP)).toBeCloseTo(0, 6)
    expect(swingRotation(1, 0)).toBeCloseTo(0, 6)
  })

  it('drives the mallet through the ball before contact completes', () => {
    // Somewhere between start and follow-through the rotation must go
    // negative (forward of the ball line), proving a real swing-through.
    let minRotation = Infinity
    for (let t = 0; t <= STRIKE_CONTACT_POINT; t += 0.01) {
      minRotation = Math.min(minRotation, swingRotation(t, MAX_WINDUP))
    }
    expect(minRotation).toBeLessThanOrEqual(THROUGH_BALL)
  })

  it('stays finite and bounded for any progress and windup', () => {
    for (const windup of [-2, 0, MAX_WINDUP, 5]) {
      for (let t = -1; t <= 2; t += 0.05) {
        const r = swingRotation(t, windup)
        expect(Number.isFinite(r)).toBe(true)
        expect(Math.abs(r)).toBeLessThan(4)
      }
    }
  })

  it('is continuous across the contact-point boundary', () => {
    const before = swingRotation(STRIKE_CONTACT_POINT - 1e-6, MAX_WINDUP)
    const after = swingRotation(STRIKE_CONTACT_POINT + 1e-6, MAX_WINDUP)
    expect(Math.abs(after - before)).toBeLessThan(0.01)
  })
})

describe('strikerPosition', () => {
  it('keeps the striker a fixed, small distance from the ball', () => {
    for (const angle of [0, 1.1, -2.4]) {
      const ball = { x: 12.5, z: -3.25 }
      const stand = strikerPosition(ball.x, ball.z, angle)
      expect(Math.hypot(stand.x - ball.x, stand.z - ball.z)).toBeCloseTo(
        Math.hypot(STRIKE_STANDOFF_X, STRIKE_STANDOFF_Z),
        6,
      )
    }
  })

  it('rotates the standoff with the aim angle', () => {
    // Aiming along +X (angle = π/2): the behind-offset must swing with it.
    const stand = strikerPosition(0, 0, Math.PI / 2)
    expect(stand.x).toBeCloseTo(STRIKE_STANDOFF_Z, 6)
    expect(stand.z).toBeCloseTo(-STRIKE_STANDOFF_X, 6)
  })
})

describe('trajectoryPoints', () => {
  const opts = { speed: 6, launchRad: 0.6, gravity: -9.81 }

  it('starts at the launch point and ends on the ground', () => {
    const points = trajectoryPoints(opts)
    expect(points[0]).toEqual({ x: 0, y: 0, z: 0 })
    expect(points.at(-1)!.y).toBe(0)
    expect(points.length).toBeGreaterThan(4)
  })

  it('rises to a peak before falling (ballistic arc)', () => {
    const points = trajectoryPoints(opts)
    const peakIndex = points.reduce((best, p, i) => (p.y > points[best].y ? i : best), 0)
    expect(peakIndex).toBeGreaterThan(0)
    expect(peakIndex).toBeLessThan(points.length - 1)
  })

  it('never goes below ground and stays bounded', () => {
    for (const speed of [0.5, 3, 9]) {
      for (const launchRad of [0.05, 0.4, 0.8]) {
        for (const point of trajectoryPoints({ speed, launchRad, gravity: opts.gravity })) {
          expect(point.y).toBeGreaterThanOrEqual(0)
          expect(Number.isFinite(point.x)).toBe(true)
          expect(point.x).toBeGreaterThanOrEqual(0)
        }
      }
    }
  })

  it('flattens as the launch angle approaches zero', () => {
    const flat = trajectoryPoints({ ...opts, launchRad: 0 })
    expect(flat.every(p => p.y === 0)).toBe(true)
  })

  it('is deterministic', () => {
    expect(trajectoryPoints(opts)).toEqual(trajectoryPoints(opts))
  })
})

describe('previewSpeed', () => {
  it('matches the shot formula and clamps charge', () => {
    expect(previewSpeed(0, 0.65, 8.35)).toBeCloseTo(0.65, 6)
    expect(previewSpeed(1, 0.65, 8.35)).toBeCloseTo(9, 6)
    expect(previewSpeed(0.5, 0.65, 8.35)).toBeCloseTo(4.825, 6)
    expect(previewSpeed(4, 0.65, 8.35)).toBeCloseTo(9, 6)
  })
})

describe('striker approach', () => {
  it('walks at a sane speed (test guards the constant from typos)', () => {
    expect(STRIKER_APPROACH_SPEED).toBeGreaterThan(1)
    expect(STRIKER_APPROACH_SPEED).toBeLessThan(50)
  })
})
