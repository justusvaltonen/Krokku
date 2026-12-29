/**
 * Multiplayer turn rules and the "Balls Touching" rule.
 *
 * Pure data + math — no Three.js, no DOM — so every rule is deterministic and
 * testable with injected rolls:
 *   - equal-mass ball-vs-ball contact (near full momentum transfer),
 *   - on an equal-gate hit after gate 1, the shooter can choose an extra
 *     shot or a Newton's cradle strike once per gate, after the balls settle,
 *   - the Newton's cradle: foot on own ball, mallet driven straight down. A
 *     clean hit blasts the other ball; usually the mallet lands on the
 *     shooter's own foot instead, and the shooter may miss a turn for urgent
 *     medicating,
 *   - hot-seat turn rotation (skips finished, disqualified and medicating
 *     players).
 */

export type Vec2 = { x: number; z: number }

export const TOUCHING = {
  /** Extra distance beyond 2·radius that still counts as touching. */
  touchSlack: 0.06,
  /** Equal-mass ball collision restitution (1 = full Newton's cradle transfer). */
  restitution: 0.92,
  /** A roll below this is a clean downward strike; otherwise the foot is hit. */
  cradleCleanChance: 0.35,
  /** Speed given to the other ball on a clean cradle strike (m/s). */
  cradleBlastSpeed: 8.6,
  /** Backward dribble on the striker's own ball when the foot is hit. */
  footNudgeSpeed: 0.45,
  /** Upward hop of the striker's own ball on a foot hit (m/s). */
  footHopSpeedY: 1.2,
  /** Visual wobble added by a foot hit. */
  footPainWobble: 0.18,
  /** A roll below this sends the striker for urgent medicating (sits out a turn). */
  medicateChance: 0.5,
  /** Rule name shown in the HUD. */
  ruleName: 'BALLS TOUCHING',
} as const

/** Player-pickable responses to the Balls Touching rule (key 1 and key 2). */
export const TOUCHING_CHOICES = ['Extra shot', 'Newton cradle'] as const
export type TouchingChoice = 'extra-shot' | 'newton-cradle'

/** Map a pressed digit index (0 = key 1, 1 = key 2) to a rule choice. */
export function pickTouchingChoice(index: number): TouchingChoice | null {
  if (index === 0) return 'extra-shot'
  if (index === 1) return 'newton-cradle'
  return null
}

export type TouchCandidate = {
  playerId: string
  position: Vec2
  /** Gates passed so far. */
  cleared: number
  finished: boolean
}

/** True when two ball centres are in contact (within 2r + slack). */
export function ballsTouching(a: Vec2, b: Vec2, radius: number, slack: number = TOUCHING.touchSlack): boolean {
  const distance = Math.hypot(a.x - b.x, a.z - b.z)
  return distance <= 2 * radius + slack
}

/** The rule needs equal gate progress: same count, and neither player finished. */
export function equalGateProgress(
  a: { cleared: number; finished: boolean },
  b: { cleared: number; finished: boolean },
): boolean {
  return !a.finished && !b.finished && a.cleared === b.cleared
}

/**
 * The other player's ball the shooter's ball may invoke the Balls Touching rule
 * on, or null. Only balls that touch AND have equal gate progress count; the
 * nearest touching ball wins when several qualify.
 */
export function touchingPartner(shooter: TouchCandidate, others: readonly TouchCandidate[], radius: number): TouchCandidate | null {
  if (shooter.finished) return null
  let best: TouchCandidate | null = null
  let bestDistance = Infinity
  for (const other of others) {
    if (other.playerId === shooter.playerId) continue
    if (!equalGateProgress(shooter, other)) continue
    if (!ballsTouching(shooter.position, other.position, radius)) continue
    const distance = Math.hypot(shooter.position.x - other.position.x, shooter.position.z - other.position.z)
    if (distance < bestDistance) {
      best = other
      bestDistance = distance
    }
  }
  return best
}

/** Ball-vs-ball state for one physics step. */
export type CollisionBall = {
  position: Vec2
  velocity: Vec2
}

