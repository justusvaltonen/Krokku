import { describe, expect, it } from 'vitest'
import {
  HIGHLIGHTS_KEY,
  MAX_HIGHLIGHTS,
  REPLAY_CODE_PREFIX,
  addHighlight,
  cloneReplay,
  decodeReplayCode,
  encodeReplayCode,
  makeReplay,
  readHighlights,
  removeHighlight,
  replayAvailable,
  replayMatchesLive,
  sameUndoState,
  sanitizeReplay,
  writeHighlights,
} from '../src/game/replay'
import type { Highlight, ShotReplay } from '../src/game/replay'
import type { UndoFlags, UndoState } from '../src/game/undo'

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
  ],
  activeIndex: 0,
  turns: 3,
  won: false,
  winnerId: null,
  wobble: 0.3,
  tamper: 2,
  round: 3,
  piuha: 4,
  obstacles: [{ id: 'chair-1', x: 4, y: 0, z: -1, moved: false }],
  event: 'Ready to aim.',
})

const inputs = { angle: 0.35, handleHeight: 0.2, power: 0.6, styleId: 'one-hand' }
const velocity = { x: 1, y: 0.4, z: 2 }

describe('shot replay (F11)', () => {
  it('records the state, inputs, launch velocity, note and wobble', () => {
    const replay = makeReplay(makeState(), inputs, velocity, '60% power / One-Hand', 0.36)
    expect(replay.state).toEqual(makeState())
    expect(replay.inputs).toEqual(inputs)
    expect(replay.velocity).toEqual(velocity)
    expect(replay.note).toBe('60% power / One-Hand')
    expect(replay.wobble).toBe(0.36)
    expect(replay.expected).toBeNull()
  })

  it('keeps an independent copy of the state, inputs and velocity', () => {
    const live = makeState()
    const launch = { ...velocity }
    const source = { ...inputs }
    const replay = makeReplay(live, source, launch, 'note', 0.3)
    live.balls[0].x = 9
    live.obstacles[0].x = 7
    launch.x = 99
    source.power = 0.1
    expect(replay.state.balls[0].x).toBe(1)
    expect(replay.state.obstacles[0].x).toBe(4)
    expect(replay.velocity.x).toBe(1)
    expect(replay.inputs.power).toBe(0.6)
  })

  it('is unavailable without a replay', () => {
    expect(replayAvailable(null, idle)).toBe(false)
  })

  it('is available at rest and blocked while the game is busy', () => {
    const replay = makeReplay(makeState(), inputs, velocity, 'note', 0.3)
    expect(replayAvailable(replay, idle)).toBe(true)
    expect(replayAvailable(replay, { ...idle, shotInMotion: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, striking: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, charging: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, won: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, handoffOpen: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, touchingAwaiting: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, wrestlingActive: true })).toBe(false)
    expect(replayAvailable(replay, { ...idle, playBlocked: true })).toBe(false)
  })

  it('compares snapshots by play state and ignores the event text', () => {
    const a = makeState()
    expect(sameUndoState(a, makeState())).toBe(true)
    expect(sameUndoState(a, { ...makeState(), event: 'Another line.' })).toBe(true)
    expect(sameUndoState(a, { ...makeState(), turns: 4 })).toBe(false)
    expect(sameUndoState(a, { ...makeState(), wobble: 0.31 })).toBe(false)
    const moved = makeState()
    moved.balls[0].x = 1.5
    expect(sameUndoState(a, moved)).toBe(false)
    const chair = makeState()
    chair.obstacles[0].x = 4.2
    expect(sameUndoState(a, chair)).toBe(false)
    expect(sameUndoState(a, { ...makeState(), obstacles: [] })).toBe(false)
  })

  it('matches live play only against the pre-shot state or the settled state', () => {
    const replay = makeReplay(makeState(), inputs, velocity, 'note', 0.3)
    const live = makeState()
    // Before the shot has settled there is no settled state to compare with.
    expect(replayMatchesLive(replay, live)).toBe(true)
    expect(replayMatchesLive(replay, { ...makeState(), turns: 9 })).toBe(false)
    // After settle, the live game is expected to be the settled state.
    replay.expected = { ...makeState(), turns: 4, wobble: 0.2 }
    replay.expected.balls[0].x = 3
    expect(replayMatchesLive(replay, replay.expected)).toBe(true)
    expect(replayMatchesLive(replay, live)).toBe(true)
    expect(replayMatchesLive(replay, { ...replay.expected, balls: [{ ...replay.expected.balls[0], x: 3.4 }] })).toBe(false)
    expect(replayMatchesLive(replay, { ...replay.expected, round: 7 })).toBe(false)
  })
})

