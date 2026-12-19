import type { ShotState } from './course'

export type HittingStyleId = 'one-hand' | 'between-legs' | 'between-legs-reversed' | 'golf-putt' | 'whipping'
export type HittingStyle = { id: HittingStyleId; label: string; pose: string; handleHeight: number; verticalLaunch: number; speedMultiplier: number; swingAmplitude: number; reversed?: boolean }
export const HITTING_STYLES: Record<HittingStyleId, HittingStyle> = {
  'one-hand': { id: 'one-hand', label: 'One hand', pose: 'one-arm ready', handleHeight: 0.8, verticalLaunch: 0.08, speedMultiplier: 1, swingAmplitude: 0.7 },
  'between-legs': { id: 'between-legs', label: 'Between legs', pose: 'wide stance', handleHeight: 0.72, verticalLaunch: 0.22, speedMultiplier: 0.92, swingAmplitude: 0.85 },
  'between-legs-reversed': { id: 'between-legs-reversed', label: 'Between legs reversed', pose: 'backward wide stance', handleHeight: 0.7, verticalLaunch: 0.3, speedMultiplier: 0.88, swingAmplitude: 0.9, reversed: true },
  'golf-putt': { id: 'golf-putt', label: 'Golf putt', pose: 'low pendulum', handleHeight: 0.46, verticalLaunch: 0.02, speedMultiplier: 0.7, swingAmplitude: 0.35 },
  whipping: { id: 'whipping', label: 'Whipping', pose: 'full-body whip', handleHeight: 1.1, verticalLaunch: 1.85, speedMultiplier: 1.15, swingAmplitude: 1.2 },
}
export const HITTING_STYLE_IDS = Object.keys(HITTING_STYLES) as HittingStyleId[]
export function simulateStyleShot(styleId: HittingStyleId, direction: { x: number; z: number }, baseSpeed = 8): ShotState {
  const style = HITTING_STYLES[styleId]
  const length = Math.hypot(direction.x, direction.z) || 1
  const speed = Math.min(20, Math.max(0, baseSpeed)) * style.speedMultiplier
  return { position: { x: 0, y: 0, z: 0 }, velocity: { x: direction.x / length * speed, y: style.verticalLaunch, z: direction.z / length * speed }, handleHeight: style.handleHeight, verticalLaunch: style.verticalLaunch }
}
