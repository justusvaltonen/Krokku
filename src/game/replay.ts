/**
 * Shot replay (F11): a pure record of one shot — the state before the strike,
 * the shot inputs and the exact launch velocity — plus small helpers to build
 * a record, judge when it can be played back, encode it as a shareable replay
 * code and keep a saved highlight library in guarded localStorage.
 *
 * The game replays a shot by restoring the pre-shot state and firing the same
 * launch velocity again. The game loop uses a fixed 1/60 s physics step, so
 * the ball run repeats.
 */
import { captureUndoState, undoAvailable } from './undo'
import type { UndoBallState, UndoFlags, UndoObstacleState, UndoState } from './undo'
import { safeGetItem, safeSetItem } from './tutorial'
import type { SimpleStorage } from './tutorial'

/** The inputs that made the shot. */
export type ReplayInputs = {
  /** Horizontal aim in radians. */
  angle: number
  /** Handle height in metres. */
  handleHeight: number
  /** Charge power 0..1. */
  power: number
  /** Hitting style id at launch. */
  styleId: string
}

export type ShotReplay = {
  /** State right before the shot was struck (same shape as the undo snapshot). */
  state: UndoState
  inputs: ReplayInputs
  /** Launch velocity applied at mallet contact, in m/s. */
  velocity: { x: number; y: number; z: number }
  /** Readout line the shot showed. */
  note: string
  /** Wobble right after launch, so the replay ends on the same HUD value. */
  wobble: number
  /** State recorded when the shot settled; null until the shot settles. */
  expected: UndoState | null
}

/** Build an independent replay record; later game changes do not edit it. */
export function makeReplay(
  state: UndoState,
  inputs: ReplayInputs,
  velocity: { x: number; y: number; z: number },
  note: string,
  wobble: number,
): ShotReplay {
  return {
    state: captureUndoState(state),
    inputs: { ...inputs },
    velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
    note,
    wobble,
    expected: null,
  }
}

/** Independent copy of a replay record; the settled-state check starts empty. */
export function cloneReplay(replay: ShotReplay): ShotReplay {
  return {
    state: captureUndoState(replay.state),
    inputs: { ...replay.inputs },
    velocity: { ...replay.velocity },
    note: replay.note,
    wobble: replay.wobble,
    expected: null,
  }
}

