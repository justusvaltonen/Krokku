/**
 * Pure aiming / preview math for Wembly.
 *
 * No Three.js, no DOM — everything here is deterministic and unit-testable.
 * These helpers back two features:
 *   - the striker (player) wind-up & swing timing,
 *   - the elevation-vector overlay (launch vector + trajectory preview).
 *
 * Sign convention for mallet rotation (about the character's local X axis):
 *   positive → cocked BACK (behind the player), negative → swung FORWARD
 *   through the ball.
 */

/** Total swing animation length in seconds (wind-up + downswing + settle). */
export const STRIKE_DURATION = 0.42

/** Fraction of the swing (0..1) at which the mallet meets the ball. */
export const STRIKE_CONTACT_POINT = 0.38

/** Seconds from release() to ball contact — physics starts then, not at release. */
export const STRIKE_CONTACT_DELAY = STRIKE_DURATION * STRIKE_CONTACT_POINT

/** Sideways (x) and along-aim (z) offsets of the striker from the ball, in the
 *  aim frame (x = right of the aim line, z = behind). The player stands beside
 *  and slightly behind the ball so the mallet sweep plane passes through it. */
export const STRIKE_STANDOFF_X = 0.3
export const STRIKE_STANDOFF_Z = -0.55

/** How fast the striker closes on a new ball position (world units / second). */
export const STRIKER_APPROACH_SPEED = 8

/** Mallet rotation (radians) at full charge — cocked back over the shoulder. */
export const MAX_WINDUP = 0.85

/** Mallet rotation (radians) at the extreme forward end of the swing — the head
 *  sweeps past the ball line here; ball contact happens as it crosses it. */
export const THROUGH_BALL = -0.9

/** Ball contact occurs while the mallet is driving forward, before the extreme. */
export const CONTACT_ROTATION = -0.75

/**
 * Mallet rotation (radians about local X) for a swing normalized to progress
 * `t` in [0, 1]. The swing starts from the held `windup` pose (≥ 0) so the
 * visible strike continues seamlessly from the charge pose:
 *
 * - t = 0                     → held wind-up pose
 * - t = STRIKE_CONTACT_POINT  → mallet driven through the ball (negative)
 * - t = 1                     → settled back to rest (0)
 */
export function swingRotation(t: number, windup = MAX_WINDUP): number {
  const p = clamp01(t)
  // Clamp the held windup so any input stays a sane pose (defensive against
  // callers passing garbage; MAX_WINDUP is the only intended value).
  const start = Math.min(2.4, Math.max(0, Number.isFinite(windup) ? windup : MAX_WINDUP))
  const peak = start * 1.25
  if (p <= STRIKE_CONTACT_POINT) {
    // Drive phase completes at 90% of the contact window and holds the extended
    // pose across contact, so the extreme is a reachable plateau rather than a
    // single point (float-sampling and hold frames both see it).
    const driveEnd = STRIKE_CONTACT_POINT * 0.9
    if (p >= driveEnd) return THROUGH_BALL
    const s = p / driveEnd
    const eased = s * s
    if (eased < 0.45) return lerp(start, peak, eased / 0.45)
    return lerp(peak, THROUGH_BALL, (eased - 0.45) / 0.55)
  }
  const s = (p - STRIKE_CONTACT_POINT) / (1 - STRIKE_CONTACT_POINT)
  return lerp(THROUGH_BALL, 0, easeOutCubic(s))
}

/** Mallet pose while charging: 0 power → rest, full charge → MAX_WINDUP. */
export function chargeWindup(power01: number): number {
  return lerp(0, MAX_WINDUP, clamp01(power01))
}

/**
 * World position of the striker for a ball position and aim angle.
 * The player stands next to the ball (slightly right of and behind it),
 * facing down the aim line — so they are the one who visibly strikes.
 * Hitting styles (B10) may pass their own stance offset; the default keeps
 * the classic one-hand standoff.
 */
export function strikerPosition(
  ballX: number,
  ballZ: number,
  angleRad: number,
  offset: { x: number; z: number } = { x: STRIKE_STANDOFF_X, z: STRIKE_STANDOFF_Z },
): { x: number; z: number } {
  const s = Math.sin(angleRad)
  const c = Math.cos(angleRad)
  const ox = Number.isFinite(offset.x) ? offset.x : STRIKE_STANDOFF_X
  const oz = Number.isFinite(offset.z) ? offset.z : STRIKE_STANDOFF_Z
  // aim dir d = (s, c); player-right p = (c, -s)
  return {
    x: ballX + c * ox + s * oz,
    z: ballZ - s * ox + c * oz,
  }
}

/**
 * Ballistic trajectory preview points for the current shot settings.
 * Mirrors release-shot kinematics: speed from charge, launch angle from
 * handle height, gravity from config — no grass/wobble/randomness (preview only).
 * Returns downrange-relative points (x = down the aim line, y = height above
 * launch surface), clamped to the ground, stopping at first landing.
 */
export function trajectoryPoints(opts: {
  speed: number
  launchRad: number
  gravity: number
  steps?: number
  dt?: number
}): { x: number; y: number; z: number }[] {
  const { speed, launchRad, gravity, steps = 34, dt = 0.05 } = opts
  const g = Math.abs(gravity)
  const vx = Math.cos(launchRad) * speed
  const vy = Math.sin(launchRad) * speed
  const points: { x: number; y: number; z: number }[] = []
  let landed = false
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt
    const y = vy * t - 0.5 * g * t * t
    if (points.length > 2 && y < 0) landed = true
    points.push({ x: vx * t, y: Math.max(y, 0), z: 0 })
    if (landed) break
  }
  return points
}

/** Preview speed for a charge (0..1) — same formula as the real shot. */
export function previewSpeed(charge: number, baseSpeed: number, speedPerPower: number): number {
  return baseSpeed + clamp01(charge) * speedPerPower
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

function easeOutCubic(t: number): number {
  const c = clamp01(t)
  return 1 - Math.pow(1 - c, 3)
}
