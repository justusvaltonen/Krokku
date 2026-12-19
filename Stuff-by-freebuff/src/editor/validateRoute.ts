/**
 * Course route validation for the level editor (BACKLOG B6/B9).
 *
 * The spec asks whether placed objects *collectively* block **every viable
 * route** from the START pentagram through the ordered gates to the FINISH
 * stick — so this is a reachability check, not a straight-line check:
 *
 *  1. Ball-centre grid over the playable rectangle (the same clamps the core
 *     loop's `resolveBoundaries` applies), rasterised with each obstacle
 *     inflated by `radius·scale + ballRadius + margin` — the overlap test
 *     `resolveObstacle` uses in the core loop (gates and slope-zones are
 *     never obstacles there, nor here).
 *  2. ROLLING flood: BFS from START where every obstacle is solid, including
 *     `fallen-tree-with-jump` (a flat rolling ball collides with it).
 *  3. JUMP flood: same BFS, but jump logs whose scaled `jumpClearance`
 *     (plus a terrain lift — see below) is at/below `MAX_JUMP_CLEARANCE`
 *     become passable, mirroring the game's "ball underside at/above the
 *     threshold sails over" rule.
 *
 * A waypoint (START cell, gate within `width·0.58` of centre, FINISH within
 * 1 m) is reached when some free flood cell lies inside its pass radius —
 * the exact conditions `resolveGateProgress` uses to score the game.
 *
 * Verdicts: `open` (rolling flood reaches every waypoint) · `difficult`
 * (rolling route closed but the jump flood reaches every waypoint) ·
 * `blocked` (even jumps cannot reach every waypoint). The reported
 * `blocking` objects are the jump-tight obstacles crossing the straight
 * line of the first affected segment — a separating barrier must be crossed
 * by that line, so the ids are the objects to move or delete.
 *
 * Terrain: waypoint/obstacle ground heights are sampled through `groundY`
 * (non-finite ground invalidates the route) and a jump log sitting above the
 * nearest waypoint's ground costs that extra height out of its clearance —
 * elevation therefore genuinely affects jump feasibility.
 *
 * Pure module: no DOM, no Three.js, no RNG — safe for tests and the panel.
 */

import { CONFIG } from '../game/config'
import { OBJECT_SPECS } from '../game/objectTypes'
import { FINISH_NORM, START_NORM, gatesInOrder, groundY, toWorld } from '../game/world'
import type { CourseObjectType, WemblyCourse } from '../game/world'

export type RouteStatus = 'open' | 'difficult' | 'blocked'

export type RouteBlocker = {
  id: string
  type: CourseObjectType
  label: string
}

export type RouteSegment = {
  /** 0-based leg index along START → gates… → FINISH. */
  index: number
  from: string
  to: string
  status: RouteStatus
  /** Every obstacle the straight leg line would hit while rolling. */
  rolling: RouteBlocker[]
  /** Subset of `rolling` the jump flood can sail over. */
  jumpCleared: RouteBlocker[]
  /** Subset of `rolling` no reachable jump can clear. */
  unjumpable: RouteBlocker[]
}

export type RouteValidation = {
  status: RouteStatus
  segments: RouteSegment[]
  /** Unique obstacles whose removal opens the route (empty unless blocked). */
  blocking: RouteBlocker[]
  /** False when sampled route/obstacle ground is non-finite (broken terrain). */
  terrainOk: boolean
}

/** Near-miss safety net: real shots arc and drift, so keep the line clean. */
export const ROUTE_MARGIN = 0.1

/** Ball-centre grid resolution in metres (small enough to seal real walls). */
export const GRID_STEP = 0.25

/** Boundary clamp mirrored from the core loop's `resolveBoundaries`. */
const PLAY_MARGIN = 0.3

/**
 * Ball-underside height a best-case shot can hold over an obstacle:
 * apex of a max-power (`baseSpeed + speedPerPower`) shot at `maxLaunchDeg`,
 * minus the ball radius, minus an arc-shoulder margin. Default jump logs
 * clear at 0.70 m; a 99 m threshold never will.
 */