/** Tiny in-memory localStorage stand-in. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

const sample = (): ShotReplay => makeReplay(makeState(), inputs, velocity, '60% power / One-Hand — ° ×', 0.36)

describe('replay code and highlight library (F11)', () => {
  it('round-trips a replay through its share code', () => {
    const replay = sample()
    replay.expected = { ...makeState(), turns: 4 }
    const code = encodeReplayCode(replay)
    expect(code.startsWith(REPLAY_CODE_PREFIX)).toBe(true)
    expect(code).toMatch(/^[A-Za-z0-9._-]+$/)
    const decoded = decodeReplayCode(`  ${code}\n`)
    expect(decoded).not.toBeNull()
    expect(decoded?.state).toEqual(makeState())
    expect(decoded?.inputs).toEqual(inputs)
    expect(decoded?.velocity).toEqual(velocity)
    expect(decoded?.note).toBe(replay.note)
    expect(decoded?.wobble).toBe(0.36)
    expect(decoded?.expected).toBeNull()
  })

  it('rejects broken or foreign replay codes', () => {
    expect(decodeReplayCode('')).toBeNull()
    expect(decodeReplayCode('hello')).toBeNull()
    expect(decodeReplayCode(`${REPLAY_CODE_PREFIX}not!base64`)).toBeNull()
    expect(decodeReplayCode(`${REPLAY_CODE_PREFIX}AAAA`)).toBeNull()
    const wrongVersion = encodeReplayCode(sample()).replace(REPLAY_CODE_PREFIX, 'WEMBLY-REPLAY-2.')
    expect(decodeReplayCode(wrongVersion)).toBeNull()
  })

  it('sanitizes replays and rejects invalid states', () => {
    const good = sanitizeReplay(sample())
    expect(good?.state).toEqual(makeState())
    expect(sanitizeReplay(null)).toBeNull()
    expect(sanitizeReplay({ ...sample(), state: { ...makeState(), balls: [] } })).toBeNull()
    expect(sanitizeReplay({ ...sample(), state: { ...makeState(), turns: -1 } })).toBeNull()
    expect(sanitizeReplay({ ...sample(), velocity: { x: 1, y: Number.NaN, z: 2 } })).toBeNull()
    expect(sanitizeReplay({ ...sample(), inputs: { ...inputs, styleId: 7 } })).toBeNull()
    const dirty = sample()
    dirty.state.balls[0].x = Number.POSITIVE_INFINITY
    expect(sanitizeReplay(dirty)).toBeNull()
  })

  it('adds highlights newest first and keeps only the newest ten', () => {
    let list: Highlight[] = []
    for (let i = 1; i <= MAX_HIGHLIGHTS + 2; i += 1) list = addHighlight(list, sample(), 1000 + i)
    expect(list).toHaveLength(MAX_HIGHLIGHTS)
    expect(list[0].savedAt).toBe(1000 + MAX_HIGHLIGHTS + 2)
    expect(list[list.length - 1].savedAt).toBe(1003)
    expect(new Set(list.map(h => h.id)).size).toBe(MAX_HIGHLIGHTS)
  })

  it('keeps a highlight record independent of the live replay', () => {
    const replay = sample()
    const list = addHighlight([], replay, 5000)
    replay.state.balls[0].x = 99
    replay.velocity.x = 99
    replay.inputs.power = 0.1
    expect(list[0].replay.state.balls[0].x).toBe(1)
    expect(list[0].replay.velocity.x).toBe(1)
    expect(list[0].replay.inputs.power).toBe(0.6)
    expect(cloneReplay(replay).expected).toBeNull()
  })

  it('removes one highlight by id and leaves the others', () => {
    let list = addHighlight([], sample(), 1000)
    list = addHighlight(list, sample(), 2000)
    const removed = removeHighlight(list, list[0].id)
    expect(removed).toHaveLength(1)
    expect(removed[0].savedAt).toBe(1000)
    expect(removeHighlight(list, 'missing')).toHaveLength(2)
  })

  it('stores and reads the highlight library, skipping broken entries', () => {
    const storage = memoryStorage()
    const list = addHighlight([], sample(), 1000)
    writeHighlights(list, storage)
    expect(readHighlights(storage)).toEqual(list)
    expect(readHighlights(memoryStorage({ [HIGHLIGHTS_KEY]: '{broken' }))).toEqual([])
    expect(readHighlights(memoryStorage({ [HIGHLIGHTS_KEY]: '{"a":1}' }))).toEqual([])
    const mixed = JSON.stringify([
      { id: 'bad id!', savedAt: 1, replay: sample() },
      { id: 'ok-1', savedAt: 2, replay: sample() },
      { id: 'ok-2', savedAt: 3, replay: { nope: true } },
      { id: 'ok-3', savedAt: 'soon', replay: sample() },
    ])
    const read = readHighlights(memoryStorage({ [HIGHLIGHTS_KEY]: mixed }))
    expect(read.map(h => h.id)).toEqual(['ok-1'])
    expect(() => writeHighlights(list, null)).not.toThrow()
    expect(readHighlights(null)).toEqual([])
  })
})
