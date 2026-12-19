/**
 * Pure shot-launch computation (BACKLOG B10/B11).
 *
 * One code path for "charge + handle + grass + tamper + hitting style → launch":
 * the game's release shot and the deterministic per-style simulation tests both
 * call this, so a style's bounded modifiers can never diverge between play and
 * test. All randomness arrives as injected rolls — same rolls, same shot.
 */

import { launchAngleRad } from './config'
import { grassSpeed, clampTamper, tamperPowerMultiplier, tamperSpread } from './config'
import type { GrassLevel } from './config'
import { CONFIG } from './config'
import { styleShotModifiers } from './hittingStyles'
import type { HittingStyle } from './hittingStyles'

export type LaunchInput = {
  /** Aim angle in radians (game: `this.angle`). */
  angle: number
  /** Handle height 0..1.1 (drives launch elevation). */
  handleHeight: number
  /** Charge power 0..1 (clamped to CONFIG.shot min/max). */
  charge: number
  grass: GrassLevel
  /** Grass-tamper stacks (clamped 0..TAMPER.max). */
  tamperStacks: number
  style: HittingStyle
  /** Injected roll in [0,1] for the tamper spread draw. */
  tamperRoll: number
  /** Injected roll in [0,1] for the style's extra-spread draw. */
  styleRoll: number
}

export type LaunchResult = {
  /** Horizontal launch direction (unit x/z). */
  direction: { x: number; z: number }
  /** Full launch speed before trig split (m/s). */
  speed: number
  /** Horizontal (rolling) speed component. */
  rollSpeed: number
  /** Vertical speed component. */
  vy: number
  /** Launch elevation angle (radians). */
  launchRad: number
  /** Final shot angle after tamper + style spread (radians). */
  shotAngle: number
  /** Tamper power multiplier actually applied. */
  powerMul: number
  /** Style speed multiplier actually applied. */
  styleSpeedMul: number
}

/**
 * Deterministic launch computation. Pure and bounded: every modifier is
 * clamped (tamper 0..5, style speed 0.94..1.12, spread ≤ 0.06 rad), and the
 * result feeds the shared collision/gate/jump rules downstream unchanged —
 * a hitting style can never bypass them.
 */
export function computeLaunch(input: LaunchInput): LaunchResult {
  const charge = Math.max(CONFIG.shot.minPower, Math.min(CONFIG.shot.maxPower, input.charge))
  const launchRad = launchAngleRad(input.handleHeight)
  const stacks = clampTamper(input.tamperStacks)
  const spread = tamperSpread(stacks)
  const tamperDelta = spread > 0 ? (roll01(input.tamperRoll) - 0.5) * 2 * spread : 0
  const mods = styleShotModifiers(input.style, input.styleRoll)
  const shotAngle = input.angle + tamperDelta + mods.angleDeltaRad
  const powerMul = tamperPowerMultiplier(stacks)
  const speed =
    (CONFIG.shot.baseSpeed + charge * CONFIG.shot.speedPerPower) *
    grassSpeed[input.grass] *
    powerMul *
    mods.speedMul
  return {
    direction: { x: Math.sin(shotAngle), z: Math.cos(shotAngle) },
    speed,
    rollSpeed: speed * Math.cos(launchRad),
    vy: speed * Math.sin(launchRad),
    launchRad,
    shotAngle,
    powerMul,
    styleSpeedMul: mods.speedMul,
  }
}

function roll01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5
}
