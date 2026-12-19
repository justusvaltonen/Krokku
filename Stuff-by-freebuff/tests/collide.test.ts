import { describe, expect, it } from 'vitest'
import { CONTACT_DAMPING, OBSTACLE_NUDGE, resolveObstacle } from '../src/game/collide'
import type { BallState, ObstacleState } from '../src/game/collide'

function ball(x: number, z: number, vx = 0, vz = 0): BallState {
  return { position: { x, y: 0.22, z }, velocity: { x: vx, y: 0, z: vz } }
}

function chair(over: Partial<ObstacleState> = {}): ObstacleState {
  return {
    position: { x: 0, y: 0, z: 0 },
    radius: 0.95,
    movable: true,
    moved: false,
    sacred: false,
    kind: 'chair',
    ...over,
  }
}

const isFiniteState = (b: { position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number } }): boolean =>
  [b.position.x, b.position.y, b.position.z, b.velocity.x, b.velocity.y, b.velocity.z].every(Number.isFinite)

describe('resolveObstacle — B1 chair regression', () => {
  it('moves a chair exactly once, then it stays put (no teleport, NaN, or drift)', () => {
    const obstacle = chair()
    const original = { ...obstacle.position }
    let current = obstacle

    // Five successive real overlaps — the exact scenario the bug report describes.
    for (let i = 0; i < 5; i += 1) {
      const result = resolveObstacle(ball(0.7, 0, 2, 0), current, 0.22)
      expect(result.hit).toBe(true)
      current = { ...current, position: result.obstacle, moved: result.moved }
    }

    const dx = current.position.x - original.x
    const dz = current.position.z - original.z
    expect(current.moved).toBe(true)
    // Moved exactly one nudge along +x (the contact normal), never further.
    expect(dx).toBeCloseTo(OBSTACLE_NUDGE, 6)
    expect(dz).toBeCloseTo(0, 6)
    expect(Number.isFinite(current.position.x)).toBe(true)
    expect(Number.isFinite(current.position.z)).toBe(true)
  })

  it('reports the single valid hit message on the first move only', () => {
    const first = resolveObstacle(ball(0.7, 0, 2, 0), chair(), 0.22)
    expect(first.message).toContain('CHAIR MOVED')
    expect(first.wobbleDelta).toBeGreaterThan(0)

    const second = resolveObstacle(
      ball(0.7, 0, 2, 0),
      { ...chair(), position: first.obstacle, moved: first.moved },
      0.22,
    )
    // The "moved once" message is reported only on the first move; every later
    // contact reports the ordinary fixed-obstacle bank (matches shipped bundle).
    expect(second.message).toBe('CHAIR BANK — fixed obstacle.')
    expect(second.message).not.toContain('CHAIR MOVED')
    // Position is untouched on every hit after the first.
    expect(second.obstacle).toEqual(first.obstacle)
    expect(second.wobbleDelta).toBe(0)
  })

  it('never moves a sacred bicycle', () => {
    const sacred = chair({ kind: 'bicycle', sacred: true, movable: false, radius: 0.9 })
    const result = resolveObstacle(ball(0.7, 0, 3, 1), sacred, 0.22)
    expect(result.hit).toBe(true)
    expect(result.obstacle).toEqual(sacred.position)
    expect(result.moved).toBe(false)
    expect(result.message).toContain('BICYCLE')
  })

  it('never moves fixed obstacles (rock, crate, nap-man)', () => {
    for (const kind of ['rock', 'crate', 'nap-man']) {
      const fixed = chair({ kind, movable: false })
      const result = resolveObstacle(ball(1.0, 0, 3, 0), fixed, 0.22)
      expect(result.hit).toBe(true)
      expect(result.obstacle).toEqual(fixed.position)
      expect(result.message).toContain(kind === 'nap-man' ? 'NAP-MAN' : kind.toUpperCase())
    }
  })
})

