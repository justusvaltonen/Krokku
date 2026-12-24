import { describe, expect, it } from 'vitest'
import {
  TOUCHING,
  TOUCHING_CHOICES,
  ballsTouching,
  cradleStrike,
  equalGateProgress,
  nextTurn,
  pickTouchingChoice,
  resolveBallCollision,
  snapPositionToTouch,
  touchingPartner,
} from '../src/game/touching'
import type { TouchCandidate } from '../src/game/touching'

const R = 0.22
const candidate = (playerId: string, x: number, z: number, cleared = 0, finished = false): TouchCandidate => ({
  playerId,
  position: { x, z },
  cleared,
  finished,
})

describe('balls touching geometry', () => {
  it('counts contact within 2r + slack and nothing beyond', () => {
    expect(ballsTouching({ x: 0, z: 0 }, { x: 2 * R, z: 0 }, R)).toBe(true)
    expect(ballsTouching({ x: 0, z: 0 }, { x: 2 * R + TOUCHING.touchSlack - 0.001, z: 0 }, R)).toBe(true)
    expect(ballsTouching({ x: 0, z: 0 }, { x: 2 * R + TOUCHING.touchSlack + 0.01, z: 0 }, R)).toBe(false)
    expect(ballsTouching({ x: 0, z: 0 }, { x: 0, z: 0 }, R)).toBe(true)
  })

  it('needs equal gate progress and neither player finished', () => {
    expect(equalGateProgress({ cleared: 2, finished: false }, { cleared: 2, finished: false })).toBe(true)
    expect(equalGateProgress({ cleared: 2, finished: false }, { cleared: 3, finished: false })).toBe(false)
    expect(equalGateProgress({ cleared: 0, finished: false }, { cleared: 0, finished: false })).toBe(true)
    expect(equalGateProgress({ cleared: 2, finished: true }, { cleared: 2, finished: false })).toBe(false)
  })
})

describe('touchingPartner — who the Balls Touching rule applies to', () => {
  it('returns a touching partner with equal gates', () => {
    const shooter = candidate('generic', 0, 0, 2)
    const other = candidate('rest-api', 2 * R + 0.01, 0, 2)
    expect(touchingPartner(shooter, [shooter, other], R)?.playerId).toBe('rest-api')
  })

  it('ignores touching balls when gate progress differs', () => {
    const shooter = candidate('generic', 0, 0, 2)
    const other = candidate('rest-api', 2 * R + 0.01, 0, 3)
    expect(touchingPartner(shooter, [other], R)).toBeNull()
  })

  it('ignores balls that are not touching', () => {
    const shooter = candidate('generic', 0, 0, 1)
    const other = candidate('rest-api', 1.5, 0, 1)
    expect(touchingPartner(shooter, [other], R)).toBeNull()
  })

  it('ignores a finished partner and a finished shooter', () => {
    const shooter = candidate('generic', 0, 0, 4)
    expect(touchingPartner(shooter, [candidate('rest-api', 0.3, 0, 4, true)], R)).toBeNull()
    expect(touchingPartner(candidate('generic', 0, 0, 4, true), [candidate('rest-api', 0.3, 0, 4)], R)).toBeNull()
  })

  it('picks the nearest when several balls qualify', () => {
    const shooter = candidate('generic', 0, 0, 1)
    const near = candidate('rest-api', 0.35, 0, 1)
    const far = candidate('ukko', 0.42, 0, 1)
    expect(touchingPartner(shooter, [far, near], R)?.playerId).toBe('rest-api')
  })

  it('offers the two choices on keys 1 and 2 and nothing on other keys', () => {
    expect(TOUCHING_CHOICES).toHaveLength(2)
    expect(pickTouchingChoice(0)).toBe('extra-shot')
    expect(pickTouchingChoice(1)).toBe('newton-cradle')
    expect(pickTouchingChoice(2)).toBeNull()
    expect(pickTouchingChoice(-1)).toBeNull()
  })
})