export const MAX_JUMP_CLEARANCE = (() => {
  const speed = CONFIG.shot.baseSpeed + CONFIG.shot.speedPerPower
  const angle = (CONFIG.shot.maxLaunchDeg * Math.PI) / 180
  const apex = (speed * Math.sin(angle)) ** 2 / (2 * Math.abs(CONFIG.player.gravity))
  return Math.max(0, apex - CONFIG.player.ballRadius - 0.4)
})()

type Point = { x: number; z: number }

type Waypoint = { label: string; point: Point; passRadius: number }

type Obstacle = RouteBlocker & {
  point: Point
  radius: number
  /** Can the jump flood pass this obstacle at a reachable clearance? */
  jumpPassable: boolean
}

type Grid = {
  cols: number
  rows: number
  x0: number
  z0: number
  blocked: Uint8Array
}

const WORST: Record<RouteStatus, number> = { open: 0, difficult: 1, blocked: 2 }

/** Shortest distance in the XZ plane from point `p` to segment `a`→`b`. */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const abx = b.x - a.x
  const abz = b.z - a.z
  const lenSq = abx * abx + abz * abz
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq)) : 0
  return Math.hypot(a.x + abx * t - p.x, a.z + abz * t - p.z)
}

function waypointLabelsAndPoints(course: WemblyCourse): Waypoint[] {
  const start = toWorld(START_NORM.x, START_NORM.z, course)
  const finish = toWorld(FINISH_NORM.x, FINISH_NORM.z, course)
  return [
    { label: 'START', point: start, passRadius: 0 },
    ...gatesInOrder(course).map(gate => ({
      label: gate.label,
      point: toWorld(gate.transform.x, gate.transform.z, course),
      // Same pass window resolveGateProgress uses (width·0.58).
      passRadius: (((gate.properties.width as number) || 3.2) * (gate.transform.scale || 1)) * 0.58,
    })),
    // Win needs the ball within 1 m of the finish stick.
    { label: 'FINISH', point: finish, passRadius: 1 },
  ]
}

/** Collidable objects with world positions + jump behaviour, mirroring the
 *  obstacle list `WemblyGame.setupLevel()` builds (gates/slope-zones skipped,
 *  radius and clearance scaled exactly like the core loop). */
function obstaclesOf(course: WemblyCourse, waypoints: Waypoint[]): { obstacles: Obstacle[]; terrainOk: boolean } {
  let terrainOk = waypoints.every(w => Number.isFinite(groundY(w.point.x, w.point.z, course)))

  const obstacles: Obstacle[] = []
  for (const obj of course.objects) {
    if (obj.type === 'gate' || obj.type === 'slope-zone') continue
    const scale = obj.transform.scale || 1
    const spec = OBJECT_SPECS[obj.type]
    const world = toWorld(obj.transform.x, obj.transform.z, course)
    const ground = groundY(world.x, world.z, course)
    if (!Number.isFinite(ground)) terrainOk = false

    // Jump threshold exactly like the core loop: jumpable type + valid
    // properties.jumpClearance, scaled with the object.
    const raw = obj.properties.jumpClearance
    const clearance =
      spec.jumpable && typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw * scale : null

    // Elevation: a log standing above the nearest route waypoint costs that
    // height difference out of the shot's reach (the ball launches from the
    // waypoint-side ground it is rolling on).
    let effective = clearance
    if (clearance != null) {
      let nearestGround = groundY(waypoints[0].point.x, waypoints[0].point.z, course)
      let nearestDist = Infinity
      for (const w of waypoints) {
        const d = Math.hypot(w.point.x - world.x, w.point.z - world.z)
        if (d < nearestDist) {
          nearestDist = d
          nearestGround = groundY(w.point.x, w.point.z, course)
        }
      }
      effective = clearance + Math.max(0, ground - nearestGround)
    }

    obstacles.push({
      id: obj.id,
      type: obj.type,
      label: obj.label,
      point: world,
      radius: spec.radius * scale,
      jumpPassable: effective != null && effective <= MAX_JUMP_CLEARANCE,
    })
  }
  return { obstacles, terrainOk }
}

