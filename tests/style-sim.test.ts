/**
 * B11 — deterministic hitting-style simulation.
 *
 * The step that crashed the original Manus build. For EVERY style a compact
 * fixture plays one shot through the same shared modules the game uses:
 *
 *   - launch      → `computeLaunch` (src/game/shotLaunch.ts — the game's
 *                   releaseShot calls this exact function),
 *   - collisions  → `resolveObstacle` (src/game/collide.ts — the game's
 *                   resolveObstacles calls this, including jump clearance),
 *   - terrain     → `groundY` (src/game/world.ts),
 *   - tuning      → CONFIG (gravity, friction, settle).
 *
 * The flight/roll integrator below mirrors `WemblyGame.updatePhysics`
 * step-for-step (airborne arc + bounce, gradient roll forces, grass friction,
 * boundary bounce, settle) so the simulation represents real gameplay rules.
 * Gates use the core loop's own pass window (width · 0.58).
 *
 * Per style the fixture captures pass/fail for: gate cleared, fixed-tree
 * collision (no tunneling), jump log blocked low / cleared high, bounded
 * finite shot, and same-seed determinism.
 */

import { describe, expect, it } from 'vitest'
import { HITTING_STYLES, hittingStyle } from '../src/game/hittingStyles'
import type { HittingStyleId } from '../src/game/hittingStyles'
import { computeLaunch } from '../src/game/shotLaunch'
import { resolveObstacle } from '../src/game/collide'
import type { ObstacleState } from '../src/game/collide'
import { CONFIG, grassFriction } from '../src/game/config'
import { groundY } from '../src/game/world'
import type { WemblyCourse } from '../src/game/world'
import { rng } from '../src/game/rng'

// --- fixture -----------------------------------------------------------------

const BALL_R = CONFIG.player.ballRadius

/** Compact flat-ish course: small grass scale keeps terrain deltas well under
 *  the jump-clearance margins the sim asserts. */
function fixtureCourse(): WemblyCourse {
  return {
    version: 1,
    name: 'Style sim fixture',
    bounds: { width: 60, depth: 60 },
    seed: 20261017,
    grassHeight: 0.3,
    valley: { x: 0.1, z: 0.1, width: 0.2, depth: 0.2, fixed: true },
    objects: [],
    orderedGates: [],
  }
}

type SimObstacle = ObstacleState & { id: string }

type SimResult = {
  /** Final resting position (finite). */
  final: { x: number; y: number; z: number }
  /** Max speed observed over the flight. */
  maxSpeed: number
  /** Every step stayed finite. */
  finite: boolean
  /** Ball came to rest. */
  settled: boolean
  /** Ball never left the play rect. */
  inBounds: boolean
  /** Gate pass window (width · 0.58) was reached. */
  gatePassed: boolean
  /** Number of obstacle collisions. */
  collisions: number
  /** Last collision message (or ''). */
  collisionMessage: string
  /** The jump log was cleared at/above its threshold (flight crossed over). */
  jumpCleared: boolean
}

type SimOptions = {
  style: HittingStyleId
  /** Seed drives the injected style/tamper rolls — same seed, same shot. */
  seed: number
  /** Handle height 0.05..1.1 (launch elevation). */
  handleHeight: number
  charge: number
  /** Obstacles placed straight ahead on the +z aim line at these distances. */
  gate?: { distance: number; width: number }
  tree?: { distance: number; radius: number }
  jumpLog?: { distance: number; radius: number; clearance: number }
}

/**
 * Headless mirror of `WemblyGame.updatePhysics` + `releaseShot`, using the
 * real shared rule modules. Ball starts at (0, startZ) aimed straight down +z.
 */
