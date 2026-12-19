import { insidePlayableGrass } from './course'

export type CharacterId = 'ukko' | 'garden-hippy' | 'other'

export type WrestlingState = {
  active: boolean
  disqualified: Set<string>
  paused: boolean
  startedAt: number
  duration: number
  reason: 'dual-player' | 'watering-nearby' | null
}

export const WRESTLING_DURATION_SECONDS = 42
export const UKKO_CURRENCY_MULTIPLIER = 2.4
export const MAX_ABILITY_MODIFIER = 1.35

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))

export function ukkoAbilityModifier(grassHeight: number, inPlayableGrass: boolean): number {
  const grass = clamp(grassHeight, 0, 1)
  if (!inPlayableGrass) return 0.68
  return clamp(0.84 + grass * 0.46, 0.55, MAX_ABILITY_MODIFIER)
}

export function ukkoRngOutcome(base: number, grassHeight: number, inPlayableGrass: boolean, roll: number): number {
  const safeBase = clamp(base, 0, 1)
  const safeRoll = clamp(roll, 0, 1)
  const modifier = ukkoAbilityModifier(grassHeight, inPlayableGrass)
  // The multiplier shifts chance without ever turning the result into a guaranteed outcome.
  const threshold = clamp(safeBase * modifier, 0.02, 0.98)
  return safeRoll < threshold ? 1 : 0
}

export function ukkoCurrencyGain(base: number, character: CharacterId): number {
  const safeBase = clamp(base, 0, 1000)
  const multiplier = character === 'ukko' ? UKKO_CURRENCY_MULTIPLIER : 1
  return clamp(safeBase * multiplier, 0, 2500)
}

export function createWrestlingState(): WrestlingState {
  return { active: false, disqualified: new Set(), paused: false, startedAt: 0, duration: WRESTLING_DURATION_SECONDS, reason: null }
}

export function shouldTriggerWrestling(input: {
  ukkoIsPlayer: boolean
  hippyIsPlayer: boolean
  hippyWateringNearby: boolean
  rareRoll: number
  rarity?: number
}): boolean {
  const compatiblePair = input.ukkoIsPlayer && input.hippyIsPlayer
  const nearbyPlants = input.hippyWateringNearby
  return (compatiblePair || nearbyPlants) && clamp(input.rareRoll, 0, 1) < clamp(input.rarity ?? 0.035, 0, 1)
}

export function triggerWrestling(state: WrestlingState, now: number, reason: WrestlingState['reason']): WrestlingState {
  if (state.active) return state
  return { ...state, active: true, paused: false, startedAt: now, reason, disqualified: new Set(state.disqualified) }
}

export function disqualifyWrestlers(state: WrestlingState, ids: [string, string]): WrestlingState {
  const disqualified = new Set(state.disqualified)
  ids.forEach(id => disqualified.add(id))
  return { ...state, disqualified }
}

/** The actors cannot vote for their own event; only the other players are denominator. */
export function waitVotePasses(votes: Array<{ playerId: string; wait: boolean; isWrestler?: boolean }>): boolean {
  const eligible = votes.filter(vote => !vote.isWrestler)
  if (eligible.length === 0) return false
  const waits = eligible.filter(vote => vote.wait).length
  return waits / eligible.length >= 0.7
}

export function applyWaitVote(state: WrestlingState, votes: Array<{ playerId: string; wait: boolean; isWrestler?: boolean }>): WrestlingState {
  return { ...state, paused: waitVotePasses(votes) }
}

export type AbilityState = { ability: number; frustrationDetected: boolean; consumables: Record<'beet' | 'buddhacigs' | 'bakingSoda', number>; excessTriggered: boolean }

export function createAbilityState(): AbilityState {
  return { ability: 1, frustrationDetected: false, consumables: { beet: 0, buddhacigs: 0, bakingSoda: 0 }, excessTriggered: false }
}

export function applyFrustration(state: AbilityState, detected: boolean): AbilityState {
  if (!detected) return { ...state, frustrationDetected: false }
  return { ...state, ability: clamp(state.ability - 0.12, 0.25, 1.35), frustrationDetected: true }
}

export function consumeAbilityBooster(state: AbilityState, kind: keyof AbilityState['consumables']): AbilityState {
  const nextCount = state.consumables[kind] + 1
  const boost = kind === 'beet' ? 0.1 : kind === 'buddhacigs' ? 0.08 : 0.06
  return {
    ...state,
    ability: clamp(state.ability + boost, 0.25, 1.35),
    consumables: { ...state.consumables, [kind]: nextCount },
    excessTriggered: nextCount >= 4 || Object.values({ ...state.consumables, [kind]: nextCount }).reduce((a, b) => a + b, 0) >= 7,
  }
}

export function abilityStatus(state: AbilityState): string {
  if (state.excessTriggered) return 'PSYKOOSIT TULILLE WITH HENA AND KIMI!'
  if (state.frustrationDetected) return 'Frustration detected · ability damped'
  return `Local ability ${Math.round(state.ability * 100)}%`
}

export { insidePlayableGrass }