export type BallCollision = {
  hit: boolean
  a: CollisionBall
  b: CollisionBall
}

/**
 * Resolve one ball-vs-ball contact in the horizontal plane.
 * Overlapping balls are separated half each along the contact normal and the
 * normal velocity components are exchanged with restitution. With the default
 * restitution a rolling ball that hits a resting ball nearly stops and the
 * resting ball rolls away (Newton's cradle behaviour). Pure and finite: a
 * zero-distance overlap has no normal and is left untouched.
 */
export function resolveBallCollision(
  a: CollisionBall,
  b: CollisionBall,
  radius: number,
  restitution: number = TOUCHING.restitution,
  sizeAndMass = { radiusA: radius, radiusB: radius, massA: 1, massB: 1 },
): BallCollision {
  const copiedA: CollisionBall = { position: { ...a.position }, velocity: { ...a.velocity } }
  const copiedB: CollisionBall = { position: { ...b.position }, velocity: { ...b.velocity } }
  const noHit: BallCollision = { hit: false, a: copiedA, b: copiedB }

  const dx = b.position.x - a.position.x
  const dz = b.position.z - a.position.z
  const distance = Math.hypot(dx, dz)
  const contact = sizeAndMass.radiusA + sizeAndMass.radiusB
  if (!(distance > 0) || distance >= contact) return noHit

  const nx = dx / distance
  const nz = dz / distance
  const overlap = contact - distance

  // Separate half each so neither ball is pushed past the other.
  copiedA.position.x -= nx * (overlap / 2)
  copiedA.position.z -= nz * (overlap / 2)
  copiedB.position.x += nx * (overlap / 2)
  copiedB.position.z += nz * (overlap / 2)

  // Impulse along the normal: only the closing speed counts.
  const relativeNormal = (a.velocity.x - b.velocity.x) * nx + (a.velocity.z - b.velocity.z) * nz
  if (relativeNormal > 0) {
    const impulse = ((1 + restitution) * relativeNormal) / (1 / sizeAndMass.massA + 1 / sizeAndMass.massB)
    copiedA.velocity.x -= impulse * nx / sizeAndMass.massA
    copiedA.velocity.z -= impulse * nz / sizeAndMass.massA
    copiedB.velocity.x += impulse * nx / sizeAndMass.massB
    copiedB.velocity.z += impulse * nz / sizeAndMass.massB
  }

  return { hit: true, a: copiedA, b: copiedB }
}

export type SnapResult = {
  /** Contact normal from the shooter's ball towards the other ball. */
  direction: Vec2
  /** Position for the shooter's ball so it touches the other ball exactly. */
  position: Vec2
}

/**
 * Place the shooter's ball so it touches the other ball (centres 2r + 1 mm
 * apart) along the line through both balls. A zero-length line falls back to
 * `fallback` direction.
 */
export function snapPositionToTouch(shooter: Vec2, other: Vec2, radius: number, fallback: Vec2 = { x: 0, z: 1 }): SnapResult {
  let dx = other.x - shooter.x
  let dz = other.z - shooter.z
  let length = Math.hypot(dx, dz)
  if (!(length > 1e-6)) {
    dx = Number.isFinite(fallback.x) ? fallback.x : 0
    dz = Number.isFinite(fallback.z) ? fallback.z : 1
    length = Math.hypot(dx, dz) || 1
  }
  const direction = { x: dx / length, z: dz / length }
  const gap = 2 * radius + 0.001
  return {
    direction,
    position: { x: other.x - direction.x * gap, z: other.z - direction.z * gap },
  }
}

export type CradleRolls = {
  /** Injected roll 0..1: below cradleCleanChance is a clean hit. */
  outcome: number
  /** Injected roll 0..1: below medicateChance means the shooter sits out a turn. */
  medicine: number
}