function simulateShot(opts: SimOptions): SimResult {
  const course = fixtureCourse()
  const style = hittingStyle(opts.style)
  const random = rng(opts.seed)
  const startZ = -18
  const startX = 0

  const launch = computeLaunch({
    angle: 0, // straight down +z
    handleHeight: opts.handleHeight,
    charge: opts.charge,
    grass: 'Trimmed',
    tamperStacks: 0,
    style,
    tamperRoll: random(),
    styleRoll: random(),
  })

  const surfaceY = groundY(startX, startZ, course) + BALL_R
  let px = startX
  let py = surfaceY
  let pz = startZ
  let vx = launch.direction.x * launch.rollSpeed
  let vy = launch.vy
  let vz = launch.direction.z * launch.rollSpeed

  const groundAt = (x: number, z: number): number => groundY(x, z, course)
  const limitX = course.bounds.width / 2 - 0.3
  const limitZ = course.bounds.depth / 2 - 0.3

  const obstacles: SimObstacle[] = []
  if (opts.tree) {
    obstacles.push({
      id: 'sim-tree',
      position: { x: 0, y: groundY(0, startZ + opts.tree.distance, course), z: startZ + opts.tree.distance },
      radius: opts.tree.radius,
      movable: false,
      moved: false,
      sacred: false,
      kind: 'big-tree',
    })
  }
  if (opts.jumpLog) {
    obstacles.push({
      id: 'sim-jump-log',
      position: { x: 0, y: groundY(0, startZ + opts.jumpLog.distance, course), z: startZ + opts.jumpLog.distance },
      radius: opts.jumpLog.radius,
      movable: false,
      moved: false,
      sacred: false,
      kind: 'fallen-tree-with-jump',
      clearance: opts.jumpLog.clearance,
    })
  }

  let finite = true
  let settled = false
  let inBounds = true
  let gatePassed = false
  let collisions = 0
  let collisionMessage = ''
  let jumpCleared = false
  let maxSpeed = 0

  const dt = 1 / 120
  const maxSteps = 1400 // ~11.6 s — well past any settle
  let elapsed = 0

  for (let step = 0; step < maxSteps; step += 1) {
    elapsed += dt
    const speedNow = Math.hypot(vx, vy, vz)
    maxSpeed = Math.max(maxSpeed, speedNow)
    const onGround = py <= groundAt(px, pz) + BALL_R + 0.04 && vy <= 0.25

    if (!onGround || vy > 0.2) {
      // Airborne: same integration + bounce as the game loop.
      vy -= CONFIG.player.gravity * -1 * dt
      px += vx * dt
      py += vy * dt
      pz += vz * dt
      const surface = groundAt(px, pz) + BALL_R
      if (py <= surface) {
        py = surface
        vy = Math.abs(vy) > 0.75 ? -vy * 0.34 : 0
      }
    } else {
      // Rolling: terrain gradient forces + grass friction (Trimmed).
      const eps = 0.08
      const dxGrad = (groundAt(px + eps, pz) - groundAt(px - eps, pz)) / (2 * eps)
      const dzGrad = (groundAt(px, pz + eps) - groundAt(px, pz - eps)) / (2 * eps)
      const g = Math.abs(CONFIG.player.gravity)
      vx -= dxGrad * g * 0.48 * dt
      vz -= dzGrad * g * 0.48 * dt
      const damp = Math.max(0, 1 - grassFriction.Trimmed * dt * 2.2)
      vx *= damp
      vy *= damp
      vz *= damp
      px += vx * dt
      pz += vz * dt
      py = groundAt(px, pz) + BALL_R
    }

    // Boundaries — identical clamp + reflect.
    if (Math.abs(px) > limitX) {
      px = Math.sign(px) * limitX
      vx *= -0.55
    }
    if (Math.abs(pz) > limitZ) {
      pz = Math.sign(pz) * limitZ
      vz *= -0.55
    }
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      finite = false
      break
    }
    if (Math.abs(px) > limitX + 0.01 || Math.abs(pz) > limitZ + 0.01) inBounds = false

    // Gate: the core loop's own pass window, checked every step.
    if (opts.gate) {
      const gz = startZ + opts.gate.distance
      if (Math.hypot(px - 0, pz - gz) < opts.gate.width * 0.58) gatePassed = true
    }

    // Obstacles: the game's exact collision module (incl. jump clearance).
    for (const obstacle of obstacles) {
      const result = resolveObstacle(
        { position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } },
        obstacle,
        BALL_R,
      )
      if (!result.hit) continue
      px = result.position.x
      py = result.position.y
      pz = result.position.z
      vx = result.velocity.x
      vy = result.velocity.y
      vz = result.velocity.z
      collisions += 1
      collisionMessage = result.message ?? ''
    }

    // The jump log records a clearance when the ball crossed its plane above
    // the threshold without a collision on that crossing.
    if (opts.jumpLog) {
      const lz = startZ + opts.jumpLog.distance
      if (pz > lz && pz - vz * dt <= lz) {
        const bottom = py - BALL_R
        if (bottom >= groundAt(px, lz) + opts.jumpLog.clearance) jumpCleared = true
      }
    }

    // Settle — same two rules as the game: full stop, or timed-out after 4 s
    // once slow enough (settleFastSpeed).
    const speed = Math.hypot(vx, vy, vz)
    const stop = speed < CONFIG.shot.settleSpeed && Math.abs(vy) < CONFIG.shot.settleSpeed
    const timedOut = elapsed > CONFIG.shot.settleElapsed && speed < CONFIG.shot.settleFastSpeed
    if (stop || timedOut) {
      vx = vy = vz = 0
      settled = true
      break
    }
  }

  return {
    final: { x: px, y: py, z: pz },
    maxSpeed,
    finite,
    settled,
    inBounds,
    gatePassed,
    collisions,
    collisionMessage,
    jumpCleared,
  }
}

