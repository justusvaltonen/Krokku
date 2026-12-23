import { describe, expect, it } from 'vitest'
import { captureUndoState, restoreUndoState, takeUndo, undoAvailable } from '../src/game/game'
import type { UndoFlags, UndoState } from '../src/game/game'

const idle: UndoFlags = {
  shotInMotion: false,
  striking: false,
  charging: false,
  won: false,
  handoffOpen: false,
  touchingAwaiting: false,
  wrestlingActive: false,
  playBlocked: false,
}

const makeState = (): UndoState => ({
  balls: [
    {
      playerId: 'generic',
      x: 1,
      y: 0.22,
      z: 2,
      vx: 0,
      vy: 0,
      vz: 0,
      cleared: 1,
      finished: false,
      sitOut: 0,
      moving: false,
    },
    {
      playerId: 'rest-api',
      x: -2,
      y: 0.22,
      z: 3,
      vx: 0,
      vy: 0,
      vz: 0,
      cleared: 0,
      finished: false,
      sitOut: 0,
      moving: false,
    },
  ],
  activeIndex: 1,
  turns: 4,
  won: false,
  winnerId: null,
  wobble: 0.3,
  tamper: 2,
  round: 3,
  piuha: 4,
  obstacles: [{ id: 'chair-1', x: 4, y: 0, z: -1, moved: false }],
  event: "REST-API's turn.",
})

describe('undo shot snapshot (F2)', () => {
  it('captures the state before the strike and does not follow later changes', () => {
    const live = makeState()
    const snapshot = captureUndoState(live)
    // A shot runs: ball moves, gates pass, turn advances, chair shifts, turns tick.
    live.balls[0].x = 9
    live.balls[0].cleared = 2
    live.activeIndex = 0
    live.turns += 1
    live.wobble = 0.7
    live.tamper = 0
    live.round += 1
    live.piuha = 12
    live.obstacles[0].x = 5.5
    live.obstacles[0].moved = true
    live.event = 'Ball settled.'
    expect(snapshot.balls[0].x).toBe(1)
    expect(snapshot.balls[0].cleared).toBe(1)
    expect(snapshot.activeIndex).toBe(1)
    expect(snapshot.turns).toBe(4)
    expect(snapshot.wobble).toBe(0.3)
    expect(snapshot.tamper).toBe(2)
    expect(snapshot.round).toBe(3)
    expect(snapshot.piuha).toBe(4)
    expect(snapshot.obstacles[0]).toEqual({ id: 'chair-1', x: 4, y: 0, z: -1, moved: false })
    expect(snapshot.event).toBe("REST-API's turn.")
  })

  it('restores ball, turn, gates, chairs and stats, and returns an independent copy', () => {
    const live = makeState()
    const snapshot = captureUndoState(live)
    live.balls[0].x = 9
    live.balls[0].z = 8
    live.balls[0].vx = 1.5
    live.balls[0].cleared = 2
    live.balls[0].moving = true
    live.activeIndex = 0
    live.turns = 5
    live.wobble = 0.9
    live.piuha = 12
    live.obstacles[0].x = 5.5
    live.obstacles[0].moved = true

    const restored = restoreUndoState(snapshot)
    expect(restored.balls[0]).toMatchObject({ x: 1, z: 2, vx: 0, cleared: 1, moving: false })
    expect(restored.balls[1]).toMatchObject({ x: -2, z: 3, cleared: 0 })
    expect(restored.activeIndex).toBe(1)
    expect(restored.turns).toBe(4)
    expect(restored.wobble).toBe(0.3)
    expect(restored.tamper).toBe(2)
    expect(restored.round).toBe(3)
    expect(restored.piuha).toBe(4)
    expect(restored.obstacles[0]).toMatchObject({ x: 4, moved: false })

    // Mutating the restored copy does not edit the stored snapshot.
    restored.balls[0].x = 999
    restored.obstacles[0].x = 999
    expect(snapshot.balls[0].x).toBe(1)
    expect(snapshot.obstacles[0].x).toBe(4)
  })

  it('is unavailable without a snapshot', () => {
    expect(undoAvailable(null, idle)).toBe(false)
  })

  it('is unavailable while the ball moves, the mallet swings or a modal is open', () => {
    const snapshot = makeState()
    expect(undoAvailable(snapshot, idle)).toBe(true)
    expect(undoAvailable(snapshot, { ...idle, shotInMotion: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, striking: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, charging: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, won: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, handoffOpen: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, touchingAwaiting: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, wrestlingActive: true })).toBe(false)
    expect(undoAvailable(snapshot, { ...idle, playBlocked: true })).toBe(false)
  })

  it('is one level only: undo clears the snapshot and a second undo is rejected', () => {
    const snapshot = makeState()
    const first = takeUndo(snapshot, idle)
    expect(first.restored).not.toBeNull()
    expect(first.restored?.balls[0].x).toBe(1)
    expect(first.snapshot).toBeNull()

    const second = takeUndo(first.snapshot, idle)
    expect(second.restored).toBeNull()
    expect(second.snapshot).toBeNull()
  })

  it('keeps the snapshot when the take-back is blocked, so it works once play rests', () => {
    const snapshot = makeState()
    const blocked = takeUndo(snapshot, { ...idle, shotInMotion: true })
    expect(blocked.restored).toBeNull()
    expect(blocked.snapshot).toEqual(snapshot)

    const later = takeUndo(blocked.snapshot, idle)
    expect(later.restored?.activeIndex).toBe(1)
    expect(later.snapshot).toBeNull()
  })
})