describe('resolveBallCollision — balls touch each other', () => {
  const ball = (x: number, z: number, vx: number, vz: number) => ({ position: { x, z }, velocity: { x: vx, z: vz } })

  it('does nothing when the balls are apart', () => {
    const hit = resolveBallCollision(ball(0, 0, 2, 0), ball(1, 0, 0, 0), R)
    expect(hit.hit).toBe(false)
    expect(hit.a.velocity.x).toBe(2)
    expect(hit.b.velocity.x).toBe(0)
  })

  it('transfers nearly all speed to a resting ball (Newton cradle)', () => {
    const a = ball(0, 0, 3, 0)
    const b = ball(2 * R - 0.02, 0, 0, 0)
    const hit = resolveBallCollision(a, b, R)
    expect(hit.hit).toBe(true)
    expect(hit.b.velocity.x).toBeCloseTo(3 * ((1 + TOUCHING.restitution) / 2), 6)
    expect(hit.a.velocity.x).toBeCloseTo(3 * ((1 - TOUCHING.restitution) / 2), 6)
    expect(hit.a.velocity.z).toBeCloseTo(0, 9)
    expect(hit.b.velocity.z).toBeCloseTo(0, 9)
  })

  it('conserves momentum along the normal and separates the balls', () => {
    const a = ball(0, 0, 4, 1)
    const b = ball(0.3, 0.1, -1, 0.5)
    const beforeX = 4 + -1
    const beforeZ = 1 + 0.5
    const hit = resolveBallCollision(a, b, R)
    expect(hit.a.velocity.x + hit.b.velocity.x).toBeCloseTo(beforeX, 9)
    expect(hit.a.velocity.z + hit.b.velocity.z).toBeCloseTo(beforeZ, 9)
    const distance = Math.hypot(hit.b.position.x - hit.a.position.x, hit.b.position.z - hit.a.position.z)
    expect(distance).toBeCloseTo(2 * R, 9)
  })

  it('only exchanges the closing normal component for a glancing hit', () => {
    const a = ball(0, 0, 4, 5)
    const b = ball(2 * R - 0.01, 0, 0, 0)
    const hit = resolveBallCollision(a, b, R)
    // Contact normal is +x: the x speed is exchanged (with restitution), the
    // z speed is untouched, and the resting ball gets no z speed at all.
    expect(hit.a.velocity.x).toBeCloseTo(4 * ((1 - TOUCHING.restitution) / 2), 6)
    expect(hit.b.velocity.x).toBeCloseTo(4 * ((1 + TOUCHING.restitution) / 2), 6)
    expect(hit.a.velocity.z).toBeCloseTo(5, 9)
    expect(hit.b.velocity.z).toBeCloseTo(0, 9)
  })

  it('leaves a zero-distance overlap untouched and stays finite', () => {
    const hit = resolveBallCollision(ball(0, 0, 1, 1), ball(0, 0, -1, -1), R)
    expect(hit.hit).toBe(false)
    expect(Number.isFinite(hit.a.position.x + hit.b.position.z)).toBe(true)
  })
})

describe('snapPositionToTouch — place own ball against the other ball', () => {
  it('puts the shooter ball exactly 2r + 1 mm from the other ball', () => {
    const snapped = snapPositionToTouch({ x: 0, z: 0 }, { x: 2, z: 0 }, R)
    expect(snapped.direction).toEqual({ x: 1, z: 0 })
    expect(snapped.position.x).toBeCloseTo(2 - (2 * R + 0.001), 9)
    expect(snapped.position.z).toBeCloseTo(0, 9)
    const distance = Math.hypot(snapped.position.x - 2, snapped.position.z)
    expect(distance).toBeCloseTo(2 * R + 0.001, 9)
  })

  it('uses the fallback direction when the balls share a centre', () => {
    const snapped = snapPositionToTouch({ x: 1, z: 1 }, { x: 1, z: 1 }, R, { x: 1, z: 0 })
    expect(snapped.direction).toEqual({ x: 1, z: 0 })
    expect(snapped.position.x).toBeCloseTo(1 - (2 * R + 0.001), 9)
    expect(snapped.position.z).toBeCloseTo(1, 9)
  })
})

