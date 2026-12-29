/** Static tuning for Wembly — Wobbly Backyard Croquet. */

export type GrassLevel = 'Trimmed' | 'Lawn' | 'High'
export type WobbleMode = 'Sober' | 'Tipsy' | 'Party Chaos'

export const CONFIG = {
  player: {
    // Movement + jump tuning used by tests and the core loop.
    walkSpeed: 3.2,
    jumpSpeed: 4.4,
    gravity: -9.81,
    ballRadius: 0.22,
  },
  shot: {
    chargeSeconds: 1.6,
    overchargeGraceSeconds: 0.25,
    minPower: 0.08,
    maxPower: 1,
    // Handle height (m) maps to launch angle.
    maxLaunchDeg: 46,
    baseLaunchDeg: 4,
    launchPerMeter: 38,
    baseSpeed: 0.65,
    speedPerPower: 9.5,
    settleSpeed: 0.12,
    settleElapsed: 4,
    settleFastSpeed: 1.5,
  },
  luck: {
    baseChance: 29,
    lowHandleBonus: 4,
    highHandlePenalty: 8,
    highGrassPenalty: 4,
    chaosPenalty: 10,
    minChance: 5,
    maxChance: 85,
  },
} as const

/** Launch elevation angle (radians) derived from the handle height. Shared by the
 * shot itself and the elevation-vector preview so both always agree. */
export function launchAngleRad(handleHeight: number): number {
  const h = Number.isFinite(handleHeight) ? handleHeight : 0
  const deg = Math.min(CONFIG.shot.maxLaunchDeg, CONFIG.shot.baseLaunchDeg + h * CONFIG.shot.launchPerMeter)
  return (deg * Math.PI) / 180
}

/** Grass "tamper": press the grass down before a strike for a big power boost at the
 * cost of drastically wider spread. Pure helpers so the tradeoff is testable. */
export const TAMPER = { max: 5, powerPerStack: 0.28, spreadPerStackRad: 0.16 } as const

export function clampTamper(stacks: number): number {
  return Math.max(0, Math.min(TAMPER.max, Math.floor(stacks)))
}

/** Multiplier applied to shot speed (1.0 = no tamper). */
export function tamperPowerMultiplier(stacks: number): number {
  return 1 + clampTamper(stacks) * TAMPER.powerPerStack
}

/** Total horizontal spread in radians applied to the shot direction (0 = none). */
export function tamperSpread(stacks: number): number {
  return clampTamper(stacks) * TAMPER.spreadPerStackRad
}

export const grassFriction: Record<GrassLevel, number> = { Trimmed: 0.17, Lawn: 0.28, High: 0.46 }
export const grassSpeed: Record<GrassLevel, number> = { Trimmed: 1.15, Lawn: 1, High: 0.72 }
export const wobbleBase: Record<WobbleMode, number> = { Sober: 0, Tipsy: 0.28, 'Party Chaos': 0.62 }

export const GRASS_LEVELS: GrassLevel[] = ['Trimmed', 'Lawn', 'High']
export const WOBBLE_MODES: WobbleMode[] = ['Sober', 'Tipsy', 'Party Chaos']
