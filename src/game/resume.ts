/**
 * Resume a solo game after a reload (F7). Pure data and safe storage helpers:
 * no Three.js, no DOM access beyond a guarded localStorage lookup. A saved run
 * lives in localStorage `wembly.run.solo` so it works signed out and offline.
 */
import { safeGetItem, safeSetItem } from './tutorial'
import type { SimpleStorage } from './tutorial'

export const SOLO_RUN_KEY = 'wembly.run.solo'
export const SOLO_RUN_VERSION = 2

export type SoloRunBall = {
  playerId: string
  x: number
  y: number
  z: number
  cleared: number
  finished: boolean
  sitOut: number
  size?: number
  weight?: number
}

export type SoloRunObstacle = {
  id: string
  x: number
  y: number
  z: number
  moved: boolean
}

export type SoloRun = {
  version: number
  savedAt: number
  turns: number
  round: number
  /** Piuha earned in this run so far. */
  piuha: number
  wobble: number
  tamper: number
  grass: string
  wobbleMode: string
  angle: number
  handleHeight: number
  styleId: string
  ball: SoloRunBall
  obstacles: SoloRunObstacle[]
}

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** True when a value is a complete, non-finished solo run that can be resumed. */
export function isResumable(run: unknown): run is SoloRun {
  if (!run || typeof run !== 'object') return false
  const r = run as Partial<SoloRun>
  if (r.version !== SOLO_RUN_VERSION) return false
  if (!isNum(r.savedAt)) return false
  if (!isNum(r.turns) || !Number.isInteger(r.turns) || r.turns < 1) return false
  if (!isNum(r.round) || !Number.isInteger(r.round) || r.round < 1) return false
  if (!isNum(r.piuha) || !Number.isInteger(r.piuha) || r.piuha < 0) return false
  if (!isNum(r.wobble) || r.wobble < 0 || r.wobble > 1) return false
  if (!isNum(r.tamper) || r.tamper < 0) return false
  if (typeof r.grass !== 'string' || !r.grass) return false
  if (typeof r.wobbleMode !== 'string' || !r.wobbleMode) return false
  if (!isNum(r.angle) || !isNum(r.handleHeight)) return false
  if (typeof r.styleId !== 'string' || !r.styleId) return false
  if (!r.ball || typeof r.ball !== 'object') return false
  const b = r.ball
  if (typeof b.playerId !== 'string' || !b.playerId) return false
  if (!isNum(b.x) || !isNum(b.y) || !isNum(b.z)) return false
  if (!isNum(b.cleared) || !Number.isInteger(b.cleared) || b.cleared < 0) return false
  if (typeof b.finished !== 'boolean' || b.finished) return false
  if (!isNum(b.sitOut) || b.sitOut < 0) return false
  for (const stat of [b.size, b.weight]) if (stat !== undefined && (!isNum(stat) || !Number.isInteger(stat) || stat < 1 || stat > 7)) return false
  if (!Array.isArray(r.obstacles)) return false
  for (const o of r.obstacles) {
    if (!o || typeof o !== 'object') return false
    if (typeof o.id !== 'string' || !o.id) return false
    if (!isNum(o.x) || !isNum(o.y) || !isNum(o.z)) return false
    if (typeof o.moved !== 'boolean') return false
  }
  return true
}

/** Parse and validate a stored run. Bad or old JSON returns null. */
export function parseSoloRun(raw: string | null | undefined): SoloRun | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isResumable(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** Read the saved solo run from storage (undefined = browser localStorage). */
export function readSoloRun(storage: SimpleStorage | null | undefined = undefined): SoloRun | null {
  return parseSoloRun(safeGetItem(SOLO_RUN_KEY, storage))
}

/** Save a valid solo run; rejects anything that could not be resumed. */
export function writeSoloRun(run: SoloRun, storage: SimpleStorage | null | undefined = undefined): boolean {
  if (!isResumable(run)) return false
  safeSetItem(SOLO_RUN_KEY, JSON.stringify(run), storage)
  return true
}

/** Forget the saved run (empty value reads back as null). */
export function clearSoloRun(storage: SimpleStorage | null | undefined = undefined): void {
  safeSetItem(SOLO_RUN_KEY, '', storage)
}
