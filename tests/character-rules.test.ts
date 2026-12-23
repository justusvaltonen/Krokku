/**
 * P1 backlog — Ukko's grass rules.
 *
 * Pure, deterministic checks for the grass-dependent luck modifier, the
 * off-grass and minimum-grass penalties, and the personal currency multiplier.
 * No Three.js, no DOM, no random draws.
 */

import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/game/config'
import type { GrassLevel } from '../src/game/config'
import { ROSTER } from '../src/game/club'
import {
  GRASS_BORDER,
  UKKO_ID,
  UKKO_RULES,
  characterCurrencyMultiplier,
  characterLuckChance,
  characterLuckModifier,
  earnedCurrency,
  isInGrassArea,
  ukkoCurrencyMultiplier,
  ukkoLuckModifier,
} from '../src/game/characterRules'

const GRASS: GrassLevel[] = ['Trimmed', 'Lawn', 'High']
const BOUNDS = { width: 120, depth: 80 }
const OTHERS = ROSTER.map(p => p.id).filter(id => id !== UKKO_ID)

describe('Ukko identity', () => {
  it('is on the canonical roster and the only character with grass rules', () => {
    expect(ROSTER.some(p => p.id === UKKO_ID)).toBe(true)
    for (const id of OTHERS) {
      expect(characterLuckModifier(id, 'High', true)).toBe(0)
      expect(characterCurrencyMultiplier(id, 'Lawn', true)).toBe(UKKO_RULES.baseCurrencyMultiplier)
    }
  })
})

describe('Ukko luck modifier (on the grass)', () => {
  it('higher grass gives a bigger boost; Lawn and High are positive', () => {
    const trimmed = ukkoLuckModifier('Trimmed', true)
    const lawn = ukkoLuckModifier('Lawn', true)
    const high = ukkoLuckModifier('High', true)
    expect(lawn).toBeGreaterThan(0)
    expect(high).toBeGreaterThan(lawn)
    expect(lawn).toBeGreaterThan(trimmed)
  })

  it('minimum grass (Trimmed) is a negative modifier', () => {
    expect(ukkoLuckModifier('Trimmed', true)).toBeLessThan(0)
  })

  it('off the grassy area is a negative modifier for every grass level', () => {
    for (const grass of GRASS) {
      expect(ukkoLuckModifier(grass, false)).toBeLessThan(0)
      expect(ukkoLuckModifier(grass, false)).toBeLessThan(ukkoLuckModifier(grass, true))
    }
  })

  it('every modifier is a small fixed percentage', () => {
    for (const grass of GRASS) {
      for (const onGrass of [true, false]) {
        const delta = characterLuckModifier(UKKO_ID, grass, onGrass)
        expect(Number.isFinite(delta)).toBe(true)
        expect(Math.abs(delta)).toBeLessThanOrEqual(15)
      }
    }
  })
})

describe('Ukko favorable-event chance', () => {
  it('follows grass height: High > Lawn > Trimmed', () => {
    const base = CONFIG.luck.baseChance
    const high = characterLuckChance(UKKO_ID, base, 'High', true)
    const lawn = characterLuckChance(UKKO_ID, base, 'Lawn', true)
    const trimmed = characterLuckChance(UKKO_ID, base, 'Trimmed', true)
    expect(high).toBeGreaterThan(lawn)
    expect(lawn).toBeGreaterThan(trimmed)
  })

  it('off-grass is lower than on-grass for the same grass level', () => {
    const base = CONFIG.luck.baseChance
    for (const grass of GRASS) {
      expect(characterLuckChance(UKKO_ID, base, grass, false)).toBeLessThan(
        characterLuckChance(UKKO_ID, base, grass, true),
      )
    }
  })

  it('stays inside the game luck limits even at extreme base chances', () => {
    const high = characterLuckChance(UKKO_ID, 100, 'High', true)
    const low = characterLuckChance(UKKO_ID, 0, 'Trimmed', false)
    expect(high).toBe(CONFIG.luck.maxChance)
    expect(low).toBe(CONFIG.luck.minChance)
  })

  it('leaves other characters unchanged at any grass level or position', () => {
    const base = 37
    for (const id of OTHERS) {
      for (const grass of GRASS) {
        for (const onGrass of [true, false]) {
          expect(characterLuckChance(id, base, grass, onGrass)).toBe(37)
        }
      }
    }
  })

  it('is deterministic: same input gives the same result every call', () => {
    for (const grass of GRASS) {
      for (const onGrass of [true, false]) {
        const first = characterLuckChance(UKKO_ID, 29, grass, onGrass)
        for (let i = 0; i < 5; i += 1) {
          expect(characterLuckChance(UKKO_ID, 29, grass, onGrass)).toBe(first)
        }
      }
    }
  })

  it('falls back safely for a non-finite base chance', () => {
    expect(characterLuckChance(UKKO_ID, Number.NaN, 'Lawn', true)).toBe(
      characterLuckChance(UKKO_ID, CONFIG.luck.baseChance, 'Lawn', true),
    )
  })
})

