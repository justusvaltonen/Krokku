/**
 * Field-force module (spec §5 / §7) — pure math, no Three.js, no DOM.
 *
 * Two strictly separated layers:
 *
 * 1. VISIBLE layer — the animated arrow overlay ("SHOW FIELD FORCES"). It is an
 *    intentionally noisy visualization: length, opacity, and direction all come
 *    from several incommensurate oscillators plus a decoy direction, and the
 *    functions take no terrain input at all, so the displayed arrows can never
 *    be used to reconstruct the real force field.
 *
 * 2. TRUE layer — the hidden static force actually used by physics, derived from
 *    the gradient of `groundY` (the seeded elevation field + valley + slope
 *    zones). Exposed only for editor Test mode reveal, never in player mode.
 */

import { groundY } from '../game/world'
import type { WemblyCourse } from '../game/world'

/** One arrow cell of the visible overlay grid. */
export type FieldCell = {
  i: number
  j: number
  /** Normalized centre of the cell (0..1 across the field). */
  u: number
  v: number
  /** World-space centre of the cell. */
  wx: number
  wz: number
  /** Per-cell animation phase (radians). */
  phase: number
  /** Per-cell random seed for the decoy/oscillator mix. */
  cellSeed: number
}

export type TrueForce = { dx: number; dz: number; slope: number }

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/**
 * Spec §5 visible arrow length: several incommensurate oscillators so the
 * pattern is hard to reverse-engineer. No terrain/physics input by design.
 */
export function visibleArrowLength(baseLength: number, time: number, phase: number, cellSeed: number): number {
  const a = Math.sin(time * 1.07 + phase)
  const b = Math.sin(time * 1.73 + cellSeed * 2.31)
  const c = Math.sin(time * 0.61 + phase * 1.91)
  const mixed = 0.52 + 0.22 * a + 0.16 * b + 0.1 * c
  return clamp(baseLength * mixed, baseLength * 0.22, baseLength * 1.18)
}

/** Spec §5 visible opacity — its own oscillator, independent of length. */
export function visibleOpacity(time: number, phase: number): number {
  const mix = 0.55 + 0.24 * Math.sin(time * 0.83 + phase * 1.31) + 0.11 * Math.sin(time * 0.41 + phase * 0.7)
  return clamp(mix, 0.18, 0.92)
}

/** Decorative direction for the decoy component: a slowly precessing unit vector. */
function decoyDirection(cellSeed: number, time: number): { x: number; z: number } {
  const theta = time * 0.7 + cellSeed * 3.7
  return { x: Math.sin(theta), z: Math.cos(theta) }
}

/**
 * Spec §5 visible direction: normalize(trueDirection * 0.55 + decoy * 0.45).
 * The displayed arrow direction is therefore never the true force direction.
 */
export function visibleDirection(
  trueDirection: { x: number; z: number },
  cellSeed: number,
  time: number,
): { x: number; z: number } {
  const decoy = decoyDirection(cellSeed, time)
  const mixX = trueDirection.x * 0.55 + decoy.x * 0.45
  const mixZ = trueDirection.z * 0.55 + decoy.z * 0.45
  const length = Math.hypot(mixX, mixZ)
  if (!(length > 1e-6)) return { x: decoy.x, z: decoy.z }
  return { x: mixX / length, z: mixZ / length }
}

/**
 * Build the visible overlay cell grid. Cell centres spread evenly across the
 * field in normalized space (so resizing the field keeps the layout).
 */
export function buildFieldCells(course: WemblyCourse, cellSize = 10): FieldCell[] {
  const cols = Math.max(2, Math.round(course.bounds.width / cellSize))
  const rows = Math.max(2, Math.round(course.bounds.depth / cellSize))
  const cells: FieldCell[] = []
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const u = (i + 0.5) / cols
      const v = (j + 0.5) / rows
      // Deterministic per-cell phase/seed from the indices (grid-identical for a
      // given course shape; independent of terrain values — no leakage).
      const golden = i * 2.399963 + j * 1.618034
      cells.push({
        i,
        j,
        u,
        v,
        wx: (u - 0.5) * course.bounds.width,
        wz: (v - 0.5) * course.bounds.depth,
        phase: golden % (Math.PI * 2),
        cellSeed: ((i * 73856093) ^ (j * 19349663)) >>> 0,
      })
    }
  }
  return cells
}

/**
 * TRUE hidden force at a world position — the downhill direction of the actual
 * terrain (the same gradient the ball physics uses), magnitude = local slope.
 * Editor Test mode only.
 */
export function trueForceAt(course: WemblyCourse, wx: number, wz: number, eps = 0.08): TrueForce {
  const dhdx = (groundY(wx + eps, wz, course) - groundY(wx - eps, wz, course)) / (2 * eps)
  const dhdz = (groundY(wx, wz + eps, course) - groundY(wx, wz - eps, course)) / (2 * eps)
  // Ball accelerates opposite the height gradient (downhill), like updatePhysics.
  const fx = -dhdx
  const fz = -dhdz
  const slope = Math.hypot(fx, fz)
  if (!(slope > 1e-9)) return { dx: 0, dz: 0, slope: 0 }
  return { dx: fx / slope, dz: fz / slope, slope }
}

/** World length of the true-force arrow for a local slope (bounded, readable). */
export function forceArrowLength(slope: number): number {
  const safe = Number.isFinite(slope) ? slope : 0
  return clamp(0.5 + safe * 7, 0.5, 3.4)
}
