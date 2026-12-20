import { formatCourseIssues, validateCourseFile } from '../../shared/course/validate'

export type ObjectType = 'gate' | 'chair' | 'bicycle' | 'crate' | 'rock' | 'nap-man' | 'fallen-tree' | 'fallen-tree-with-jump' | 'big-tree' | 'small-tree'

export type Transform = {
  /** Normalized field coordinates. x/z always stay in [0, 1]; y is world-space height. */
  x: number
  y: number
  z: number
  rotationY: number
  scale: number
}

export type CourseObject = {
  id: string
  type: ObjectType
  label: string
  transform: Transform
  locked: boolean
  properties: Record<string, string | number | boolean>
}

export type CourseDocument = {
  version: 2
  name: 'Wembly'
  bounds: { width: number; depth: number }
  seed: number
  grassHeight: number
  valley: { x: number; z: number; width: number; depth: number; fixed: true }
  objects: CourseObject[]
  orderedGates: string[]
}

export type Vec2 = { x: number; z: number }
export type ShotState = { position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number }; handleHeight: number; verticalLaunch: number }
export type TreeShotResult = ShotState & { collided: boolean; cleared: boolean; obstacleMoved: boolean }
export type RouteValidation = { status: 'open' | 'difficult' | 'blocked'; rollingRoute: boolean; jumpRoute: boolean; playable: boolean; blockers: Array<{ id: string; type: ObjectType; segment: number; reason: string }>; overlapping: Array<{ ids: [string, string]; distance: number }>; affectedSegments: number[] }
export const OBJECT_TYPES: ObjectType[] = ['gate', 'chair', 'bicycle', 'crate', 'rock', 'nap-man', 'fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree']
export const TREE_TYPES: ObjectType[] = ['fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree']
export const WEMBLY_START: Vec2 = { x: 0.08, z: 0.5 }
export const WEMBLY_FINISH: Vec2 = { x: 0.92, z: 0.5 }

export const WEMBLY_BOUNDS = { width: 120, depth: 80 } as const
export const DEFAULT_SEED = 7331
export const MAX_GRASS_HEIGHT = 1
export const MIN_GRASS_HEIGHT = 0

export const OBSTACLE_PROFILES: Partial<Record<ObjectType, Record<string, string | number | boolean>>> = {
  'fallen-tree': { fixed: true, collision: 'solid', collisionRadius: 0.72, rollingShotCollision: true },
  'fallen-tree-with-jump': { fixed: true, collision: 'solid-unless-cleared', collisionRadius: 0.62, rollingShotCollision: true, elevatedJumpClear: true, requiredJumpHeight: 1.6, clearanceHeight: 1.6 },
  'big-tree': { fixed: true, collision: 'broad-solid', collisionRadius: 2.8, canopyRadius: 4.4 },
  'small-tree': { fixed: true, collision: 'solid', collisionRadius: 1.35, canopyRadius: 2.35 },
}
const clamp01 = (value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
const finite = (value: number, fallback = 0): number => Number.isFinite(value) ? value : fallback

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Deterministic height field. The elongated Wembly valley is deliberately fixed by the spec. */
export function elevationAt(normalized: Vec2, seed = DEFAULT_SEED, grassHeight = 0.62): number {
  const x = clamp01(normalized.x)
  const z = clamp01(normalized.z)
  const waves = Math.sin((x * 11.7 + seed * 0.00017)) * 0.16 + Math.cos((z * 13.1 - seed * 0.00011)) * 0.12
  const cross = Math.sin((x + z) * 18.2 + seed * 0.00007) * 0.035
  const dx = (x - 0.5) / 0.34
  const dz = (z - 0.53) / 0.16
  const valley = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz))
  const turf = (grassHeight - 0.5) * 0.16
  return waves + cross + turf - valley * 0.78
}

export function insidePlayableGrass(normalized: Vec2): boolean {
  const x = clamp01(normalized.x)
  const z = clamp01(normalized.z)
  const dx = (x - 0.5) / 0.47
  const dz = (z - 0.5) / 0.39
  return dx * dx + dz * dz <= 1
}

export function worldFromNormalized(transform: Transform, bounds: { width: number; depth: number } = WEMBLY_BOUNDS): { x: number; y: number; z: number } {
  return {
    x: (clamp01(transform.x) - 0.5) * bounds.width,
    y: finite(transform.y),
    z: (clamp01(transform.z) - 0.5) * bounds.depth,
  }
}