describe('Ukko currency multiplier', () => {
  it('is above the baseline on normal grass (Lawn)', () => {
    expect(ukkoCurrencyMultiplier('Lawn', true)).toBeGreaterThan(1)
  })

  it('is at least as high on High grass as on Lawn', () => {
    expect(ukkoCurrencyMultiplier('High', true)).toBeGreaterThanOrEqual(ukkoCurrencyMultiplier('Lawn', true))
  })

  it('is reduced at minimum grass (Trimmed)', () => {
    expect(ukkoCurrencyMultiplier('Trimmed', true)).toBeLessThan(1)
    expect(ukkoCurrencyMultiplier('Trimmed', true)).toBeLessThan(ukkoCurrencyMultiplier('Lawn', true))
  })

  it('is reduced off the grassy area, below every on-grass value', () => {
    for (const grass of GRASS) {
      expect(ukkoCurrencyMultiplier(grass, false)).toBeLessThan(1)
      expect(ukkoCurrencyMultiplier(grass, false)).toBeLessThan(ukkoCurrencyMultiplier(grass, true))
    }
  })

  it('stays in a small fixed range around the baseline', () => {
    for (const grass of GRASS) {
      for (const onGrass of [true, false]) {
        const mul = characterCurrencyMultiplier(UKKO_ID, grass, onGrass)
        expect(Number.isFinite(mul)).toBe(true)
        expect(mul).toBeGreaterThanOrEqual(0.5)
        expect(mul).toBeLessThanOrEqual(1.5)
      }
    }
  })
})

describe('earned currency', () => {
  const base = 10

  it('gives Ukko more than baseline on Lawn and less at Trimmed or off-grass', () => {
    const lawn = earnedCurrency(UKKO_ID, base, 'Lawn', true)
    expect(lawn).toBeGreaterThan(base)
    expect(earnedCurrency(UKKO_ID, base, 'Trimmed', true)).toBeLessThan(base)
    expect(earnedCurrency(UKKO_ID, base, 'Lawn', false)).toBeLessThan(base)
  })

  it('gives every other character the plain base amount', () => {
    for (const id of OTHERS) {
      for (const grass of GRASS) {
        expect(earnedCurrency(id, base, grass, true)).toBe(base)
        expect(earnedCurrency(id, base, grass, false)).toBe(base)
      }
    }
  })

  it('returns whole, non-negative, finite amounts for odd inputs', () => {
    expect(earnedCurrency(UKKO_ID, 0, 'Lawn', true)).toBe(0)
    expect(earnedCurrency(UKKO_ID, -5, 'Lawn', true)).toBe(0)
    expect(earnedCurrency(UKKO_ID, Number.NaN, 'Lawn', true)).toBe(0)
    const odd = earnedCurrency(UKKO_ID, 7, 'Lawn', true)
    expect(Number.isInteger(odd)).toBe(true)
    expect(Number.isFinite(odd)).toBe(true)
    expect(odd).toBeGreaterThanOrEqual(0)
  })

  it('is deterministic: same input gives the same amount every call', () => {
    for (const grass of GRASS) {
      for (const onGrass of [true, false]) {
        const first = earnedCurrency(UKKO_ID, base, grass, onGrass)
        expect(earnedCurrency(UKKO_ID, base, grass, onGrass)).toBe(first)
      }
    }
  })
})

describe('grassy area', () => {
  it('accepts points inside the course bounds minus the border and rejects the border strip', () => {
    const halfW = BOUNDS.width / 2 - GRASS_BORDER
    const halfD = BOUNDS.depth / 2 - GRASS_BORDER
    expect(isInGrassArea(0, 0, BOUNDS)).toBe(true)
    expect(isInGrassArea(halfW, halfD, BOUNDS)).toBe(true)
    expect(isInGrassArea(halfW + 0.1, 0, BOUNDS)).toBe(false)
    expect(isInGrassArea(0, -halfD - 0.1, BOUNDS)).toBe(false)
    expect(isInGrassArea(60, 40, BOUNDS)).toBe(false)
  })

  it('is reachable in play: the ball boundary clamp sits in the off-grass strip', () => {
    // game.ts clamps a ball to width/2 - 0.3 and depth/2 - 0.3.
    const clampX = BOUNDS.width / 2 - 0.3
    const clampZ = BOUNDS.depth / 2 - 0.3
    expect(isInGrassArea(clampX, 0, BOUNDS)).toBe(false)
    expect(isInGrassArea(0, clampZ, BOUNDS)).toBe(false)
    // The start and finish markers stay on the grass.
    expect(isInGrassArea(-45.6, 28.8, BOUNDS)).toBe(true)
    expect(isInGrassArea(45.6, -28.8, BOUNDS)).toBe(true)
  })

  it('rejects non-finite points and invalid or tiny bounds', () => {
    expect(isInGrassArea(Number.NaN, 0, BOUNDS)).toBe(false)
    expect(isInGrassArea(0, Number.POSITIVE_INFINITY, BOUNDS)).toBe(false)
    expect(isInGrassArea(0, 0, { width: 0, depth: 80 })).toBe(false)
    expect(isInGrassArea(0, 0, { width: 120, depth: -1 })).toBe(false)
    expect(isInGrassArea(0, 0, { width: GRASS_BORDER * 2, depth: GRASS_BORDER * 2 })).toBe(false)
  })
})