function buildGrid(course: WemblyCourse, obstacles: Obstacle[], useJump: boolean): Grid {
  const halfW = Math.max(1, course.bounds.width / 2 - PLAY_MARGIN)
  const halfD = Math.max(1, course.bounds.depth / 2 - PLAY_MARGIN)
  const cols = Math.floor((2 * halfW) / GRID_STEP) + 1
  const rows = Math.floor((2 * halfD) / GRID_STEP) + 1
  const x0 = -halfW
  const z0 = -halfD
  const blocked = new Uint8Array(cols * rows)

  for (const obstacle of obstacles) {
    if (useJump && obstacle.jumpPassable) continue
    const reach = obstacle.radius + CONFIG.player.ballRadius + ROUTE_MARGIN
    const i0 = Math.max(0, Math.ceil((obstacle.point.x - reach - x0) / GRID_STEP))
    const i1 = Math.min(cols - 1, Math.floor((obstacle.point.x + reach - x0) / GRID_STEP))
    const j0 = Math.max(0, Math.ceil((obstacle.point.z - reach - z0) / GRID_STEP))
    const j1 = Math.min(rows - 1, Math.floor((obstacle.point.z + reach - z0) / GRID_STEP))
    for (let j = j0; j <= j1; j += 1) {
      const cz = z0 + j * GRID_STEP
      for (let i = i0; i <= i1; i += 1) {
        const cx = x0 + i * GRID_STEP
        const dx = cx - obstacle.point.x
        const dz = cz - obstacle.point.z
        if (dx * dx + dz * dz < reach * reach) blocked[j * cols + i] = 1
      }
    }
  }
  return { cols, rows, x0, z0, blocked }
}

function nearestCell(grid: Grid, p: Point): number {
  const i = Math.max(0, Math.min(grid.cols - 1, Math.round((p.x - grid.x0) / GRID_STEP)))
  const j = Math.max(0, Math.min(grid.rows - 1, Math.round((p.z - grid.z0) / GRID_STEP)))
  return j * grid.cols + i
}

/** 8-connected BFS over free cells from the START. Returns a reachable mask. */
function flood(grid: Grid, start: Point): Uint8Array {
  const reachable = new Uint8Array(grid.cols * grid.rows)
  const first = nearestCell(grid, start)
  if (grid.blocked[first]) return reachable
  const queue = new Int32Array(grid.cols * grid.rows)
  let head = 0
  let tail = 0
  queue[tail++] = first
  reachable[first] = 1
  while (head < tail) {
    const idx = queue[head++]
    const i = idx % grid.cols
    const j = (idx / grid.cols) | 0
    for (let dj = -1; dj <= 1; dj += 1) {
      const nj = j + dj
      if (nj < 0 || nj >= grid.rows) continue
      for (let di = -1; di <= 1; di += 1) {
        if (di === 0 && dj === 0) continue
        const ni = i + di
        if (ni < 0 || ni >= grid.cols) continue
        const nIdx = nj * grid.cols + ni
        if (reachable[nIdx] || grid.blocked[nIdx]) continue
        reachable[nIdx] = 1
        queue[tail++] = nIdx
      }
    }
  }
  return reachable
}

/** Does any free+reachable cell sit within the waypoint's pass radius? */
function waypointReached(grid: Grid, reachable: Uint8Array, wp: Waypoint): boolean {
  const r = Math.max(wp.passRadius, GRID_STEP / 2)
  const rSq = wp.passRadius * wp.passRadius
  const i0 = Math.max(0, Math.ceil((wp.point.x - r - grid.x0) / GRID_STEP))
  const i1 = Math.min(grid.cols - 1, Math.floor((wp.point.x + r - grid.x0) / GRID_STEP))
  const j0 = Math.max(0, Math.ceil((wp.point.z - r - grid.z0) / GRID_STEP))
  const j1 = Math.min(grid.rows - 1, Math.floor((wp.point.z + r - grid.z0) / GRID_STEP))
  const near = nearestCell(grid, wp.point)
  for (let j = j0; j <= j1; j += 1) {
    const cz = grid.z0 + j * GRID_STEP
    for (let i = i0; i <= i1; i += 1) {
      const dx = grid.x0 + i * GRID_STEP - wp.point.x
      const dz = cz - wp.point.z
      // Circular pass window — a bounding-box cell in the corner counts only
      // if it is genuinely within the game's pass radius.
      if (dx * dx + dz * dz > rSq) continue
      const idx = j * grid.cols + i
      if (!grid.blocked[idx] && reachable[idx]) return true
    }
  }
  // Zero-radius waypoints (START): fall back to the exact nearest cell.
  return !grid.blocked[near] && reachable[near] === 1
}

