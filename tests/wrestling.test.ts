import { describe, expect, it } from 'vitest'
import wrestlingCourseJson from '../wrestling-course.json'
import courseJson from '../wembly-course.json'
import { START_NORM, loadCourse, toWorld } from '../src/game/world'
import { ROSTER } from '../src/game/club'
import { OBJECT_SPECS } from '../src/game/objectTypes'
import {
  WRESTLERS,
  WRESTLING,
  advanceRound,
  blocksPlay,
  crowdAwake,
  crowdLine,
  describeWrestling,
  eligibleOthersFromRoster,
  isDisqualified,
  isWrestler,
  nearBigTree,
  roundSummary,
  startWrestling,
  wrestlerNames,
  wrestlingTriggers,
} from '../src/game/wrestling'

const fixture = loadCourse(wrestlingCourseJson)
const tree = fixture.objects.find(o => o.type === 'big-tree')!

describe('fixture — deterministic Test Play course', () => {
  it('places an immovable big-tree landmark near the start and the bench', () => {
    expect(tree).toBeTruthy()
    expect(tree.label).toBe('The Big Tree')
    expect(tree.locked).toBe(true)
    expect(OBJECT_SPECS['big-tree'].movable).toBe(false)
    const start = toWorld(START_NORM.x, START_NORM.z, fixture)
    const treeWorld = {
      x: (tree.transform.x - 0.5) * fixture.bounds.width,
      z: (tree.transform.z - 0.5) * fixture.bounds.depth,
    }
    // Ball start is inside the trigger proximity; the roster bench sits close too.
    expect(nearBigTree(start, treeWorld)).toBe(true)
    expect(Math.hypot(start.x - treeWorld.x, start.z - treeWorld.z)).toBeLessThan(WRESTLING.proximity)
  })

  it('puts a separate event landmark within reach of the bundled course tee', () => {
    const bundled = loadCourse(courseJson)
    const landmark = bundled.objects.find(o => o.type === 'big-tree')!
    expect(landmark.id).not.toBe(tree.id)
    expect(landmark.properties.wrestlingEvent).toBe('auto')
    expect(nearBigTree(toWorld(START_NORM.x, START_NORM.z, bundled), toWorld(landmark.transform.x, landmark.transform.z, bundled))).toBe(true)
  })

  it('has both wrestlers on the roster and four eligible others', () => {
    expect(WRESTLERS).toEqual(['ukko', 'garden-hippy'])
    expect(wrestlerNames()).toEqual(['Ukko', 'Garden Hippy'])
    for (const id of WRESTLERS) expect(ROSTER.some(p => p.id === id)).toBe(true)
    expect(eligibleOthersFromRoster()).toEqual(['generic', 'rest-api', 'crazyjew666', 'mma-mike'])
    expect(eligibleOthersFromRoster()).not.toContain('ukko')
    expect(eligibleOthersFromRoster()).not.toContain('garden-hippy')
  })
})

describe('trigger — injected rolls force both outcomes', () => {
  it('fires only when near the tree AND the roll beats the chance', () => {
    expect(wrestlingTriggers(false, 0)).toBe(false) // roll alone is not enough
    expect(wrestlingTriggers(true, 0)).toBe(true) // forced trigger
    expect(wrestlingTriggers(true, 0.64)).toBe(true)
    expect(wrestlingTriggers(true, 0.65)).toBe(false) // boundary: chance is exclusive
    expect(wrestlingTriggers(true, 1)).toBe(false) // forced no-trigger
    expect(wrestlingTriggers(true, Number.NaN)).toBe(false)
  })

  it('nearBigTree respects the proximity radius, boundary included', () => {
    const at = { x: 0, z: 0 }
    expect(nearBigTree({ x: 3, z: 4 }, at)).toBe(true) // 5 ≤ 7
    expect(nearBigTree({ x: 7, z: 0 }, at)).toBe(true) // boundary ≤
    expect(nearBigTree({ x: 7.01, z: 0 }, at)).toBe(false)
    expect(nearBigTree({ x: -40, z: 12 }, at)).toBe(false)
  })
})