export function normalizedFromWorld(position: { x: number; y: number; z: number }, bounds: { width: number; depth: number } = WEMBLY_BOUNDS): Transform {
  return {
    x: clamp01(position.x / bounds.width + 0.5),
    y: finite(position.y),
    z: clamp01(position.z / bounds.depth + 0.5),
    rotationY: 0,
    scale: 1,
  }
}

const DEFAULT_POSITIONS: Record<ObjectType, Vec2[]> = {
  gate: [{ x: 0.23, z: 0.26 }, { x: 0.5, z: 0.2 }, { x: 0.77, z: 0.34 }, { x: 0.67, z: 0.73 }],
  chair: [{ x: 0.16, z: 0.66 }, { x: 0.83, z: 0.2 }],
  bicycle: [{ x: 0.84, z: 0.72 }],
  crate: [{ x: 0.29, z: 0.72 }, { x: 0.38, z: 0.78 }],
  rock: [{ x: 0.7, z: 0.5 }, { x: 0.41, z: 0.25 }, { x: 0.57, z: 0.82 }],
  'nap-man': [{ x: 0.5, z: 0.59 }],
  'fallen-tree': [{ x: 0.25, z: 0.48 }], 'fallen-tree-with-jump': [{ x: 0.74, z: 0.58 }], 'big-tree': [{ x: 0.12, z: 0.18 }], 'small-tree': [{ x: 0.88, z: 0.84 }, { x: 0.14, z: 0.83 }],
}

const LABELS: Record<ObjectType, string> = {
  gate: 'Gate', chair: 'Chair', bicycle: 'Sacred bicycle', crate: 'Crate', rock: 'Rock', 'nap-man': 'Nap-Man', 'fallen-tree': 'Fallen tree', 'fallen-tree-with-jump': 'Fallen tree + jump', 'big-tree': 'Big tree', 'small-tree': 'Small tree',
}

export function createCourseObject(type: ObjectType, index: number, normalized?: Vec2, seed = DEFAULT_SEED): CourseObject {
  const pos = normalized ?? DEFAULT_POSITIONS[type][index % DEFAULT_POSITIONS[type].length] ?? { x: 0.5, z: 0.5 }
  const id = `${type}-${index + 1}`
  const y = elevationAt(pos, seed)
  const profile = OBSTACLE_PROFILES[type] ?? {}
  return {
    id,
    type,
    label: `${LABELS[type]} ${index + 1}`,
    transform: { x: clamp01(pos.x), y, z: clamp01(pos.z), rotationY: type === 'gate' ? 0 : (index % 3) * 0.35, scale: 1 },
    locked: type === 'nap-man',
    properties: type === 'gate'
      ? { width: 3.2, height: 2.8, order: index + 1, collision: 'pass-through' }
      : type === 'chair'
        ? { collision: 'stable-once-hit', movement: 'one-valid-hit' }
        : type === 'bicycle'
          ? { sacred: true, collision: 'solid' }
          : type === 'nap-man'
            ? { fixed: true, deflection: 0.45, speedLoss: 0.34, breathing: true, snore: true }
            : { collision: 'solid', ...profile },
  }
}

export function createDefaultCourse(): CourseDocument {
  const objects: CourseObject[] = []
  for (const type of OBJECT_TYPES) {
    const positions = DEFAULT_POSITIONS[type]
    positions.forEach((pos, index) => objects.push(createCourseObject(type, index, pos)))
  }
  return {
    version: 2,
    name: 'Wembly',
    bounds: { ...WEMBLY_BOUNDS },
    seed: DEFAULT_SEED,
    grassHeight: 0.62,
    valley: { x: 0.5, z: 0.53, width: 0.68, depth: 0.78, fixed: true },
    objects,
    orderedGates: objects.filter(object => object.type === 'gate').map(object => object.id),
  }
}

export function cloneCourse(course: CourseDocument): CourseDocument {
  return JSON.parse(JSON.stringify(course)) as CourseDocument
}

export function snap(value: number, step: number): number {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.05
  return Math.round(value / safeStep) * safeStep
}

export function snapTransform(transform: Transform, gridStep: number): Transform {
  return { ...transform, x: clamp01(snap(transform.x, gridStep)), y: finite(transform.y), z: clamp01(snap(transform.z, gridStep)) }
}

