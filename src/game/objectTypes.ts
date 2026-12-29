/**
 * Single-source registry for course object types.
 *
 * Everything the editor and game need to know about a placeable type lives
 * here: default properties, inspector fields, palette order, collision radius
 * and behaviour flags. Adding a new obstacle in the future means:
 *
 *   1. add the type to `CourseObjectType`,
 *   2. add its spec to `OBJECT_SPECS`,
 *   3. add a mesh factory to `OBJECT_MESHES` in `render.ts`.
 *
 * The palette, inspector, serialization validation, gizmos and the core-loop
 * collision all derive from these two records, so no other file needs edits.
 * This module is pure data — no Three.js, no DOM.
 */

export type PropField = { key: string; label: string; step: string }

export type ObjectSpec = {
  /** Default label generator for newly placed instances. */
  label: (n: number) => string
  /** One-line palette hint. */
  hint: string
  /** Collision radius in world units at scale 1 (used for gizmos + core loop). */
  radius: number
  /** May be nudged by a valid hit (chairs only). */
  movable: boolean
  /** Sacred obstacles (bicycles) never move and get the respect message. */
  sacred: boolean
  /** Clears only when the ball reaches `properties.jumpClearance` (metres above ground). */
  jumpable: boolean
  /** Default `properties` stamped on placement. */
  defaults: Record<string, unknown>
  /** Numeric inspector fields rendered for this type. */
  fields: PropField[]
}

export type CourseObjectType =
  | 'gate'
  | 'chair'
  | 'bicycle'
  | 'crate'
  | 'rock'
  | 'nap-man'
  | 'fallen-tree'
  | 'fallen-tree-with-jump'
  | 'big-tree'
  | 'small-tree'
  | 'slope-zone'

export const OBJECT_SPECS: Record<CourseObjectType, ObjectSpec> = {
  gate: {
    label: n => `G${n}`,
    hint: 'ordered passage',
    radius: 0.6,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { width: 3.2, height: 2.8, collision: 'pass-through' },
    fields: [
      { key: 'width', label: 'WIDTH', step: '0.1' },
      { key: 'height', label: 'HEIGHT', step: '0.1' },
    ],
  },
  chair: {
    label: n => `Chair ${n}`,
    hint: 'moves once on hit',
    radius: 0.95,
    movable: true,
    sacred: false,
    jumpable: false,
    defaults: { collision: 'stable-once-hit', movement: 'one-valid-hit' },
    fields: [],
  },
  bicycle: {
    label: n => `Sacred bicycle ${n}`,
    hint: 'sacred — never moves',
    radius: 0.9,
    movable: false,
    sacred: true,
    jumpable: false,
    defaults: { sacred: true, collision: 'solid' },
    fields: [],
  },
  crate: {
    label: n => `Crate ${n}`,
    hint: 'solid obstacle',
    radius: 0.7,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { collision: 'solid' },
    fields: [],
  },
  rock: {
    label: n => `Rock ${n}`,
    hint: 'solid obstacle',
    radius: 0.72,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { collision: 'solid' },
    fields: [],
  },
  'nap-man': {
    label: n => `Nap-Man ${n}`,
    hint: 'sleeping — soft bounce',
    radius: 1.1,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { fixed: true, deflection: 0.45, speedLoss: 0.34, snoreCooldownSeconds: 4 },
    fields: [
      { key: 'deflection', label: 'DEFLECTION', step: '0.05' },
      { key: 'speedLoss', label: 'SPEED LOSS', step: '0.01' },
      { key: 'snoreCooldownSeconds', label: 'SNORE s', step: '0.5' },
    ],
  },
  'fallen-tree': {
    label: n => `Fallen tree ${n}`,
    hint: 'fixed log — blocks rolling',
    radius: 1.5,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { fixed: true, collision: 'solid' },
    fields: [],
  },
  'fallen-tree-with-jump': {
    label: n => `Jump log ${n}`,
    hint: 'clears at/above threshold',
    radius: 1.2,
    movable: false,
    sacred: false,
    jumpable: true,
    defaults: { fixed: true, collision: 'jump-clearance', jumpClearance: 0.7 },
    fields: [{ key: 'jumpClearance', label: 'JUMP CLEAR m', step: '0.05' }],
  },
  'big-tree': {
    label: n => `Big tree ${n}`,
    hint: 'park event landmark; choose its event in the inspector',
    radius: 2.4,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { fixed: true, immovable: true, collision: 'solid' },
    fields: [],
  },
  'small-tree': {
    label: n => `Small tree ${n}`,
    hint: 'immovable — small radius',
    radius: 1,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { fixed: true, immovable: true, collision: 'solid' },
    fields: [],
  },
  'slope-zone': {
    label: n => `Slope ${n}`,
    hint: 'stamps a slope bump',
    radius: 0.6,
    movable: false,
    sacred: false,
    jumpable: false,
    defaults: { radius: 8, strength: 0.6 },
    fields: [
      { key: 'radius', label: 'RADIUS', step: '0.5' },
      { key: 'strength', label: 'STRENGTH m', step: '0.05' },
    ],
  },
}

/** Palette order shown in the editor (terrain brush stays a separate control). */
export const PALETTE: CourseObjectType[] = [
  'gate',
  'chair',
  'bicycle',
  'crate',
  'rock',
  'nap-man',
  'fallen-tree',
  'fallen-tree-with-jump',
  'big-tree',
  'small-tree',
  'slope-zone',
]

/** Every recognized type (used by `loadCourse` to validate imported JSON). */
export const OBJECT_TYPES: CourseObjectType[] = Object.keys(OBJECT_SPECS) as CourseObjectType[]

/** Fetch the spec for a type (always defined — keys are the union). */
export function objectSpec(type: CourseObjectType): ObjectSpec {
  return OBJECT_SPECS[type]
}

export function isCourseObjectType(value: unknown): value is CourseObjectType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(OBJECT_SPECS, value)
}