export type CradleOutcome = {
  kind: 'clean' | 'foot'
  /** Direction from the shooter's ball towards the other ball. */
  direction: Vec2
  /** Velocity given to the shooter's own ball. */
  shooterVelocity: Vec2
  /** Velocity given to the other ball. */
  otherVelocity: Vec2
  /** True when the foot hit sends the striker for urgent medicating. */
  needsMedication: boolean
}

/**
 * Resolve the Newton's cradle strike: foot on own ball, mallet driven straight
 * down. Usually the mallet lands on the shooter's own foot instead of the ball:
 * the other ball is untouched, the shooter's ball dribbles back, and the
 * shooter may miss the next turn for urgent medicating. A clean hit blasts the
 * other ball along the line through both balls.
 */
export function cradleStrike(
  shooter: Vec2,
  other: Vec2,
  rolls: CradleRolls,
  fallback: Vec2 = { x: 0, z: 1 },
): CradleOutcome {
  let dx = other.x - shooter.x
  let dz = other.z - shooter.z
  let length = Math.hypot(dx, dz)
  if (!(length > 1e-6)) {
    dx = Number.isFinite(fallback.x) ? fallback.x : 0
    dz = Number.isFinite(fallback.z) ? fallback.z : 1
    length = Math.hypot(dx, dz) || 1
  }
  const direction = { x: dx / length, z: dz / length }
  const outcomeRoll = Number.isFinite(rolls.outcome) ? Math.max(0, Math.min(1, rolls.outcome)) : 1
  const clean = outcomeRoll < TOUCHING.cradleCleanChance

  if (clean) {
    return {
      kind: 'clean',
      direction,
      shooterVelocity: { x: 0, z: 0 },
      otherVelocity: { x: direction.x * TOUCHING.cradleBlastSpeed, z: direction.z * TOUCHING.cradleBlastSpeed },
      needsMedication: false,
    }
  }

  const medicineRoll = Number.isFinite(rolls.medicine) ? Math.max(0, Math.min(1, rolls.medicine)) : 1
  return {
    kind: 'foot',
    direction,
    shooterVelocity: { x: -direction.x * TOUCHING.footNudgeSpeed, z: -direction.z * TOUCHING.footNudgeSpeed },
    otherVelocity: { x: 0, z: 0 },
    needsMedication: medicineRoll < TOUCHING.medicateChance,
  }
}

export type TurnSlot = {
  id: string
  finished: boolean
  /** Turns this player still sits out for urgent medicating. */
  sitOut: number
}

export type TurnSkip = {
  id: string
  reason: 'finished' | 'medicating' | 'disqualified'
}

export type TurnResult = {
  /** Updated slots (a skipped medicating player's sitOut is spent). */
  slots: TurnSlot[]
  /** Index of the next player to shoot. */
  index: number
  /** Players passed over while looking for the next shooter. */
  skipped: TurnSkip[]
}

/**
 * Next player in hot-seat order. Walks forward from `currentIndex`, skipping
 * finished players, disqualified players and players serving a medicating
 * sit-out (their sit-out is spent). Stays put when nobody can play.
 */
export function nextTurn(slots: readonly TurnSlot[], currentIndex: number, disqualified: readonly string[] = []): TurnResult {
  const count = slots.length
  const updated = slots.map(slot => ({ ...slot }))
  const skipped: TurnSkip[] = []
  if (count === 0) return { slots: updated, index: currentIndex, skipped }
  const start = Number.isFinite(currentIndex) ? Math.floor(currentIndex) : 0
  for (let step = 1; step <= count; step += 1) {
    const index = (((start + step) % count) + count) % count
    const slot = updated[index]
    if (slot.finished) {
      skipped.push({ id: slot.id, reason: 'finished' })
      continue
    }
    if (disqualified.includes(slot.id)) {
      skipped.push({ id: slot.id, reason: 'disqualified' })
      continue
    }
    if (slot.sitOut > 0) {
      slot.sitOut -= 1
      skipped.push({ id: slot.id, reason: 'medicating' })
      continue
    }
    return { slots: updated, index, skipped }
  }
  return { slots: updated, index: start, skipped }
}
