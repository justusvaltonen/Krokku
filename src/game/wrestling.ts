/**
 * Ukko/Garden Hippy wrestling simulation near the Big Tree (BACKLOG B8).
 *
 * Pure deterministic model — no Three.js, no DOM. The game feeds it a
 * proximity check and injected random rolls (tests/smokes force both the
 * trigger and the vote outcomes), and it answers with a structured event:
 *
 *   - the event is non-graphic and long-running by default (spans several
 *     rounds), using the immovable `big-tree` as a fixed landmark;
 *   - it disqualifies Ukko and Garden Hippy for the CURRENT round only —
 *     the next round lifts the disqualification while the event continues;
 *   - eligible other players keep playing unless at least 70% of them vote
 *     to wait; the wrestlers' own preferences are never part of the
 *     denominator (self-votes excluded);
 *   - when the event runs out of rounds it ends, the Big Tree stands
 *     unchanged, and everything resets for the next round.
 */

import { ROSTER } from './club'

/** The two roster ids that wrestle. */
export const WRESTLERS = ['ukko', 'garden-hippy'] as const
export type WrestlerId = (typeof WRESTLERS)[number]

/**
 * Trigger variant:
 *  - `players`  — both wrestlers are playing today (the ball came to the tree);
 *  - `watering` — Garden Hippy is watering the grass by the tree.
 */
export type WrestlingVariant = 'players' | 'watering'

export const WRESTLING = {
  /** Proximity (metres) from the big tree that arms the trigger check. */
  proximity: 7,
  /** The injected roll must be below this for the event to fire. */
  triggerChance: 0.65,
  /** Long-running by default: the event spans several rounds. */
  durationRounds: 3,
  /** Each eligible other votes to wait when their injected roll is below this. */
  waitVoteChance: 0.5,
  /** At least this share of eligible others voting to wait makes the field wait. */
  waitThreshold: 0.7,
  /** Seconds a blocked (waiting/DQ'd) round lasts before it auto-advances. */
  waitRoundSeconds: 12,
} as const

export function isWrestler(id: string): id is WrestlerId {
  return (WRESTLERS as readonly string[]).includes(id)
}

/** Display names for the wrestler ids. */
export function wrestlerNames(): string[] {
  return WRESTLERS.map(id => ROSTER.find(p => p.id === id)?.name ?? id)
}

/** Roster ids minus the wrestlers — the vote's eligible "others". */
export function eligibleOthersFromRoster(): string[] {
  return ROSTER.map(p => p.id).filter(id => !isWrestler(id))
}

export type WrestlingEvent = {
  variant: WrestlingVariant
  /** Id of the immovable big-tree landmark the event happens at. */
  treeId: string
  /** Round the event fired in. */
  startedRound: number
  /** Current round (advances with the event). */
  round: number
  /** Rounds left before the event ends (long-running by default). */
  roundsRemaining: number
  /** Wrestler ids disqualified for the CURRENT round (cleared each round). */
  disqualified: string[]
  /** Roster ids minus wrestlers — the vote denominator (no self-votes). */
  eligibleOthers: string[]
  voteWait: number
  voteContinue: number
  /** True when voteWait / eligibleOthers >= waitThreshold: the field waits. */
  waitPassed: boolean
  ended: boolean
  outcome: string
}

/** Whether a ball/observer position is close enough to the tree to arm the check. */
export function nearBigTree(
  point: { x: number; z: number },
  tree: { x: number; z: number },
  proximity: number = WRESTLING.proximity,
): boolean {
  return Math.hypot(point.x - tree.x, point.z - tree.z) <= proximity
}

/** The injected roll decides the trigger: near the tree AND roll < chance. */
export function wrestlingTriggers(nearTree: boolean, roll: number, chance: number = WRESTLING.triggerChance): boolean {
  return nearTree && Number.isFinite(roll) && roll < chance
}

