/**
 * Pure editor document model (no Three.js, no DOM).
 *
 * The editor operates on the game's own `WemblyCourse` format: every mutation
 * returns a new `EditorState`, undo/redo snapshots the serialized document, and
 * all geometry decisions (snap, clamp to playable margin) are testable here.
 */

import { loadCourse, toNormalizedX, toNormalizedZ, toWorldX, toWorldZ } from '../game/world'
import { assertValidCourseFile } from '../game/courseSchema'
import type { WemblyCourse } from '../game/world'
import { OBJECT_SPECS, PALETTE } from '../game/objectTypes'
import type { CourseObjectType } from '../game/objectTypes'

// Palette order comes from the registry so new types appear automatically.
export { PALETTE }

/** World-space grid size used when snapping is enabled. */
export const DEFAULT_GRID = 4
/** World-space margin (spec: playableMargin = 5) kept clear of the field edge. */
export const PLAYABLE_MARGIN = 5
/** Undo/redo depth. */
const MAX_HISTORY = 100

/** sessionStorage key carrying the edited course between editor and Test Play. */
export const DRAFT_KEY = 'wembly.editor.draft'

export type EditorCameraMode = 'angled' | 'top' | 'player'

export type EditorState = {
  doc: WemblyCourse
  selectedId: string | null
  snap: boolean
  grid: number
  cameraMode: EditorCameraMode
  /** SHOW FIELD FORCES overlay (spec §5 noisy arrow field). */
  forcesVisible: boolean
  /** JUMP GUIDE overlay: clearance threshold for the selected fallen-tree-with-jump (B7). */
  jumpOverlay: boolean
  /** Test-mode debug: reveal true static slope vectors + seed (editor only). */
  testReveal: boolean
  undoStack: string[]
  redoStack: string[]
}

export function createEditor(doc: WemblyCourse, grid = DEFAULT_GRID): EditorState {
  return {
    doc,
    selectedId: null,
    snap: true,
    grid,
    cameraMode: 'angled',
    forcesVisible: true,
    jumpOverlay: true,
    testReveal: false,
    undoStack: [],
    redoStack: [],
  }
}

function pushUndo(state: EditorState): EditorState {
  const undoStack = [...state.undoStack, JSON.stringify(state.doc)]
  if (undoStack.length > MAX_HISTORY) undoStack.shift()
  return { ...state, undoStack, redoStack: [] }
}

/** Begin a multi-step edit (e.g. a pointer drag): snapshot history once up front;
 *  subsequent live updates pass `history = false` so one gesture = one undo step. */
export function beginEdit(state: EditorState): EditorState {
  return pushUndo(state)
}

function withDoc(state: EditorState, doc: WemblyCourse): EditorState {
  return { ...pushUndo(state), doc }
}

function clampNorm(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value))
}

/** Clamp a world coordinate to the playable area of the field. */
function clampWorld(value: number, extent: number): number {
  if (!Number.isFinite(value)) return 0
  const limit = extent / 2 - PLAYABLE_MARGIN
  return Math.max(-limit, Math.min(limit, value))
}

/** Snap a world coordinate to the grid (when enabled) and clamp it. */
export function snapWorld(value: number, grid: number, snap: boolean, extent: number): number {
  let v = clampWorld(value, extent)
  if (snap && grid > 0) v = Math.round(v / grid) * grid
  return clampWorld(v, extent)
}

export function select(state: EditorState, id: string | null): EditorState {
  return { ...state, selectedId: id }
}

export function setSnap(state: EditorState, snap: boolean): EditorState {
  return { ...state, snap }
}

export function setCameraMode(state: EditorState, mode: EditorCameraMode): EditorState {
  return { ...state, cameraMode: mode }
}

export function setTestReveal(state: EditorState, on: boolean): EditorState {
  return { ...state, testReveal: on }
}

export function setForcesVisible(state: EditorState, on: boolean): EditorState {
  return { ...state, forcesVisible: on }
}

export function setJumpOverlay(state: EditorState, on: boolean): EditorState {
  return { ...state, jumpOverlay: on }
}

function nextId(state: EditorState, type: CourseObjectType): string {
  const prefix = type
  let n = 1
  const ids = new Set(state.doc.objects.map(o => o.id))
  while (ids.has(`${prefix}-${n}`)) n += 1
  return `${prefix}-${n}`
}

function nextLabel(state: EditorState, type: CourseObjectType): string {
  const defaults = OBJECT_SPECS[type]
  let count = state.doc.objects.filter(o => o.type === type).length + 1
  let label = defaults.label(count)
  const labels = new Set(state.doc.objects.map(o => o.label))
  while (labels.has(label)) label = defaults.label(count++)
  return label
}

