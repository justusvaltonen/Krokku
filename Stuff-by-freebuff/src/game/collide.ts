/**
 * Pure ball-vs-obstacle collision resolution.
 *
 * Extracted from the game loop so the chair "moves exactly once, then stays
 * put (no teleport / NaN / drift)" regression can be tested without a renderer.
 * Mirrors the shipped gameplay: push-out along the contact normal, velocity
 * reflected and damped to 0.58, movable obstacles nudged once per valid hit.
 */

export type BallState = {
  position: { x: number; y: number; z: number }
  velocity: { x: number; y: number; z: number }
}

export type ObstacleState = {
  /** World position (y is carried through untouched). */
  position: { x: number; y: number; z: number }
  /** Collision radius in world units. */
  radius: number
  /** Movable obstacles (chairs) may be nudged by a valid hit. */
  movable: boolean
  /** Whether the obstacle has already taken its single valid hit. */
  moved: boolean
  /** Sacred obstacles (bicycles) never move. */
  sacred: boolean
  kind: string
  /** Metres above the obstacle's own ground the ball must reach (bottom of the
   *  ball) to sail over it; null/undefined = the obstacle always collides.
   *  Used by `fallen-tree-with-jump` (`properties.jumpClearance`). */
  clearance?: number | null
}

export type ObstacleHit = {
  /** True when the ball overlapped the obstacle this step. */
  hit: boolean
  /** Ball position after separation (equal to input when no hit). */
  position: { x: number; y: number; z: number }
  /** Velocity after reflection + damping (equal to input when no hit). */
  velocity: { x: number; y: number; z: number }
  /** Obstacle position after a possible nudge (equal to input when no hit). */
  obstacle: { x: number; y: number; z: number }
  /** Obstacle's moved flag after this hit. */
  moved: boolean
  /** Gameplay status message to surface, or null. */
  message: string | null
  /** Amount to increase visual wobble (0 for most hits). */
  wobbleDelta: number
}

/** Velocity reflection damping applied on obstacle contact. */
export const CONTACT_DAMPING = 0.58

/** Distance a movable obstacle is nudged per valid hit. */
export const OBSTACLE_NUDGE = 0.2

type Vec3 = { x: number; y: number; z: number }

const copy = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z })

/**
 * Resolve the ball against one obstacle for a single physics step.
 * Pure: never mutates its inputs; returns the post-collision state.
 */
export function resolveObstacle(ball: BallState, obstacle: ObstacleState, ballRadius: number): ObstacleHit {
  const dx = ball.position.x - obstacle.position.x
  const dz = ball.position.z - obstacle.position.z
  const distance = Math.hypot(dx, dz)
  const overlap = obstacle.radius + ballRadius

  const noHit = (message: string | null = null): ObstacleHit => ({
    hit: false,
    position: copy(ball.position),
    velocity: copy(ball.velocity),
    obstacle: copy(obstacle.position),
    moved: obstacle.moved,
    message,
    wobbleDelta: 0,
  })

  // Guard distance > 0 exactly like the shipped loop: a ball dead-centre on the
  // obstacle has no meaningful contact normal, and dividing would produce NaN.
  if (!(distance > 0) || distance >= overlap) return noHit()

  // Jump clearance: a ball whose underside is at/above the threshold sails
  // over the obstacle untouched (spec: below collides, at/above clears).
  if (obstacle.clearance != null && Number.isFinite(obstacle.clearance)) {
    const ballBottom = ball.position.y - ballRadius
    if (ballBottom >= obstacle.position.y + obstacle.clearance) return noHit()
  }

  const nx = dx / distance
  const nz = dz / distance

  // Separate the ball out of the overlap along the contact normal.
  const push = overlap - distance + 0.01
  const position = { x: ball.position.x + nx * push, y: ball.position.y, z: ball.position.z + nz * push }

  // Reflect velocity about the normal (v - 2(v·n)n) and damp it.
  const dot = ball.velocity.x * nx + ball.velocity.z * nz
  const velocity = {
    x: (ball.velocity.x - 2 * dot * nx) * CONTACT_DAMPING,
    y: ball.velocity.y,
    z: (ball.velocity.z - 2 * dot * nz) * CONTACT_DAMPING,
  }

  // Obstacle response: movable obstacles take exactly one nudge, then stay put.
  let obstaclePosition = copy(obstacle.position)
  let moved = obstacle.moved
  let message: string | null
  let wobbleDelta = 0

  if (obstacle.movable && !obstacle.moved) {
    obstaclePosition = {
      x: obstacle.position.x + nx * OBSTACLE_NUDGE,
      y: obstacle.position.y,
      z: obstacle.position.z + nz * OBSTACLE_NUDGE,
    }
    moved = true
    message = 'CHAIR MOVED — it is allowed to wander once.'
    wobbleDelta = 0.04
  } else if (obstacle.sacred) {
    message = 'BICYCLE RESPECTED — sacred object stays put.'
  } else if (obstacle.kind === 'nap-man') {
    message = 'NAP-MAN STIRS — soft deflection, he keeps napping.'
  } else {
    message = `${obstacle.kind.toUpperCase()} BANK — fixed obstacle.`
  }

  return { hit: true, position, velocity, obstacle: obstaclePosition, moved, message, wobbleDelta }
}
