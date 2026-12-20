export type Point = { x: number, z: number }
type Position = Point & { y: number }
export type Collider = {
  id: string, kind: string, center: Position, radius: number,
  axisX: number, axisZ: number, halfLength: number, clearance: number | null,
}
export type Target = { center: Position, radius: number, label: string }
export const BALL_RADIUS = 0.22
export const CONTACT_SKIN = 0.01
export const GRAVITY = 9.81
export const MAX_HANDLE_HEIGHT = 1.1
export const grassSpeed = { Trimmed: 1.15, Lawn: 1, High: 0.72 }
export function launchComponents(charge: number, handleHeight: number, speedMultiplier: number) {
  const angle = Math.min(46, 4 + handleHeight * 38) * Math.PI / 180
  const speed = (0.65 + charge * 8.35) * speedMultiplier
  return { angle, horizontal: speed * Math.cos(angle), vertical: speed * Math.sin(angle) }
}

// The planar nearest-point calculation used by live contacts and the validator.
export function contactOffset(point: Point, c: Collider) {
  const x = point.x - c.center.x, z = point.z - c.center.z
  if (!c.halfLength) return { x, z }
  const along = x * c.axisX + z * c.axisZ
  const overhang = along - Math.max(-c.halfLength, Math.min(c.halfLength, along))
  const lateral = z * c.axisX - x * c.axisZ
  return { x: overhang * c.axisX - lateral * c.axisZ, z: overhang * c.axisZ + lateral * c.axisX }
}
export function clearanceY(c: Collider) {
  return c.center.y + (c.clearance ?? 0) + BALL_RADIUS
}
export function inTarget(point: Position, { center, radius }: Target) {
  return (point.x - center.x) ** 2 + (point.y - center.y) ** 2 + (point.z - center.z) ** 2 < radius ** 2
}
const signedDistance = (point: Point, c: Collider) => {
  const d = contactOffset(point, c)
  return Math.hypot(d.x, d.z) - c.radius - BALL_RADIUS
}
export type RouteResult = {
  status: "open" | "blocked" | "jump" | "uncertain",
  segment?: string, obstacles: Collider[],
}

export function validateCourse(start: Point, targets: Target[], colliders: Collider[], limitX: number, limitZ: number,
  groundY: (x: number, z: number) => number): RouteResult {
  const segment = (i: number) => `${targets[i - 1]?.label ?? "Pentagram"} → ${targets[i].label}`
  // Contacts precede target checks. If a fixed collider contains the entire projected target,
  // it ejects the ball at every height. A later contact can only land it on that collider’s
  // expanded surface, so require every later static surface to miss the target. Chairs can move.
  for (const [i, target] of targets.entries()) {
    for (let j = colliders.length - 1; j >= 0; j--) {
      const c = colliders[j], distance = signedDistance(target.center, c)
      if (c.kind === "chair") break
      if (distance + target.radius < -1e-8 && c.clearance === null) {
        return { status: "blocked", segment: segment(i), obstacles: [c] }
      }
      if (distance + target.radius < -1e-8 || distance - target.radius > CONTACT_SKIN + 1e-8) continue
      break
    }
  }

  // ponytail: bounded grid plus selected straight shots, not a shot planner. Narrow gaps, other
  // launches and banks can be missed; only the analytic proof above disables Test Play.
  const step = 0.25, nx = Math.ceil(2 * limitX / step), nz = Math.ceil(2 * limitZ / step)
  const dx = 2 * limitX / nx, dz = 2 * limitZ / nz, stride = nx + 1
  const surface = (x: number, z: number) => groundY(x, z) + BALL_RADIUS
  const points = Array.from({ length: stride * (nz + 1) }, (_, index) => {
    const x = index % stride * dx - limitX, z = Math.floor(index / stride) * dz - limitZ
    return { x, z, y: surface(x, z) }
  })
  const nearest = ({ x, z }: Point) => Math.round((z + limitZ) / dz) * stride + Math.round((x + limitX) / dx)
  const edgeClear = (a: Point, b: Point, distanceA: number, distanceB: number) =>
    Math.min(distanceA, distanceB) >= Math.hypot(a.x - b.x, a.z - b.z) / 2
  const margin = (point: Point) => Math.min(...colliders.map(c => signedDistance(point, c)))
  const margins = points.map(margin)
  const initial = nearest(start)
  const seeds = edgeClear(start, points[initial], margin(start), margins[initial]) ? [initial] : []
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  const jumps = colliders.filter(c => c.clearance !== null)
  const flights = new Map<number, number[]>()
  const launches = [0.46, 0.65, 0.83, 1].map(charge => launchComponents(charge, MAX_HANDLE_HEIGHT, grassSpeed.Trimmed))
  let flightBudget = 6000
  const jumpDestinations = (index: number) => {
    const cached = flights.get(index)
    if (cached) return cached
    const result: number[] = []
    flights.set(index, result)
    const from = points[index]
    const nearby = colliders.filter(c => signedDistance(from, c) < 14)
    if (!nearby.some(c => c.clearance !== null && signedDistance(from, c) < 4)) return result
    const dt = 1 / 60
    for (const [ux, uz] of directions) for (const launch of launches) {
      if (flightBudget-- <= 0) return result
      const stride = launch.horizontal * dt
      let previous = from, vertical = launch.vertical, crossed = false
      for (let frame = 1; frame <= 120; frame++) {
        const x = from.x + frame * ux * stride, z = from.z + frame * uz * stride
        if (Math.abs(x) > limitX || Math.abs(z) > limitZ) break
        vertical -= GRAVITY * dt
        const floor = surface(x, z)
        const next = { x, z, y: Math.max(floor, previous.y + vertical * dt) }
        const midpoint = { x: (previous.x + x) / 2, z: (previous.z + z) / 2 }
        let clear = true
        for (const c of nearby) {
          const distance = signedDistance(midpoint, c)
          if (distance >= stride / 2) continue
          if (c.clearance === null || Math.min(previous.y, next.y) < clearanceY(c)) { clear = false; break }
          if (distance < 0) crossed = true
        }
        if (!clear) break
        if (next.y === floor) {
          const to = nearest(next)
          if (crossed && edgeClear(next, points[to], margin(next), margins[to])) result.push(to)
          break
        }
        previous = next
      }
    }
    return result
  }

  const search = (allowJumps: boolean) => {
    let reached = seeds
    for (const [i, target] of targets.entries()) {
      const visited = new Uint8Array(points.length), queue = reached.slice()
      for (const j of reached) visited[j] = 1
      reached = []
      for (let q = 0; q < queue.length; q++) {
        const index = queue[q], p = points[index]
        if (inTarget(p, target)) reached.push(index)
        const put = (next: number) => {
          if (!visited[next]) { visited[next] = 1; queue.push(next) }
        }
        for (const [u, v] of directions) {
          const col = index % stride + u, row = Math.floor(index / stride) + v
          if (col < 0 || col > nx || row < 0 || row > nz) continue
          const next = row * stride + col
          if (!visited[next] && edgeClear(p, points[next], margins[index], margins[next])) put(next)
        }
        if (allowJumps) for (const to of jumpDestinations(index)) put(to)
      }
      if (!reached.length) return i
    }
    return -1
  }

  const missing = search(false)
  if (missing < 0) return { status: "open", obstacles: [] }
  if (jumps.length && search(true) < 0) return { status: "jump", segment: segment(missing), obstacles: jumps }
  return {
    status: "uncertain", segment: segment(missing),
    obstacles: colliders.filter(c => signedDistance(targets[missing].center, c) < targets[missing].radius + step),
  }
}