/** Place a new object from the palette at a world position (snapped + clamped). */
export function addObject(state: EditorState, type: CourseObjectType, worldX: number, worldZ: number): EditorState {
  const { doc } = state
  const id = nextId(state, type)
  const nx = snapWorld(worldX, state.grid, state.snap, doc.bounds.width)
  const nz = snapWorld(worldZ, state.grid, state.snap, doc.bounds.depth)
  const obj = {
    id,
    type,
    label: nextLabel(state, type),
    locked: false,
    transform: {
      x: clampNorm(toNormalizedX(nx, doc)),
      y: 0,
      z: clampNorm(toNormalizedZ(nz, doc)),
      rotationY: 0,
      scale: 1,
    },
    properties: { ...OBJECT_SPECS[type].defaults },
  }
  const next: WemblyCourse = { ...doc, objects: [...doc.objects, obj] }
  if (type === 'gate') next.orderedGates = [...doc.orderedGates, id]
  const after = withDoc(state, next)
  return { ...after, selectedId: id }
}

export type TransformPatch = { x?: number; z?: number; rotationY?: number; scale?: number }

/** Update a transform. Positions are world-space here (already drag- or nudge-derived). */
export function updateTransform(
  state: EditorState,
  id: string,
  patch: TransformPatch,
  history = true,
): EditorState {
  const { doc } = state
  const index = doc.objects.findIndex(o => o.id === id)
  if (index < 0) return state
  const target = doc.objects[index]
  if (target.locked) return state

  const current = target.transform
  let wx = current.x
  let wz = current.z
  if (patch.x !== undefined || patch.z !== undefined) {
    // Positions arrive in world space; normalize → snap → clamp → back to 0..1.
    const rawWorldX = patch.x !== undefined ? patch.x : toWorldX(current.x, doc)
    const rawWorldZ = patch.z !== undefined ? patch.z : toWorldZ(current.z, doc)
    const sx = snapWorld(rawWorldX, state.grid, state.snap, doc.bounds.width)
    const sz = snapWorld(rawWorldZ, state.grid, state.snap, doc.bounds.depth)
    wx = clampNorm(toNormalizedX(sx, doc))
    wz = clampNorm(toNormalizedZ(sz, doc))
  }

  const scale = patch.scale !== undefined ? Math.max(0.3, Math.min(3, patch.scale)) : current.scale
  const rotationY = patch.rotationY !== undefined ? patch.rotationY : current.rotationY

  const objects = [...doc.objects]
  objects[index] = {
    ...target,
    transform: { x: wx, z: wz, rotationY, scale, y: current.y },
  }
  const next: WemblyCourse = { ...doc, objects }
  return history ? withDoc(state, next) : { ...state, doc: next }
}

/** Nudge the selected object by grid steps (keyboard movement). */
export function nudge(state: EditorState, id: string, dxWorld: number, dzWorld: number): EditorState {
  const target = state.doc.objects.find(o => o.id === id)
  if (!target || target.locked) return state
  const wx = toWorldX(target.transform.x, state.doc) + dxWorld
  const wz = toWorldZ(target.transform.z, state.doc) + dzWorld
  return updateTransform(state, id, { x: wx, z: wz })
}

export function rotate(state: EditorState, id: string, deltaRadians: number): EditorState {
  const target = state.doc.objects.find(o => o.id === id)
  if (!target || target.locked) return state
  return updateTransform(state, id, { rotationY: target.transform.rotationY + deltaRadians })
}

export function scaleBy(state: EditorState, id: string, factor: number): EditorState {
  const target = state.doc.objects.find(o => o.id === id)
  if (!target || target.locked) return state
  return updateTransform(state, id, { scale: target.transform.scale * factor })
}

export function updateLabel(state: EditorState, id: string, label: string): EditorState {
  const { doc } = state
  const index = doc.objects.findIndex(o => o.id === id)
  if (index < 0) return state
  const objects = [...doc.objects]
  objects[index] = { ...objects[index], label }
  return withDoc(state, { ...doc, objects })
}

export function updateProperties(state: EditorState, id: string, patch: Record<string, unknown>): EditorState {
  const { doc } = state
  const index = doc.objects.findIndex(o => o.id === id)
  if (index < 0) return state
  const objects = [...doc.objects]
  objects[index] = { ...objects[index], properties: { ...objects[index].properties, ...patch } }
  return withDoc(state, { ...doc, objects })
}

export function setLocked(state: EditorState, id: string, locked: boolean): EditorState {
  const { doc } = state
  const index = doc.objects.findIndex(o => o.id === id)
  if (index < 0) return state
  const objects = [...doc.objects]
  objects[index] = { ...objects[index], locked }
  return withDoc(state, { ...doc, objects })
}