describe('resolveObstacle — ball response', () => {
  it('separates the ball fully out of the overlap', () => {
    const result = resolveObstacle(ball(1.0, 0, -2, 0), chair(), 0.22)
    expect(result.hit).toBe(true)
    const dist = Math.hypot(result.position.x, result.position.z)
    expect(dist).toBeGreaterThanOrEqual(0.95 + 0.22)
  })

  it('reflects the inbound velocity and damps it', () => {
    const result = resolveObstacle(ball(1.0, 0, -2, 0), chair(), 0.22)
    // Moving toward the obstacle (−x) with normal ≈ +x must reverse to +x.
    expect(result.velocity.x).toBeGreaterThan(0)
    expect(Math.abs(result.velocity.x)).toBeCloseTo(2 * CONTACT_DAMPING, 6)
    expect(result.velocity.y).toBe(0)
  })

  it('is a no-op for a ball at rest outside the obstacle', () => {
    const obstacle = chair()
    const result = resolveObstacle(ball(5, 5), obstacle, 0.22)
    expect(result.hit).toBe(false)
    expect(result.position).toEqual({ x: 5, y: 0.22, z: 5 })
    expect(result.velocity).toEqual({ x: 0, y: 0, z: 0 })
    expect(result.obstacle).toEqual(obstacle.position)
    expect(result.message).toBeNull()
  })

  it('never divides by zero for a ball exactly at the obstacle centre', () => {
    const result = resolveObstacle(ball(0, 0, 1, 1), chair(), 0.22)
    expect(result.hit).toBe(false)
    expect(isFiniteState(result)).toBe(true)
    expect(result.obstacle).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('keeps every state finite across randomized contacts (fuzz)', () => {
    let seed = 42
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < 500; i += 1) {
      const obstacle = chair({
        position: { x: (rand() - 0.5) * 4, y: 0, z: (rand() - 0.5) * 4 },
        moved: rand() > 0.5,
        movable: rand() > 0.5,
        sacred: rand() > 0.7,
        radius: 0.4 + rand(),
      })
      const b = ball(
        (rand() - 0.5) * 4,
        (rand() - 0.5) * 4,
        (rand() - 0.5) * 10,
        (rand() - 0.5) * 10,
      )
      const result = resolveObstacle(b, obstacle, 0.22)
      expect(isFiniteState(result)).toBe(true)
      expect(Number.isFinite(result.obstacle.x)).toBe(true)
      expect(Number.isFinite(result.obstacle.z)).toBe(true)
      if (result.hit) {
        const dist = Math.hypot(result.position.x - result.obstacle.x, result.position.z - result.obstacle.z)
        // Separation is computed from the pre-hit obstacle position; when this very
        // hit performs the one allowed nudge, the chair slides OBSTACLE_NUDGE along
        // the same normal afterwards (shipped order), shrinking the measured gap by
        // exactly that much. Otherwise the ball is fully clear of the overlap.
        const movedThisHit = obstacle.movable && !obstacle.moved
        const allowance = movedThisHit ? OBSTACLE_NUDGE : 0
        expect(dist).toBeGreaterThanOrEqual(obstacle.radius + 0.22 - allowance - 0.02)

        // Stability: on the next resolution the chair never moves again and the
        // ball is driven fully out of the overlap (no drift, no oscillation).
        const follow = resolveObstacle(
          { position: result.position, velocity: result.velocity },
          { ...obstacle, position: result.obstacle, moved: result.moved },
          0.22,
        )
        if (follow.hit) {
          const d2 = Math.hypot(follow.position.x - follow.obstacle.x, follow.position.z - follow.obstacle.z)
          expect(d2).toBeGreaterThanOrEqual(obstacle.radius + 0.22 - 0.02)
          expect(follow.obstacle).toEqual(result.obstacle)
        }
      }
      if (!result.moved || !obstacle.movable) {
        // Position unchanged unless this very hit performed the one allowed move.
        const movedThisHit = obstacle.movable && !obstacle.moved
        if (!movedThisHit) expect(result.obstacle).toEqual(obstacle.position)
      }
    }
  })
})