export type StartWrestling = {
  variant: WrestlingVariant
  treeId: string
  /** Round the event fires in (default 1). */
  round?: number
  /** Vote denominator (default: roster minus wrestlers). */
  eligibleOthers?: string[]
  /** One injected roll per eligible other (missing rolls default to "continue"). */
  waitRolls: number[]
  /** Override the default long-running duration. */
  durationRounds?: number
}

/** Fire the event: both wrestlers are disqualified for the current round and
 *  the eligible others vote (injected rolls) on whether the field waits. */
export function startWrestling(start: StartWrestling): WrestlingEvent {
  const eligibleOthers = start.eligibleOthers ?? eligibleOthersFromRoster()
  let voteWait = 0
  for (let i = 0; i < eligibleOthers.length; i += 1) {
    const roll = start.waitRolls[i]
    if (roll !== undefined && Number.isFinite(roll) && roll < WRESTLING.waitVoteChance) voteWait += 1
  }
  const voteContinue = eligibleOthers.length - voteWait
  const waitPassed = eligibleOthers.length > 0 && voteWait / eligibleOthers.length >= WRESTLING.waitThreshold
  return {
    variant: start.variant,
    treeId: start.treeId,
    startedRound: start.round ?? 1,
    round: start.round ?? 1,
    roundsRemaining: start.durationRounds ?? WRESTLING.durationRounds,
    disqualified: [...WRESTLERS],
    eligibleOthers: [...eligibleOthers],
    voteWait,
    voteContinue,
    waitPassed,
    ended: false,
    outcome: '',
  }
}

/** Next round: disqualifications lift, the event ticks toward its end. */
export function advanceRound(event: WrestlingEvent, round: number = event.round + 1): WrestlingEvent {
  const roundsRemaining = event.roundsRemaining - 1
  const ended = roundsRemaining <= 0
  return {
    ...event,
    round,
    roundsRemaining: Math.max(0, roundsRemaining),
    disqualified: [],
    ended,
    outcome: ended
      ? `Wrestling over at the Big Tree — ${wrestlerNames().join(' and ')} are re-eligible. The Big Tree stands unchanged.`
      : '',
  }
}

/** Whether the current round blocks the given player from taking a shot:
 *  the active player is disqualified, or the field voted to wait. */
export function blocksPlay(event: WrestlingEvent | null, activePlayerId: string): boolean {
  if (!event || event.ended) return false
  return event.waitPassed || isDisqualified(event, activePlayerId)
}

export function isDisqualified(event: WrestlingEvent, playerId: string): boolean {
  return !event.ended && event.disqualified.includes(playerId)
}

/** Banner line: the round number and how many event rounds are left. */
export function roundSummary(event: WrestlingEvent): string {
  return `Round ${event.round} · ${event.roundsRemaining} round(s) left`
}

/** Event round (1 = first round) where the crowd wakes up and starts betting. */
export const CROWD_WAKE_ROUND = 2

/** True from the second round of the event onward (and for the rest of it). */
export function crowdAwake(event: WrestlingEvent): boolean {
  return event.round - event.startedRound + 1 >= CROWD_WAKE_ROUND
}

/** Banner line for the crowd just outside the ring. */
export function crowdLine(event: WrestlingEvent): string {
  return crowdAwake(event) ? 'Crowd is awake and taking bets' : 'Crowd is watching quietly'
}

/** One-line summary for the event log (non-graphic, readable). */
export function describeWrestling(event: WrestlingEvent): string {
  if (event.ended) return event.outcome
  const variant =
    event.variant === 'players'
      ? `${wrestlerNames().join(' + ')} stepped away from their game`
      : `Garden Hippy is watering by the Big Tree`
  const dq = event.disqualified.length
    ? `${wrestlerNames().join(' + ')} DISQUALIFIED (round ${event.round})`
    : 'disqualifications lifted'
  const vote = `${event.voteWait}/${event.eligibleOthers.length} voted to wait — ${event.waitPassed ? 'the field waits' : 'play continues'}`
  return `WRESTLING AT THE BIG TREE: ${variant}. ${dq}. ${vote}. ${event.roundsRemaining} round(s) left.`
}
