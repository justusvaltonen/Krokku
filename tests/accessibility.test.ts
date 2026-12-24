import { beforeEach, describe, expect, it } from 'vitest'
import {
  COLOUR_MODE_KEY,
  REDUCED_MOTION_KEY,
  colourBlindOn,
  colourMode,
  colourModeLabel,
  motionLabel,
  readColourMode,
  readReducedMotion,
  reducedMotionOn,
  resetAccessibilityForTests,
  setColourBlind,
  setReducedMotion,
  toggleColourBlind,
  toggleReducedMotion,
  writeColourMode,
  writeReducedMotion,
} from '../src/game/accessibility'
import { ACTIVE_PLAYER_ID, ROSTER, clubIdentity, cssColor, playerColor, shade } from '../src/game/club'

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

beforeEach(() => {
  resetAccessibilityForTests()
})

describe('colour-blind-safe player palette (F10)', () => {
  const expected: Record<string, number> = {
    generic: 0x56b4e9,
    'rest-api': 0xcc79a7,
    crazyjew666: 0xf0e442,
    ukko: 0x009e73,
    'garden-hippy': 0xe69f00,
    'mma-mike': 0xd55e00,
  }

  it('gives every roster player a distinct Okabe-Ito colour', () => {
    expect(ROSTER.map(p => p.id)).toEqual(Object.keys(expected))
    for (const player of ROSTER) {
      expect(player.colourBlindColor).toBe(expected[player.id])
      expect(Number.isInteger(player.colourBlindColor)).toBe(true)
      expect(player.colourBlindColor).toBeGreaterThanOrEqual(0)
      expect(player.colourBlindColor).toBeLessThanOrEqual(0xffffff)
    }
    expect(new Set(ROSTER.map(p => p.colourBlindColor)).size).toBe(ROSTER.length)
  })

  it('differs from the standard palette so the switch is visible', () => {
    for (const player of ROSTER) expect(player.colourBlindColor).not.toBe(player.color)
  })

  it('playerColor follows the mode and falls back to the active player', () => {
    for (const player of ROSTER) {
      expect(playerColor(player.id)).toBe(player.color)
      expect(playerColor(player.id, 'standard')).toBe(player.color)
      expect(playerColor(player.id, 'colour-blind')).toBe(player.colourBlindColor)
    }
    expect(playerColor('nobody')).toBe(ROSTER[0].color)
    expect(playerColor('nobody', 'colour-blind')).toBe(ROSTER[0].colourBlindColor)
  })

  it('clubIdentity uses the colour-blind colour for grip, marker, accent and CSS', () => {
    for (const player of ROSTER) {
      const identity = clubIdentity(player.id, 'colour-blind')
      expect(identity.color).toBe(player.colourBlindColor)
      expect(identity.gripColor).toBe(player.colourBlindColor)
      expect(identity.headMarkerColor).toBe(player.colourBlindColor)
      expect(identity.shaftAccentColor).toBe(shade(player.colourBlindColor, 0.62))
      expect(identity.cssColor).toBe(cssColor(player.colourBlindColor))
    }
    expect(clubIdentity('nobody', 'colour-blind').playerId).toBe(ACTIVE_PLAYER_ID)
  })

  it('defaults to the standard palette', () => {
    expect(clubIdentity(ROSTER[0].id).color).toBe(ROSTER[0].color)
    expect(clubIdentity(ROSTER[0].id, 'standard').cssColor).toBe(cssColor(ROSTER[0].color))
  })
})

describe('accessibility preferences', () => {
  it('defaults to standard colours and full motion', () => {
    expect(readColourMode(null)).toBe('standard')
    expect(readReducedMotion(null)).toBe(false)
    expect(colourMode()).toBe('standard')
    expect(colourBlindOn()).toBe(false)
    expect(reducedMotionOn()).toBe(false)
  })

  it('persists both switches through storage', () => {
    const storage = memoryStorage()
    expect(setColourBlind(true, storage)).toBe(true)
    expect(storage.getItem(COLOUR_MODE_KEY)).toBe('colour-blind')
    expect(setReducedMotion(true, storage)).toBe(true)
    expect(storage.getItem(REDUCED_MOTION_KEY)).toBe('on')
    expect(readColourMode(storage)).toBe('colour-blind')
    expect(readReducedMotion(storage)).toBe(true)

    setColourBlind(false, storage)
    setReducedMotion(false, storage)
    expect(readColourMode(storage)).toBe('standard')
    expect(readReducedMotion(storage)).toBe(false)
  })

  it('toggles the cached state', () => {
    const storage = memoryStorage()
    resetAccessibilityForTests()
    expect(toggleColourBlind(storage)).toBe(true)
    expect(colourBlindOn()).toBe(true)
    expect(toggleColourBlind(storage)).toBe(false)
    expect(colourBlindOn()).toBe(false)

    resetAccessibilityForTests()
    expect(toggleReducedMotion(storage)).toBe(true)
    expect(reducedMotionOn()).toBe(true)
    expect(toggleReducedMotion(storage)).toBe(false)
    expect(reducedMotionOn()).toBe(false)
  })

  it('reads unknown stored values as defaults and never throws without storage', () => {
    resetAccessibilityForTests()
    const odd = memoryStorage({ [COLOUR_MODE_KEY]: 'rainbow', [REDUCED_MOTION_KEY]: 'maybe' })
    expect(readColourMode(odd)).toBe('standard')
    expect(readReducedMotion(odd)).toBe(false)
    expect(() => writeColourMode('colour-blind', null)).not.toThrow()
    expect(() => writeReducedMotion(true, null)).not.toThrow()
  })

  it('labels name the current switch state', () => {
    expect(colourModeLabel(false)).toBe('PLAYER COLOURS: STANDARD')
    expect(colourModeLabel(true)).toBe('PLAYER COLOURS: COLOUR-BLIND SAFE')
    expect(motionLabel(false)).toBe('MOTION: FULL')
    expect(motionLabel(true)).toBe('MOTION: REDUCED')
  })
})