export function deleteObject(state: EditorState, id: string): EditorState {
  const { doc } = state
  const target = doc.objects.find(o => o.id === id)
  if (!target || target.locked) return state
  const objects = doc.objects.filter(o => o.id !== id)
  const orderedGates = doc.orderedGates.filter(g => g !== id)
  const after = withDoc(state, { ...doc, objects, orderedGates })
  return { ...after, selectedId: after.selectedId === id ? null : after.selectedId }
}

/** Move a gate one step up/down in the authored circuit order. */
export function reorderGate(state: EditorState, id: string, direction: -1 | 1): EditorState {
  const { doc } = state
  const gates = doc.objects.filter(o => o.type === 'gate').map(o => o.id)
  // Ensure the current gate is represented even if orderedGates was empty.
  const order = doc.orderedGates.filter(g => gates.includes(g))
  for (const g of gates) if (!order.includes(g)) order.push(g)
  const index = order.indexOf(id)
  if (index < 0) return state
  const swapWith = index + direction
  if (swapWith < 0 || swapWith >= order.length) return state
  ;[order[index], order[swapWith]] = [order[swapWith], order[index]]
  return withDoc(state, { ...doc, orderedGates: order })
}

export type CoursePatch = {
  name?: string
  seed?: number
  grassHeight?: number
  bounds?: { width: number; depth: number }
  valley?: { x: number; z: number; width: number; depth: number }
}

/** Course-level edits (inspector). The valley stays present and fixed. */
export function updateCourse(state: EditorState, patch: CoursePatch, history = true): EditorState {
  const { doc } = state
  const bounds = patch.bounds
    ? {
        width: Math.max(40, Math.min(400, Math.round(patch.bounds.width))),
        depth: Math.max(40, Math.min(400, Math.round(patch.bounds.depth))),
      }
    : doc.bounds
  const valley = patch.valley
    ? {
        x: clampNorm(patch.valley.x),
        z: clampNorm(patch.valley.z),
        width: Math.max(0.05, Math.min(2, patch.valley.width)),
        depth: Math.max(0.05, Math.min(2, patch.valley.depth)),
        fixed: true,
      }
    : { ...doc.valley, fixed: true }
  const next: WemblyCourse = {
    ...doc,
    name: patch.name ?? doc.name,
    seed: patch.seed !== undefined && Number.isFinite(patch.seed) ? Math.abs(Math.floor(patch.seed)) : doc.seed,
    grassHeight:
      patch.grassHeight !== undefined && Number.isFinite(patch.grassHeight)
        ? Math.max(0, Math.min(2, patch.grassHeight))
        : doc.grassHeight,
    bounds,
    valley,
  }
  return history ? withDoc(state, next) : { ...state, doc: next }
}

export function undo(state: EditorState): EditorState {
  if (state.undoStack.length === 0) return state
  const undoStack = [...state.undoStack]
  const snapshot = undoStack.pop()!
  const redoStack = [...state.redoStack, JSON.stringify(state.doc)]
  const doc = JSON.parse(snapshot) as WemblyCourse
  const selectedId = state.selectedId && doc.objects.some(o => o.id === state.selectedId) ? state.selectedId : null
  return { ...state, doc, undoStack, redoStack, selectedId }
}

export function redo(state: EditorState): EditorState {
  if (state.redoStack.length === 0) return state
  const redoStack = [...state.redoStack]
  const snapshot = redoStack.pop()!
  const undoStack = [...state.undoStack, JSON.stringify(state.doc)]
  const doc = JSON.parse(snapshot) as WemblyCourse
  const selectedId = state.selectedId && doc.objects.some(o => o.id === state.selectedId) ? state.selectedId : null
  return { ...state, doc, undoStack, redoStack, selectedId }
}

/** Serialize the course in the game's own format (round-trips through loadCourse). */
export function exportCourse(state: EditorState): string {
  return JSON.stringify(state.doc, null, 2)
}

/** Parse + normalize an imported course. Throws on malformed input (surfaced by caller). */
export function importCourse(state: EditorState, json: string): EditorState {
  const raw: unknown = JSON.parse(json)
  assertValidCourseFile(raw)
  const doc = loadCourse(raw)
  const after = withDoc(state, doc)
  return { ...after, selectedId: null }
}

/** Whether a mutation (add/delete/edit) would change the terrain: ground must rebuild. */
export function touchesTerrain(a: WemblyCourse, b: WemblyCourse): boolean {
  if (JSON.stringify(a.bounds) !== JSON.stringify(b.bounds)) return true
  if (JSON.stringify(a.valley) !== JSON.stringify(b.valley)) return true
  if (a.seed !== b.seed || a.grassHeight !== b.grassHeight) return true
  const zones = (doc: WemblyCourse): string =>
    JSON.stringify(doc.objects.filter(o => o.type === 'slope-zone').sort((x, y) => x.id.localeCompare(y.id)))
  return zones(a) !== zones(b)
}