describe('start — disqualification + vote (no wrestler self-votes)', () => {
  const base = { variant: 'players' as const, treeId: 'big-tree-wrestling' }

  it('disqualifies exactly Ukko and Garden Hippy for the current round', () => {
    const event = startWrestling({ ...base, waitRolls: [] })
    expect(event.disqualified).toEqual(['ukko', 'garden-hippy'])
    expect(event.disqualified).toHaveLength(2)
    expect(isDisqualified(event, 'ukko')).toBe(true)
    expect(isDisqualified(event, 'garden-hippy')).toBe(true)
    expect(isDisqualified(event, 'generic')).toBe(false)
  })

  it('excludes wrestler self-votes from the denominator', () => {
    const event = startWrestling({ ...base, waitRolls: [] })
    expect(event.eligibleOthers).toEqual(['generic', 'rest-api', 'crazyjew666', 'mma-mike'])
    expect(event.eligibleOthers).toHaveLength(4)
    expect(event.eligibleOthers.some(isWrestler)).toBe(false)
  })

  it('tallies the injected vote rolls; 70% threshold is inclusive', () => {
    const low = startWrestling({ ...base, waitRolls: [0.1, 0.9, 0.9, 0.9] }) // 1/4
    expect(low.voteWait).toBe(1)
    expect(low.voteContinue).toBe(3)
    expect(low.waitPassed).toBe(false)
    const near = startWrestling({ ...base, waitRolls: [0.1, 0.1, 0.9, 0.9] }) // 2/4 = 0.5 < 0.7
    expect(near.voteWait).toBe(2)
    expect(near.waitPassed).toBe(false)
    const all = startWrestling({ ...base, waitRolls: [0.1, 0.1, 0.1, 0.1] }) // 4/4
    expect(all.voteWait).toBe(4)
    expect(all.waitPassed).toBe(true)
    // Exactly 70% (7 of 10 eligible others) passes the inclusive threshold.
    const many = Array.from({ length: 10 }, (_, i) => `p${i}`)
    const exact = startWrestling({ ...base, eligibleOthers: many, waitRolls: [...Array(7).fill(0.1), 0.9, 0.9, 0.9] })
    expect(exact.voteWait).toBe(7)
    expect(exact.waitPassed).toBe(true)
  })

  it('missing rolls default to continue and stays deterministic', () => {
    const event = startWrestling({ ...base, waitRolls: [] })
    expect(event.voteWait).toBe(0)
    expect(event.voteContinue).toBe(4)
    expect(event.waitPassed).toBe(false)
    const a = startWrestling({ ...base, waitRolls: [0.2, 0.3, 0.4] })
    const b = startWrestling({ ...base, waitRolls: [0.2, 0.3, 0.4] })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('is long-running by default and honors a custom duration', () => {
    expect(startWrestling({ ...base, waitRolls: [] }).roundsRemaining).toBe(WRESTLING.durationRounds)
    expect(WRESTLING.durationRounds).toBeGreaterThanOrEqual(3)
    expect(startWrestling({ ...base, waitRolls: [], durationRounds: 5 }).roundsRemaining).toBe(5)
  })
})

describe('rounds — DQ resets each round, event ends, play unblocks', () => {
  const base = { variant: 'watering' as const, treeId: 'big-tree-wrestling' }

  it('next round lifts the disqualification while the event continues', () => {
    const started = startWrestling({ ...base, waitRolls: [0.1, 0.1, 0.9] })
    const next = advanceRound(started)
    expect(next.round).toBe(started.round + 1)
    expect(next.disqualified).toEqual([])
    expect(isDisqualified(next, 'ukko')).toBe(false)
    expect(next.ended).toBe(false)
    expect(next.roundsRemaining).toBe(WRESTLING.durationRounds - 1)
  })

  it('ends after the duration with a Big-Tree-unchanged outcome', () => {
    let event = startWrestling({ ...base, waitRolls: [] })
    event = advanceRound(event)
    event = advanceRound(event)
    expect(event.ended).toBe(false)
    event = advanceRound(event)
    expect(event.ended).toBe(true)
    expect(event.outcome).toContain('Big Tree stands unchanged')
    expect(describeWrestling(event)).toBe(event.outcome)
  })

  it('blocksPlay: a DQd active player or a passed wait vote — never after the end', () => {
    const passing = startWrestling({ ...base, waitRolls: [0.1, 0.1, 0.1, 0.1] }) // field waits
    expect(blocksPlay(passing, 'generic')).toBe(true)
    expect(blocksPlay(passing, 'ukko')).toBe(true)
    let ended = passing
    for (let i = 0; i < WRESTLING.durationRounds; i += 1) ended = advanceRound(ended)
    expect(ended.ended).toBe(true)
    expect(blocksPlay(ended, 'generic')).toBe(false)

    const continuing = startWrestling({ ...base, waitRolls: [0.9, 0.9, 0.9] }) // play continues
    expect(blocksPlay(continuing, 'generic')).toBe(false)
    expect(blocksPlay(continuing, 'rest-api')).toBe(false)
    expect(blocksPlay(continuing, 'ukko')).toBe(true) // wrestler is still DQ this round
    expect(blocksPlay(null, 'generic')).toBe(false)
  })
})

describe('roundSummary — round number and rounds left for the banner', () => {
  const base = { variant: 'players' as const, treeId: 'big-tree-wrestling' }

  it('counts down as the event advances', () => {
    let event = startWrestling({ ...base, waitRolls: [] })
    expect(roundSummary(event)).toBe('Round 1 · 3 round(s) left')
    event = advanceRound(event)
    expect(roundSummary(event)).toBe('Round 2 · 2 round(s) left')
    event = advanceRound(event)
    event = advanceRound(event)
    expect(event.ended).toBe(true)
    expect(roundSummary(event)).toBe('Round 4 · 0 round(s) left')
  })
})

describe('crowd — quiet in round 1, awake and betting by round 2 at the latest', () => {
  const base = { variant: 'players' as const, treeId: 'big-tree-wrestling' }

  it('wakes up on the second round of the event and stays awake', () => {
    let event = startWrestling({ ...base, round: 4, waitRolls: [] })
    expect(crowdAwake(event)).toBe(false)
    expect(crowdLine(event)).toBe('Crowd is watching quietly')
    event = advanceRound(event, 5)
    expect(crowdAwake(event)).toBe(true)
    expect(crowdLine(event)).toMatch(/taking bets/)
    event = advanceRound(event, 6)
    expect(event.ended).toBe(false)
    expect(crowdAwake(event)).toBe(true)
    event = advanceRound(event, 7)
    expect(event.ended).toBe(true)
    expect(crowdAwake(event)).toBe(true)
  })
})

describe('describeWrestling — one-line non-graphic summary', () => {
  it('names the landmark, wrestlers and the vote tally', () => {
    const event = startWrestling({ variant: 'players', treeId: 'big-tree-wrestling', waitRolls: [0.1, 0.9, 0.9] })
    const text = describeWrestling(event)
    expect(text).toContain('BIG TREE')
    expect(text).toContain('Ukko')
    expect(text).toContain('Garden Hippy')
    expect(text).toContain('1/4')
    expect(text).toContain('play continues')
  })
})
