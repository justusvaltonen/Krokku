/** Data-driven Wembly course model. The course is authored in `wembly-course.json`
 * (produced by the level editor) using normalized 0..1 coordinates mapped onto field
 * bounds; the fixed Wembly valley and seeded elevations are derived from it. */

import { rng } from './rng'
import { OBJECT_TYPES } from './objectTypes'

// The type union + validation list live in the single-source registry.
export type { CourseObjectType } from './objectTypes'
import type { CourseObjectType } from './objectTypes'

export type CourseTransform = {
  x: number
  y: number
  z: number
  rotationY: number
  scale: number
}

export type CourseObject = {
  id: string
  type: CourseObjectType
  label: string
  locked: boolean
  transform: CourseTransform
  properties: Record<string, unknown>
}

export type CourseValley = { x: number; z: number; width: number; depth: number; fixed: boolean }

export type WemblyCourse = {
  version: number
  name: string
  bounds: { width: number; depth: number }
  seed: number
  grassHeight: number
  valley: CourseValley
  objects: CourseObject[]
  orderedGates: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Validate + normalize a raw course object (e.g. imported JSON). Throws on malformed input. */
export function loadCourse(raw: unknown): WemblyCourse {
  if (!isRecord(raw)) throw new Error('course: must be an object')
  const boundsRaw = isRecord(raw.bounds) ? raw.bounds : {}
  const valleyRaw = isRecord(raw.valley) ? raw.valley : {}
  const objects = Array.isArray(raw.objects) ? raw.objects : []
  const orderedGates = Array.isArray(raw.orderedGates) ? raw.orderedGates.filter((g): g is string => typeof g === 'string') : []

  const courseObjects: CourseObject[] = objects.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`course: object[${index}] must be an object`)
    const transform = isRecord(entry.transform) ? entry.transform : {}
    const type = OBJECT_TYPES.includes(entry.type as CourseObjectType)
      ? (entry.type as CourseObjectType)
      : 'crate'
    return {
      id: typeof entry.id === 'string' ? entry.id : `${type}-${index}`,
      type,
      label: typeof entry.label === 'string' ? entry.label : type,
      locked: entry.locked === true,
      transform: {
        x: num(transform.x, 0.5),
        y: num(transform.y, 0),
        z: num(transform.z, 0.5),
        rotationY: num(transform.rotationY, 0),
        scale: num(transform.scale, 1),
      },
      properties: isRecord(entry.properties) ? entry.properties : {},
    }
  })

  return {
    version: num(raw.version, 1),
    name: typeof raw.name === 'string' ? raw.name : 'Wembly',
    bounds: { width: num(boundsRaw.width, 120), depth: num(boundsRaw.depth, 80) },
    seed: num(raw.seed, 1),
    grassHeight: num(raw.grassHeight, 0.9),
    valley: {
      x: num(valleyRaw.x, 0.5),
      z: num(valleyRaw.z, 0.5),
      width: num(valleyRaw.width, 0.6),
      depth: num(valleyRaw.depth, 0.6),
      fixed: valleyRaw.fixed !== false,
    },
    objects: courseObjects,
    orderedGates,
  }
}

/** Normalized (0..1) start point of the START / PENTAGRAM marker. Shared by the
 *  game, the editor and route validation so the three never drift apart. */
export const START_NORM = { x: 0.12, z: 0.86 }

/** Normalized (0..1) position of the FINISH STICK (win requires a 3-D distance
 *  of < 1 m from the ball to this point). */
export const FINISH_NORM = { x: 0.88, z: 0.14 }

/** Normalized (0..1) x -> world x centered on the field. */
export function toWorldX(nx: number, course: WemblyCourse): number {
  return (nx - 0.5) * course.bounds.width
}

/** Normalized (0..1) z -> world z centered on the field. */
export function toWorldZ(nz: number, course: WemblyCourse): number {
  return (nz - 0.5) * course.bounds.depth
}

export function toWorld(x: number, z: number, course: WemblyCourse): { x: number; z: number } {
  return { x: toWorldX(x, course), z: toWorldZ(z, course) }
}