export function validateCourse(input: unknown): CourseDocument {
  const fallback = createDefaultCourse()
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fallback
  const raw = input as Partial<CourseDocument>
  if (raw.version !== 2 || raw.name !== 'Wembly' || !Array.isArray(raw.objects)) return fallback
  const objects = raw.objects.filter((object): object is CourseObject => {
    if (!object || typeof object !== 'object') return false
    const candidate = object as CourseObject
    return typeof candidate.id === 'string' && OBJECT_TYPES.includes(candidate.type) && !!candidate.transform
  }).map((object, index) => {
    const transform = object.transform
    return {
      id: object.id.slice(0, 64),
      type: object.type,
      label: typeof object.label === 'string' ? object.label.slice(0, 64) : `${LABELS[object.type]} ${index + 1}`,
      locked: object.locked === true || object.type === 'nap-man',
      transform: {
        x: clamp01(finite(transform.x, 0.5)), y: finite(transform.y), z: clamp01(finite(transform.z, 0.5)),
        rotationY: finite(transform.rotationY), scale: Math.min(3, Math.max(0.35, finite(transform.scale, 1))),
      },
      properties: { ...(OBSTACLE_PROFILES[object.type] ?? {}), ...(object.properties && typeof object.properties === 'object' ? { ...object.properties } : {}) },
    }
  })
  const ids = new Set(objects.map(object => object.id))
  const orderedGates = (raw.orderedGates ?? []).filter(id => typeof id === 'string' && ids.has(id) && objects.find(object => object.id === id)?.type === 'gate')
  const missingGates = objects.filter(object => object.type === 'gate' && !orderedGates.includes(object.id)).map(object => object.id)
  return {
    version: 2,
    name: 'Wembly',
    bounds: { width: Math.max(80, finite(raw.bounds?.width ?? WEMBLY_BOUNDS.width, WEMBLY_BOUNDS.width)), depth: Math.max(60, finite(raw.bounds?.depth ?? WEMBLY_BOUNDS.depth, WEMBLY_BOUNDS.depth)) },
    seed: Math.floor(finite(raw.seed ?? DEFAULT_SEED, DEFAULT_SEED)),
    grassHeight: Math.min(MAX_GRASS_HEIGHT, Math.max(MIN_GRASS_HEIGHT, finite(raw.grassHeight ?? fallback.grassHeight, fallback.grassHeight))),
    valley: { x: 0.5, z: 0.53, width: 0.68, depth: 0.78, fixed: true },
    objects,
    orderedGates: [...orderedGates, ...missingGates],
  }
}

export function serializeCourse(course: CourseDocument): string {
  return JSON.stringify(validateCourse(course), null, 2)
}

export function parseCourse(raw: string): CourseDocument {
  try { return validateCourse(JSON.parse(raw)) } catch { return createDefaultCourse() }
}

/** Strict check against the shared course schema (`shared/course/`). Returns readable issue lines. */
export function checkCourseFile(input: unknown): string[] {
  return validateCourseFile(input).errors.map(error => `${error.path || '/'}: ${error.message}`)
}

/** Import a course file strictly: throws a readable error when the file breaks the shared schema. */
export function importCourse(raw: string): CourseDocument {
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { throw new Error('course file is not valid JSON') }
  const result = validateCourseFile(parsed)
  if (!result.ok) throw new Error(`course file is not valid (${formatCourseIssues(result.errors)})`)
  return validateCourse(parsed)
}

function distanceToSegment(point: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dz = b.z - a.z
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(point.x - (a.x + t * dx), point.z - (a.z + t * dz))
}

export function resolveTreeShot(object: CourseObject, shot: ShotState): TreeShotResult {
  const profile = OBSTACLE_PROFILES[object.type] ?? {}
  const clearance = Number(profile.clearanceHeight ?? 0)
  const cleared = object.type === 'fallen-tree-with-jump' && Math.max(shot.handleHeight, shot.verticalLaunch) >= clearance
  if (cleared || !TREE_TYPES.includes(object.type)) return { ...shot, collided: false, cleared, obstacleMoved: false }
  const speed = Math.hypot(shot.velocity.x, shot.velocity.z)
  const normal = { x: Math.sign(shot.velocity.x || 1), z: Math.sign(shot.velocity.z || 1) }
  return { ...shot, velocity: { x: finite(shot.velocity.x * 0.28 + normal.x * speed * 0.12), y: finite(shot.velocity.y * 0.35), z: finite(shot.velocity.z * 0.28 - normal.z * speed * 0.12) }, collided: true, cleared: false, obstacleMoved: false }
}

