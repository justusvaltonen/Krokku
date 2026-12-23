import { describe, expect, it } from 'vitest'
import {
  SOLO_RUN_KEY,
  SOLO_RUN_VERSION,
  clearSoloRun,
  isResumable,
  parseSoloRun,
  readSoloRun,
  writeSoloRun,
} from '../src/game/resume'
import type { SoloRun } from '../src/game/resume'
import type { SimpleStorage } from '../src/game/tutorial'

function memoryStorage(): SimpleStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

const brokenStorage: SimpleStorage = {
  getItem: () => {
    throw new Error('storage blocked')
  },
  setItem: () => {
    throw new Error('storage blocked')
  },
}

const makeRun = (overrides: Partial<SoloRun> = {}): SoloRun => ({
  version: SOLO_RUN_VERSION,
  savedAt: 1700000000000,
  turns: 3,
  round: 3,
  piuha: 8,
  wobble: 0.28,
  tamper: 1,
  grass: 'High',
  wobbleMode: 'Tipsy',
  angle: 0.35,
  handleHeight: 0.2,
  styleId: 'one-hand',
  ball: {
    playerId: 'generic',
    x: -44.2,
    y: 0.22,
    z: 26.1,
    cleared: 1,
    finished: false,
    sitOut: 0,
  },
  obstacles: [{ id: 'chair-1', x: 4, y: 0, z: -1, moved: true }],
  ...overrides,
})

describe('resume solo run (F7)', () => {
  it('accepts a complete solo run and round-trips it through storage', () => {
    const store = memoryStorage()
    const run = makeRun()
    expect(isResumable(run)).toBe(true)
    expect(writeSoloRun(run, store)).toBe(true)
    expect(store.data.has(SOLO_RUN_KEY)).toBe(true)
    expect(readSoloRun(store)).toEqual(run)
  })

  it('rejects runs that cannot be resumed', () => {
    expect(isResumable(null)).toBe(false)
    expect(isResumable(makeRun({ version: 99 }))).toBe(false)
    expect(isResumable(makeRun({ turns: 0 }))).toBe(false)
    expect(isResumable(makeRun({ turns: 1.5 }))).toBe(false)
    expect(isResumable(makeRun({ wobble: 1.4 }))).toBe(false)
    expect(isResumable(makeRun({ round: 0 }))).toBe(false)
    expect(isResumable(makeRun({ piuha: -1 }))).toBe(false)
    expect(isResumable(makeRun({ piuha: 1.5 }))).toBe(false)
    expect(isResumable(makeRun({ piuha: Number.NaN }))).toBe(false)
    expect(isResumable(makeRun({ ball: { ...makeRun().ball, finished: true } }))).toBe(false)
    expect(isResumable(makeRun({ ball: { ...makeRun().ball, cleared: -1 } }))).toBe(false)
    expect(isResumable(makeRun({ ball: { ...makeRun().ball, x: Number.NaN } }))).toBe(false)
    expect(isResumable(makeRun({ obstacles: [{ id: 'chair-1', x: 1, y: 0, z: 2 } as never] }))).toBe(false)
    expect(isResumable(makeRun({ obstacles: 'nope' as never }))).toBe(false)
  })

  it('returns null for missing, malformed or old storage data', () => {
    expect(parseSoloRun(null)).toBeNull()
    expect(parseSoloRun('')).toBeNull()
    expect(parseSoloRun('{not json')).toBeNull()
    expect(parseSoloRun('{"version":1}')).toBeNull()
    expect(parseSoloRun(JSON.stringify({ ...makeRun(), version: 0 }))).toBeNull()
    expect(parseSoloRun(JSON.stringify({ ...makeRun(), version: 1 }))).toBeNull()
    expect(writeSoloRun(makeRun({ turns: 0 }), memoryStorage())).toBe(false)
  })

  it('clears the saved run and stays safe without storage', () => {
    const store = memoryStorage()
    writeSoloRun(makeRun(), store)
    clearSoloRun(store)
    expect(readSoloRun(store)).toBeNull()

    expect(readSoloRun(null)).toBeNull()
    expect(() => writeSoloRun(makeRun(), null)).not.toThrow()
    expect(() => clearSoloRun(null)).not.toThrow()
    expect(readSoloRun(brokenStorage)).toBeNull()
    expect(() => writeSoloRun(makeRun(), brokenStorage)).not.toThrow()
    expect(() => clearSoloRun(brokenStorage)).not.toThrow()
  })
})