export function toNormalizedX(wx: number, course: WemblyCourse): number {
  return wx / course.bounds.width + 0.5
}

export function toNormalizedZ(wz: number, course: WemblyCourse): number {
  return wz / course.bounds.depth + 0.5
}

/** Fixed valley center in world coordinates. */
export function valleyWorld(course: WemblyCourse): { x: number; z: number } {
  return toWorld(course.valley.x, course.valley.z, course)
}

/** Spec §9 central-biased 0..1 sampler (mostly 0.42..0.58, rare tails). */
export function sampleNormalizedSlope(random: () => number): number {
  const r = random()
  if (r < 0.04) return 0.2 + random() * 0.1
  if (r < 0.08) return 0.7 + random() * 0.1
  if (r < 0.2) return 0.3 + random() * 0.1
  if (r < 0.32) return 0.6 + random() * 0.1
  return 0.42 + random() * 0.16
}

/** Resolution of the seeded elevation control grid (spec §9 pipeline: 10 × 15). */
export const ELEVATION_COLS = 10
export const ELEVATION_ROWS = 15
/** World-height envelope of each control node before smoothing, in metres. */
const ELEVATION_AMPLITUDE = 0.42
const ELEVATION_SMOOTH_PASSES = 2

/** Build + smooth the seeded elevation node grid for a course seed (deterministic). */
export function elevationGrid(seed: number): Float32Array {
  const random = rng(seed)
  let current = new Float32Array(ELEVATION_COLS * ELEVATION_ROWS)
  for (let i = 0; i < current.length; i += 1) {
    current[i] = (sampleNormalizedSlope(random) - 0.5) * 2 * ELEVATION_AMPLITUDE
  }
  // Spec §9 step 3: smooth neighbouring cells so slopes read broad, not noisy.
  for (let pass = 0; pass < ELEVATION_SMOOTH_PASSES; pass += 1) {
    const next = new Float32Array(current.length)
    for (let j = 0; j < ELEVATION_ROWS; j += 1) {
      for (let i = 0; i < ELEVATION_COLS; i += 1) {
        let sum = 0
        let count = 0
        for (let dj = -1; dj <= 1; dj += 1) {
          for (let di = -1; di <= 1; di += 1) {
            const ni = i + di
            const nj = j + dj
            if (ni < 0 || nj < 0 || ni >= ELEVATION_COLS || nj >= ELEVATION_ROWS) continue
            sum += current[nj * ELEVATION_COLS + ni]
            count += 1
          }
        }
        next[j * ELEVATION_COLS + i] = sum / count
      }
    }
    current = next
  }
  return current
}

// Generated elevations are derived from the seed alone (normalized space), so cache
// per seed: two courses with the same seed always produce identical terrain.
const elevationCache = new Map<number, Float32Array>()
function elevationNodes(seed: number): Float32Array {
  const cached = elevationCache.get(seed)
  if (cached) return cached
  const nodes = elevationGrid(seed)
  elevationCache.set(seed, nodes)
  return nodes
}

/** Bilinear sample of the seeded elevation grid at normalized (u, v), in metres. */
function seededHeight(u: number, v: number, nodes: Float32Array): number {
  const x = Math.max(0, Math.min(ELEVATION_COLS - 1, u * (ELEVATION_COLS - 1)))
  const y = Math.max(0, Math.min(ELEVATION_ROWS - 1, v * (ELEVATION_ROWS - 1)))
  const i0 = Math.max(0, Math.min(ELEVATION_COLS - 2, Math.floor(x)))
  const j0 = Math.max(0, Math.min(ELEVATION_ROWS - 2, Math.floor(y)))
  const fx = x - i0
  const fy = y - j0
  const h00 = nodes[j0 * ELEVATION_COLS + i0]
  const h10 = nodes[j0 * ELEVATION_COLS + i0 + 1]
  const h01 = nodes[(j0 + 1) * ELEVATION_COLS + i0]
  const h11 = nodes[(j0 + 1) * ELEVATION_COLS + i0 + 1]
  return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy
}

