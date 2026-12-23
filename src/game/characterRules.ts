/**
 * Character rules — Ukko's grass-dependent rules (P1 backlog).
 *
 * Pure data + math. No Three.js, no DOM, no random draws at query time.
 * Every function returns the same value for the same input, so the game and
 * a future server authority can run the same rules.
 *
 * Rules:
 *   - Higher grass raises Ukko's chance of a favorable Luckshot. Minimum grass
 *     (Trimmed) and playing outside the grassy area lower it.
 *   - Ukko earns a personal currency multiplier: above the baseline on normal
 *     grass, below the baseline at minimum grass or off the grass.
 * Values come from fixed tables; the final chance is clamped to the game's
 * luck limits.
 *
 * The grassy area is the course field minus a border strip of GRASS_BORDER
 * metres on every side. That rough strip is inside the play field, so a ball
 * rolling to the edge leaves the grass in normal play.
 */

import { CONFIG } from './config'
import type { GrassLevel } from './config'

export const UKKO_ID = 'ukko'

/** Width of the rough border strip inside the course bounds (metres). */
export const GRASS_BORDER = 2

/** Fixed numbers for Ukko's grass rules. */
export const UKKO_RULES = {
  /** Luckshot chance delta in percentage points while on the grass. */
  luckByGrass: { Trimmed: -6, Lawn: 4, High: 10 } as Readonly<Record<GrassLevel, number>>,
  /** Luck delta off the grassy area. It replaces the grass delta. */
  offGrassLuck: -12,
  /** Earned-currency multiplier while on the grass (baseline = 1). */
  currencyByGrass: { Trimmed: 0.75, Lawn: 1.25, High: 1.5 } as Readonly<Record<GrassLevel, number>>,
  /** Earned-currency multiplier off the grassy area. */
  offGrassCurrency: 0.5,
  /** Multiplier for every other character. */
  baseCurrencyMultiplier: 1,
} as const

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** True when a world point lies inside the grassy field: the course bounds
 * inset by GRASS_BORDER on each side. The outer strip is the off-grass rough. */
export function isInGrassArea(x: number, z: number, bounds: { width: number; depth: number }): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false
  const width = bounds?.width
  const depth = bounds?.depth
  if (!Number.isFinite(width) || !Number.isFinite(depth) || width <= 0 || depth <= 0) return false
  const halfWidth = width / 2 - GRASS_BORDER
  const halfDepth = depth / 2 - GRASS_BORDER
  if (halfWidth <= 0 || halfDepth <= 0) return false
  return Math.abs(x) <= halfWidth && Math.abs(z) <= halfDepth
}

/** Ukko's Luckshot chance delta (percentage points) for a grass state. */
export function ukkoLuckModifier(grass: GrassLevel, onGrass: boolean): number {
  if (!onGrass) return UKKO_RULES.offGrassLuck
  return UKKO_RULES.luckByGrass[grass] ?? 0
}

/** Luck delta for any character: Ukko's table, zero for everyone else. */
export function characterLuckModifier(playerId: string, grass: GrassLevel, onGrass: boolean): number {
  return playerId === UKKO_ID ? ukkoLuckModifier(grass, onGrass) : 0
}

/**
 * Favorable-event chance in percent for a character. The base chance comes
 * from the caller (the Luckshot odds); Ukko's delta is added, then the result
 * is clamped to the game's luck limits.
 */
export function characterLuckChance(playerId: string, baseChance: number, grass: GrassLevel, onGrass: boolean): number {
  const base = Number.isFinite(baseChance) ? baseChance : CONFIG.luck.baseChance
  const chance = base + characterLuckModifier(playerId, grass, onGrass)
  return clamp(chance, CONFIG.luck.minChance, CONFIG.luck.maxChance)
}

/** Ukko's earned-currency multiplier for a grass state. */
export function ukkoCurrencyMultiplier(grass: GrassLevel, onGrass: boolean): number {
  if (!onGrass) return UKKO_RULES.offGrassCurrency
  return UKKO_RULES.currencyByGrass[grass] ?? UKKO_RULES.baseCurrencyMultiplier
}

/** Earned-currency multiplier for any character. */
export function characterCurrencyMultiplier(playerId: string, grass: GrassLevel, onGrass: boolean): number {
  return playerId === UKKO_ID ? ukkoCurrencyMultiplier(grass, onGrass) : UKKO_RULES.baseCurrencyMultiplier
}

/** Whole currency units a character earns for a base reward. Same input, same result. */
export function earnedCurrency(playerId: string, baseAmount: number, grass: GrassLevel, onGrass: boolean): number {
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) return 0
  return Math.round(baseAmount * characterCurrencyMultiplier(playerId, grass, onGrass))
}