function blockersCrossing(a: Point, b: Point, obstacles: Obstacle[], pass: 'all' | 'jumpable' | 'unjumpable'): RouteBlocker[] {
  const list: RouteBlocker[] = []
  for (const obstacle of obstacles) {
    if (pass === 'jumpable' && !obstacle.jumpPassable) continue
    if (pass === 'unjumpable' && obstacle.jumpPassable) continue
    const reach = obstacle.radius + CONFIG.player.ballRadius + ROUTE_MARGIN
    if (segmentDistance(obstacle.point, a, b) >= reach) continue
    list.push({ id: obstacle.id, type: obstacle.type, label: obstacle.label })
  }
  return list
}

/**
 * Validate the route of a course. Deterministic; the editor calls it from
 * `panel.sync()` (every non-drag mutation, drag end, undo/redo) and from
 * `Editor.testPlay()`.
 */
export function validateRoute(course: WemblyCourse): RouteValidation {
  const waypoints = waypointLabelsAndPoints(course)
  const { obstacles, terrainOk } = obstaclesOf(course, waypoints)

  const rollingGrid = buildGrid(course, obstacles, false)
  const jumpGrid = buildGrid(course, obstacles, true)
  const start = waypoints[0].point
  const rollingReach = flood(rollingGrid, start)
  const jumpReach = flood(jumpGrid, start)

  const reachedRolling = waypoints.map(w => waypointReached(rollingGrid, rollingReach, w))
  const reachedJump = waypoints.map(w => waypointReached(jumpGrid, jumpReach, w))

  const segments: RouteSegment[] = []
  for (let i = 0; i + 1 < waypoints.length; i += 1) {
    const from = waypoints[i]
    const to = waypoints[i + 1]
    const rolling = blockersCrossing(from.point, to.point, obstacles, 'all')
    const jumpCleared = blockersCrossing(from.point, to.point, obstacles, 'jumpable')
    const unjumpable = blockersCrossing(from.point, to.point, obstacles, 'unjumpable')
    let status: RouteStatus
    if (reachedRolling[i] && reachedRolling[i + 1]) status = 'open'
    else if (reachedJump[i] && reachedJump[i + 1]) status = 'difficult'
    else status = 'blocked'
    segments.push({ index: i, from: from.label, to: to.label, status, rolling, jumpCleared, unjumpable })
  }

  let status: RouteStatus = 'open'
  for (const segment of segments) {
    if (WORST[segment.status] > WORST[status]) status = segment.status
  }
  if (!terrainOk) status = 'blocked'

  // Report the objects to move/delete: the jump-tight obstacles crossed by
  // the first segment the jump flood cannot get past (START itself blocked
  // counts as segment 0 with no reachable side).
  let firstBreak = -1
  for (let i = 0; i < waypoints.length; i += 1) {
    if (reachedJump[i]) firstBreak = i
    else break
  }
  // firstBreak = index of last jump-reached waypoint; affected leg starts there.
  // If even START is unreachable, the affected leg is segment 0.
  const legStart = firstBreak < 0 ? 0 : firstBreak
  const blocking: RouteBlocker[] = []
  if (status === 'blocked' && legStart + 1 < waypoints.length) {
    const seen = new Set<string>()
    for (const blocker of blockersCrossing(
      waypoints[legStart].point,
      waypoints[legStart + 1].point,
      obstacles,
      'unjumpable',
    )) {
      if (seen.has(blocker.id)) continue
      seen.add(blocker.id)
      blocking.push(blocker)
    }
  }

  return { status, segments, blocking, terrainOk }
}

/** Status → display label. */
export function routeStatusLabel(status: RouteStatus): string {
  return status === 'open' ? 'OPEN' : status === 'difficult' ? 'DIFFICULT' : 'BLOCKED'
}