/** Deterministic terrain wobble phases derived from the course seed so two seeds
 *  produce different (but individually stable) elevation fields. Cached: groundY is
 *  called in tight loops. */
const phaseCache = new Map<number, readonly [number, number, number]>()
function terrainPhases(seed: number): readonly [number, number, number] {
  const cached = phaseCache.get(seed)
  if (cached) return cached
  const random = rng(seed)
  const phases = [random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2] as const
  phaseCache.set(seed, phases)
  return phases
}

/**
 * Procedural ground height at a world position: seeded gentle wobble plus a fixed
 * valley basin plus editor-authored slope zones. Deterministic and finite for any
 * input (no RNG at query time — phases are cached per seed).
 */
export function groundY(x: number, z: number, course: WemblyCourse): number {
  const [p1, p2, p3] = terrainPhases(course.seed)
  const base =
    0.12 * Math.sin(x * 0.068 + p1) +
    0.17 * Math.cos(z * 0.055 + p2) +
    0.07 * Math.sin((x + z) * 0.125 + p3)
  // Seeded generated elevation (spec §6/§9): a smoothed control grid sampled in
  // normalized space, so resizing the field keeps the same elevation character.
  const u = course.bounds.width > 0 ? x / course.bounds.width + 0.5 : 0.5
  const w = course.bounds.depth > 0 ? z / course.bounds.depth + 0.5 : 0.5
  const generated = seededHeight(u, w, elevationNodes(course.seed))
  const v = valleyWorld(course)
  const halfW = (course.valley.width * course.bounds.width) / 2
  const halfD = (course.valley.depth * course.bounds.depth) / 2
  const dx = (x - v.x) / halfW
  const dz = (z - v.z) / halfD
  const dist = Math.sqrt(dx * dx + dz * dz)
  const basin = dist < 1 ? (1 - dist * dist) * 0.6 : 0
  let height = (base + generated) * course.grassHeight - basin
  // Editor-authored slope zones: smooth bumps/dips stamped as course objects.
  for (const obj of course.objects) {
    if (obj.type !== 'slope-zone') continue
    const zx = toWorldX(obj.transform.x, course)
    const zz = toWorldZ(obj.transform.z, course)
    const radius = zoneRadius(obj)
    const sx = (x - zx) / radius
    const sz = (z - zz) / radius
    const d2 = sx * sx + sz * sz
    if (d2 >= 1) continue
    const falloff = 1 - d2
    height += zoneStrength(obj) * falloff * falloff
  }
  return height
}

/** World-space radius of a slope-zone object (properties.radius, default 8). */
export function zoneRadius(obj: CourseObject): number {
  const radius = obj.properties.radius
  const value = typeof radius === 'number' && Number.isFinite(radius) && radius > 0 ? radius : 8
  return value
}

/** Peak height change of a slope-zone in metres (properties.strength, clamped ±2.5). */
export function zoneStrength(obj: CourseObject): number {
  const raw = obj.properties.strength
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0.6
  return Math.max(-2.5, Math.min(2.5, value))
}

/** Gate objects in the authored circuit order (falls back to scene order). */
export function gatesInOrder(course: WemblyCourse): CourseObject[] {
  const gates = course.objects.filter(o => o.type === 'gate')
  if (course.orderedGates.length === 0) return gates
  const byId = new Map(gates.map(g => [g.id, g]))
  const ordered: CourseObject[] = []
  for (const id of course.orderedGates) {
    const gate = byId.get(id)
    if (gate) {
      ordered.push(gate)
      byId.delete(id)
    }
 
  }
  // Append any gates missing from orderedGates so none are dropped.
  for (const gate of byId.values()) ordered.push(gate)
  return ordered
}

/** Deterministic elevation samples for a course seed (used by the editor overlay). */
export function elevationSamples(course: WemblyCourse, count: number): number[] {
  const random = rng(course.seed)
  const samples: number[] = []
  for (let i = 0; i < count; i += 1) samples.push(random())
  return samples
}