describe("Newton's cradle strike — the foot finds the mallet", () => {
  const shooter = { x: 0, z: 0 }
  const other = { x: 0.45, z: 0 }

  it('a low roll is a clean hit: the other ball is blasted, own ball stays', () => {
    const out = cradleStrike(shooter, other, { outcome: 0.05, medicine: 0.9 })
    expect(out.kind).toBe('clean')
    expect(out.direction.x).toBeCloseTo(1, 9)
    expect(out.otherVelocity.x).toBeCloseTo(TOUCHING.cradleBlastSpeed, 9)
    expect(out.otherVelocity.z).toBeCloseTo(0, 9)
    expect(out.shooterVelocity.x).toBe(0)
    expect(out.shooterVelocity.z).toBe(0)
    expect(out.needsMedication).toBe(false)
  })

  it('usually hits the shooter foot: other ball untouched, own ball dribbles back', () => {
    const out = cradleStrike(shooter, other, { outcome: TOUCHING.cradleCleanChance + 0.01, medicine: 0.9 })
    expect(out.kind).toBe('foot')
    expect(out.otherVelocity.x).toBe(0)
    expect(out.otherVelocity.z).toBe(0)
    expect(out.shooterVelocity.x).toBeCloseTo(-TOUCHING.footNudgeSpeed, 9)
    expect(out.needsMedication).toBe(false)
  })

  it('a foot hit can send the shooter for urgent medicating', () => {
    const out = cradleStrike(shooter, other, { outcome: 0.99, medicine: TOUCHING.medicateChance - 0.01 })
    expect(out.kind).toBe('foot')
    expect(out.needsMedication).toBe(true)
  })

  it('the clean boundary is strict: exactly the clean chance counts as a foot hit', () => {
    expect(cradleStrike(shooter, other, { outcome: TOUCHING.cradleCleanChance - 1e-9, medicine: 0 }).kind).toBe('clean')
    expect(cradleStrike(shooter, other, { outcome: TOUCHING.cradleCleanChance, medicine: 0 }).kind).toBe('foot')
  })

  it('is deterministic and finite for the same rolls', () => {
    const rolls = { outcome: 0.2, medicine: 0.7 }
    expect(cradleStrike(shooter, other, rolls)).toEqual(cradleStrike(shooter, other, rolls))
    const degenerate = cradleStrike({ x: 1, z: 1 }, { x: 1, z: 1 }, rolls, { x: 0, z: -1 })
    expect(degenerate.direction).toEqual({ x: 0, z: -1 })
    expect(Number.isFinite(degenerate.otherVelocity.z)).toBe(true)
    expect(cradleStrike(shooter, other, { outcome: Number.NaN, medicine: Number.NaN }).kind).toBe('foot')
  })
})

describe('nextTurn — hot-seat turn rotation', () => {
  const slots = (over: Record<string, Partial<{ finished: boolean; sitOut: number }>> = {}) =>
    ['generic', 'rest-api', 'crazyjew666', 'ukko', 'garden-hippy'].map(id => ({
      id,
      finished: over[id]?.finished ?? false,
      sitOut: over[id]?.sitOut ?? 0,
    }))

  it('passes the turn to the next player in roster order and wraps around', () => {
    expect(nextTurn(slots(), 0).index).toBe(1)
    expect(nextTurn(slots(), 1).index).toBe(2)
    expect(nextTurn(slots(), 4).index).toBe(0)
    expect(nextTurn(slots(), 0).skipped).toEqual([])
  })

  it('alternates two players in a two-player party (menu party size 2)', () => {
    const two = slots().slice(0, 2)
    const first = nextTurn(two, 0)
    expect(first.index).toBe(1)
    expect(first.skipped).toEqual([])
    const second = nextTurn(first.slots, first.index)
    expect(second.index).toBe(0)
    expect(second.skipped).toEqual([])
  })

  it('skips finished players', () => {
    const result = nextTurn(slots({ 'rest-api': { finished: true }, crazyjew666: { finished: true } }), 0)
    expect(result.index).toBe(3)
    expect(result.skipped.map(s => s.id)).toEqual(['rest-api', 'crazyjew666'])
    expect(result.skipped.every(s => s.reason === 'finished')).toBe(true)
  })

  it('skips disqualified players without spending their sit-out', () => {
    const result = nextTurn(slots({ ukko: { sitOut: 1 } }), 2, ['ukko'])
    expect(result.index).toBe(4)
    expect(result.skipped.map(s => s.reason)).toEqual(['disqualified'])
    expect(result.slots[3].sitOut).toBe(1)
  })

  it('skips a player serving a medicating sit-out and spends it', () => {
    const result = nextTurn(slots({ 'rest-api': { sitOut: 1 } }), 0)
    expect(result.index).toBe(2)
    expect(result.skipped).toEqual([{ id: 'rest-api', reason: 'medicating' }])
    expect(result.slots[1].sitOut).toBe(0)
    // The next time around the same player is back in the rotation.
    expect(nextTurn(result.slots, 1).index).toBe(2)
  })

  it('stays put when nobody can play and never mutates the input', () => {
    const input = slots()
    for (const slot of input) slot.finished = true
    const snapshot = JSON.stringify(input)
    const result = nextTurn(input, 2)
    expect(result.index).toBe(2)
    expect(result.skipped).toHaveLength(5)
    expect(JSON.stringify(input)).toBe(snapshot)
  })
})