/** True when a replay exists and nothing blocks playing it back. */
export function replayAvailable(replay: ShotReplay | null, flags: UndoFlags): boolean {
  return undoAvailable(replay?.state ?? null, flags)
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6

/** True when two snapshots hold the same play state. Event text is display only and ignored. */
export function sameUndoState(a: UndoState, b: UndoState): boolean {
  if (a.activeIndex !== b.activeIndex || a.turns !== b.turns || a.won !== b.won || a.winnerId !== b.winnerId) return false
  if (a.round !== b.round || a.piuha !== b.piuha || !close(a.wobble, b.wobble) || !close(a.tamper, b.tamper)) return false
  if (a.balls.length !== b.balls.length || a.obstacles.length !== b.obstacles.length) return false
  for (const [i, ball] of a.balls.entries()) {
    const other = b.balls[i]
    if (ball.playerId !== other.playerId || ball.cleared !== other.cleared || ball.finished !== other.finished) return false
    if (ball.sitOut !== other.sitOut || ball.moving !== other.moving) return false
    if (!close(ball.x, other.x) || !close(ball.y, other.y) || !close(ball.z, other.z)) return false
    if (!close(ball.vx, other.vx) || !close(ball.vy, other.vy) || !close(ball.vz, other.vz)) return false
  }
  for (const [i, obstacle] of a.obstacles.entries()) {
    const other = b.obstacles[i]
    if (obstacle.id !== other.id || obstacle.moved !== other.moved) return false
    if (!close(obstacle.x, other.x) || !close(obstacle.y, other.y) || !close(obstacle.z, other.z)) return false
  }
  return true
}

/**
 * True when the live state is one the replay may restore from: the recorded
 * pre-shot state itself (for example after undo) or the state recorded when
 * the shot settled. Any other live state means the record is stale.
 */
export function replayMatchesLive(replay: ShotReplay, live: UndoState): boolean {
  if (sameUndoState(live, replay.state)) return true
  return replay.expected !== null && sameUndoState(live, replay.expected)
}

// --- validation (turns untrusted JSON into a clean replay record) -----------

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0

function sanitizeState(raw: unknown): UndoState | null {
  if (!isRecord(raw)) return null
  if (!Array.isArray(raw.balls) || raw.balls.length === 0 || raw.balls.length > 16) return null
  if (!Array.isArray(raw.obstacles) || raw.obstacles.length > 64) return null
  const balls: UndoBallState[] = []
  for (const item of raw.balls) {
    if (!isRecord(item)) return null
    if (typeof item.playerId !== 'string' || !item.playerId) return null
    if (!finite(item.x) || !finite(item.y) || !finite(item.z)) return null
    if (!finite(item.vx) || !finite(item.vy) || !finite(item.vz)) return null
    if (!whole(item.cleared) || !whole(item.sitOut)) return null
    if (typeof item.finished !== 'boolean' || typeof item.moving !== 'boolean') return null
    balls.push({
      playerId: item.playerId,
      x: item.x,
      y: item.y,
      z: item.z,
      vx: item.vx,
      vy: item.vy,
      vz: item.vz,
      cleared: item.cleared,
      finished: item.finished,
      sitOut: item.sitOut,
      moving: item.moving,
      ...(whole(item.hits) ? { hits: item.hits } : {}),
      ...(whole(item.size) && item.size >= 1 && item.size <= 7 ? { size: item.size } : {}),
      ...(whole(item.weight) && item.weight >= 1 && item.weight <= 7 ? { weight: item.weight } : {}),
    })
  }
  const obstacles: UndoObstacleState[] = []
  for (const item of raw.obstacles) {
    if (!isRecord(item)) return null
    if (typeof item.id !== 'string' || !item.id || typeof item.moved !== 'boolean') return null
    if (!finite(item.x) || !finite(item.y) || !finite(item.z)) return null
    obstacles.push({ id: item.id, x: item.x, y: item.y, z: item.z, moved: item.moved })
  }
  if (!whole(raw.activeIndex) || !whole(raw.turns) || !whole(raw.round)) return null
  if (typeof raw.won !== 'boolean') return null
  if (raw.winnerId !== null && typeof raw.winnerId !== 'string') return null
  if (!finite(raw.wobble) || !finite(raw.tamper) || !finite(raw.piuha)) return null
  if (typeof raw.event !== 'string') return null
  return {
    balls,
    activeIndex: raw.activeIndex,
    turns: raw.turns,
    won: raw.won,
    winnerId: raw.winnerId,
    wobble: raw.wobble,
    tamper: raw.tamper,
    round: raw.round,
    piuha: raw.piuha,
    obstacles,
    event: raw.event,
  }
}

/** Validate a stored or shared replay value; anything malformed gives null. */
export function sanitizeReplay(raw: unknown): ShotReplay | null {
  if (!isRecord(raw)) return null
  const state = sanitizeState(raw.state)
  if (!state) return null
  const inputs = raw.inputs
  if (!isRecord(inputs) || typeof inputs.styleId !== 'string') return null
  if (!finite(inputs.angle) || !finite(inputs.handleHeight) || !finite(inputs.power)) return null
  const velocity = raw.velocity
  if (!isRecord(velocity) || !finite(velocity.x) || !finite(velocity.y) || !finite(velocity.z)) return null
  if (typeof raw.note !== 'string' || !finite(raw.wobble)) return null
  return {
    state,
    inputs: {
      angle: inputs.angle,
      handleHeight: inputs.handleHeight,
      power: inputs.power,
      styleId: inputs.styleId,
    },
    velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
    note: raw.note,
    wobble: raw.wobble,
    expected: null,
  }
}

// --- shareable replay code --------------------------------------------------

export const REPLAY_CODE_PREFIX = 'WEMBLY-REPLAY-1.'

/** Encode a replay as a text code that can be copied and shared. */
export function encodeReplayCode(replay: ShotReplay): string {
  const payload = JSON.stringify({
    v: 1,
    state: replay.state,
    inputs: replay.inputs,
    velocity: replay.velocity,
    note: replay.note,
    wobble: replay.wobble,
  })
  let binary = ''
  for (const byte of new TextEncoder().encode(payload)) binary += String.fromCharCode(byte)
  const body = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return REPLAY_CODE_PREFIX + body
}

/** Decode a shared replay code; a broken or foreign code gives null. */
export function decodeReplayCode(code: string): ShotReplay | null {
  const text = code.trim()
  if (!text.startsWith(REPLAY_CODE_PREFIX)) return null
  const body = text.slice(REPLAY_CODE_PREFIX.length)
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null
  try {
    const padded = body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (body.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
    const raw: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!isRecord(raw) || raw.v !== 1) return null
    return sanitizeReplay(raw)
  } catch {
    return null
  }
}

// --- saved highlight library ------------------------------------------------

export type Highlight = {
  id: string
  /** Time the highlight was saved, ms since the epoch. */
  savedAt: number
  replay: ShotReplay
}

export const HIGHLIGHTS_KEY = 'wembly.highlights'
export const MAX_HIGHLIGHTS = 10

/** Add a saved shot to the front of the list and keep only the newest entries. */
export function addHighlight(list: readonly Highlight[], replay: ShotReplay, now: number): Highlight[] {
  const id = `h${now.toString(36)}-${(list.length + 1).toString(36)}`
  return [{ id, savedAt: now, replay: cloneReplay(replay) }, ...list].slice(0, MAX_HIGHLIGHTS)
}

/** Remove one saved shot by id. */
export function removeHighlight(list: readonly Highlight[], id: string): Highlight[] {
  return list.filter(entry => entry.id !== id)
}

/** Read the saved highlights; missing, broken or invalid entries are skipped. */
export function readHighlights(storage?: SimpleStorage | null): Highlight[] {
  const text = safeGetItem(HIGHLIGHTS_KEY, storage)
  if (!text) return []
  try {
    const raw: unknown = JSON.parse(text)
    if (!Array.isArray(raw)) return []
    const list: Highlight[] = []
    for (const item of raw) {
      if (!isRecord(item) || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(item.id)) continue
      if (!finite(item.savedAt)) continue
      const replay = sanitizeReplay(item.replay)
      if (replay) list.push({ id: item.id, savedAt: item.savedAt, replay })
    }
    return list.slice(0, MAX_HIGHLIGHTS)
  } catch {
    return []
  }
}

/** Persist the saved highlights (capped at the newest MAX_HIGHLIGHTS). */
export function writeHighlights(list: readonly Highlight[], storage?: SimpleStorage | null): void {
  safeSetItem(HIGHLIGHTS_KEY, JSON.stringify(list.slice(0, MAX_HIGHLIGHTS)), storage)
}