export function validateTreeRoutes(course: CourseDocument): RouteValidation {
  const gates = course.orderedGates.map(id => course.objects.find(object => object.id === id)).filter((object): object is CourseObject => !!object).map(object => ({ x: object.transform.x, z: object.transform.z }))
  const points = [WEMBLY_START, ...gates, WEMBLY_FINISH]
  const blockers: RouteValidation['blockers'] = []
  const jumpBlockers: RouteValidation['blockers'] = []
  for (let segment = 0; segment < points.length - 1; segment += 1) {
    for (const object of course.objects.filter(item => TREE_TYPES.includes(item.type))) {
      const profile = OBSTACLE_PROFILES[object.type] ?? {}
      const radius = Number(profile.collisionRadius ?? 0.5) / 80
      if (distanceToSegment({ x: object.transform.x, z: object.transform.z }, points[segment], points[segment + 1]) <= radius) {
        const entry = { id: object.id, type: object.type, segment, reason: object.type === 'fallen-tree-with-jump' ? 'jump clearance required' : 'tree collision radius blocks rolling route' }
        blockers.push(entry)
        if (object.type !== 'fallen-tree-with-jump') jumpBlockers.push(entry)
      }
    }
  }
  const overlapping: RouteValidation['overlapping'] = []
  const trees = course.objects.filter(object => TREE_TYPES.includes(object.type))
  trees.forEach((a, i) => trees.slice(i + 1).forEach(b => { const distance = Math.hypot(a.transform.x - b.transform.x, a.transform.z - b.transform.z); const limit = (Number(OBSTACLE_PROFILES[a.type]?.collisionRadius ?? 1) + Number(OBSTACLE_PROFILES[b.type]?.collisionRadius ?? 1)) / 80; if (distance < limit) overlapping.push({ ids: [a.id, b.id], distance }) }))
  const rollingRoute = blockers.length === 0
  const jumpRoute = jumpBlockers.length === 0
  return { status: !jumpRoute ? 'blocked' : blockers.length ? 'difficult' : 'open', rollingRoute, jumpRoute, playable: jumpRoute, blockers, overlapping, affectedSegments: [...new Set(blockers.map(item => item.segment))] }
}

export type ChairState = { position: { x: number; y: number; z: number }; hasMoved: boolean; collisionEnabled: boolean }

/** One valid hit can move a chair exactly once. Subsequent contacts are stable no-ops. */
export function resolveChairHit(state: ChairState, hit: { valid: boolean; impulse: { x: number; y: number; z: number } }): ChairState {
  if (!hit.valid || state.hasMoved || !state.collisionEnabled) return { ...state, position: { ...state.position } }
  const length = Math.hypot(hit.impulse.x, hit.impulse.y, hit.impulse.z)
  if (!Number.isFinite(length) || length < 0.001) return { ...state, position: { ...state.position } }
  const scale = Math.min(1.75, 0.45 + length * 0.12)
  const next = {
    x: finite(state.position.x) + (hit.impulse.x / length) * scale,
    y: Math.max(0, finite(state.position.y) + Math.min(0.18, Math.max(-0.18, hit.impulse.y * 0.02))),
    z: finite(state.position.z) + (hit.impulse.z / length) * scale,
  }
  return { position: next, hasMoved: true, collisionEnabled: true }
}

export type NapManImpact = { position: { x: number; y: number; z: number }; speed: number; deflection: { x: number; z: number } }
export function resolveNapManImpact(napMan: { fixed: boolean; deflection: number; speedLoss: number }, ball: NapManImpact): NapManImpact {
  if (!napMan.fixed) return ball
  const len = Math.hypot(ball.deflection.x, ball.deflection.z) || 1
  const amount = Math.min(0.9, Math.max(0, napMan.deflection))
  return {
    ...ball,
    speed: Math.max(0, ball.speed * (1 - Math.min(0.8, Math.max(0, napMan.speedLoss)))),
    deflection: { x: ball.deflection.x / len * amount, z: ball.deflection.z / len * amount },
  }
}