// --- per-style simulation --------------------------------------------------------

const STYLES = Object.keys(HITTING_STYLES) as HittingStyleId[]

describe('deterministic hitting-style simulation (B11)', () => {
  it.each(STYLES)('%s — bounded finite shot, same seed → identical result', styleId => {
    const a = simulateShot({ style: styleId, seed: 424242, handleHeight: 0.2, charge: 0.7 })
    const b = simulateShot({ style: styleId, seed: 424242, handleHeight: 0.2, charge: 0.7 })
    expect(a.finite).toBe(true)
    expect(a.settled).toBe(true)
    expect(a.inBounds).toBe(true)
    expect(a.maxSpeed).toBeGreaterThan(0)
    expect(a.maxSpeed).toBeLessThan(20) // bounded even at max charge on Trimmed
    expect(a.final).toEqual(b.final)
  })

  it.each(STYLES)('%s — clears the gate straight ahead', styleId => {
    const run = simulateShot({
      style: styleId,
      seed: 11,
      handleHeight: 0.15,
      charge: 0.55,
      gate: { distance: 6, width: 3.2 },
    })
    expect(run.gatePassed).toBe(true)
    expect(run.finite).toBe(true)
  })

  it.each(STYLES)('%s — fixed tree always collides (no tunneling by any style)', styleId => {
    const run = simulateShot({
      style: styleId,
      seed: 99,
      handleHeight: 0.1,
      charge: 0.6,
      tree: { distance: 6, radius: 1.4 },
    })
    expect(run.collisions).toBeGreaterThan(0)
    expect(run.collisionMessage).toContain('BIG-TREE BANK')
    // Never tunnels through: the ball rests short of the trunk.
    expect(run.final.z).toBeLessThan(-18 + 6)
    expect(run.finite).toBe(true)
  })

  it.each(STYLES)('%s — jump log: low shot blocked, high shot clears the threshold', styleId => {
    const log = { distance: 4.5, radius: 1.0, clearance: 0.7 }
    // Low handle → rolling shot collides with the log.
    const low = simulateShot({ style: styleId, seed: 7, handleHeight: 0.05, charge: 0.5, jumpLog: log })
    expect(low.collisions).toBeGreaterThan(0)
    expect(low.jumpCleared).toBe(false)
    // Max handle → full arc sails over at/above the clearance threshold.
    const high = simulateShot({ style: styleId, seed: 7, handleHeight: 1.1, charge: 1, jumpLog: log })
    expect(high.collisions).toBe(0)
    expect(high.jumpCleared).toBe(true)
    expect(high.finite).toBe(true)
  })

  it('different seeds give different (but each bounded) shots — rolls really inject', () => {
    const a = simulateShot({ style: 'whipping', seed: 1, handleHeight: 0.2, charge: 0.8 })
    const b = simulateShot({ style: 'whipping', seed: 2, handleHeight: 0.2, charge: 0.8 })
    expect(a.final).not.toEqual(b.final)
    expect(b.finite).toBe(true)
    expect(b.inBounds).toBe(true)
  })

  it('golf-putt travels measurably shorter than whipping on identical inputs', () => {
    const putt = simulateShot({ style: 'golf-putt', seed: 5, handleHeight: 0.1, charge: 0.9 })
    const whip = simulateShot({ style: 'whipping', seed: 5, handleHeight: 0.1, charge: 0.9 })
    const puttDist = Math.hypot(putt.final.x, putt.final.z + 18)
    const whipDist = Math.hypot(whip.final.x, whip.final.z + 18)
    expect(whipDist).toBeGreaterThan(puttDist)
  })

  it('gate progress is unchanged by style: same window, same geometry', () => {
    // Narrow gate slightly wider than the window: a straight centered shot
    // passes for every style because the pass rule ignores style entirely.
    for (const styleId of STYLES) {
      const run = simulateShot({
        style: styleId,
        seed: 3,
        handleHeight: 0.1,
        charge: 0.3,
        gate: { distance: 3, width: 2.2 },
      })
      expect(run.gatePassed).toBe(true)
    }
  })
})
