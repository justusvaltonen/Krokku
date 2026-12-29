/**
 * Undo shot (F2) and replay (F11) share one snapshot shape: the pure data a
 * shot can change. No Three.js, no DOM.
 */

/** Deep-copied state a shot can change (F2 undo shot). Pure data: no Three/DOM. */
export type UndoBallState = {
  playerId: string
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  cleared: number
  finished: boolean
  sitOut: number
  moving: boolean
  hits?: number
  size?: number
  weight?: number
}

export type UndoObstacleState = {
  id: string
  x: number
  y: number
  z: number
  moved: boolean
}

export type UndoState = {
  balls: UndoBallState[]
  activeIndex: number
  turns: number
  won: boolean
  winnerId: string | null
  wobble: number
  tamper: number
  round: number
  piuha: number
  obstacles: UndoObstacleState[]
  event: string
  bonusStrikes?: number
}

/** Conditions that block a take-back (shot moving, modal open, won, blocked). */
export type UndoFlags = {
  shotInMotion: boolean
  striking: boolean
  charging: boolean
  won: boolean
  handoffOpen: boolean
  touchingAwaiting: boolean
  wrestlingActive: boolean
  playBlocked: boolean
}

/** Copy the live state so later changes to it cannot edit the snapshot. */
export function captureUndoState(state: UndoState): UndoState {
  return {
    balls: state.balls.map(ball => ({ ...ball })),
    activeIndex: state.activeIndex,
    turns: state.turns,
    won: state.won,
    winnerId: state.winnerId,
    wobble: state.wobble,
    tamper: state.tamper,
    round: state.round,
    piuha: state.piuha,
    obstacles: state.obstacles.map(obstacle => ({ ...obstacle })),
    event: state.event,
    ...(state.bonusStrikes ? { bonusStrikes: state.bonusStrikes } : {}),
  }
}

/** Independent copy of a snapshot, ready to apply back to the game. */
export function restoreUndoState(snapshot: UndoState): UndoState {
  return captureUndoState(snapshot)
}

/** True when a snapshot exists and nothing blocks a take-back. */
export function undoAvailable(snapshot: UndoState | null, flags: UndoFlags): boolean {
  if (!snapshot) return false
  return !(
    flags.shotInMotion ||
    flags.striking ||
    flags.charging ||
    flags.won ||
    flags.handoffOpen ||
    flags.touchingAwaiting ||
    flags.wrestlingActive ||
    flags.playBlocked
  )
}

/**
 * One-level take-back: returns the snapshot to restore and clears it (one use
 * only). A second call, or any blocked call, restores nothing.
 */
export function takeUndo(
  snapshot: UndoState | null,
  flags: UndoFlags,
): { snapshot: UndoState | null; restored: UndoState | null } {
  if (!undoAvailable(snapshot, flags) || !snapshot) return { snapshot, restored: null }
  return { snapshot: null, restored: restoreUndoState(snapshot) }
}
