import { describe, expect, it } from 'vitest'
import { createDefaultCourse, insidePlayableGrass, resolveChairHit, resolveNapManImpact, serializeCourse, parseCourse } from '../src/game/course'
import { applyFrustration, applyWaitVote, consumeAbilityBooster, createAbilityState, createWrestlingState, disqualifyWrestlers, shouldTriggerWrestling, triggerWrestling, ukkoAbilityModifier, ukkoCurrencyGain, ukkoRngOutcome, waitVotePasses, WRESTLING_DURATION_SECONDS } from '../src/game/character-rules'

describe('Wembly course editor model', () => {
  it('keeps normalized coordinates and the fixed valley through JSON round-trips', () => {
    const course = createDefaultCourse()
    expect(course.bounds).toEqual({ width: 120, depth: 80 })
    expect(course.valley.fixed).toBe(true)
    expect(course.orderedGates).toHaveLength(4)
    const parsed = parseCourse(serializeCourse(course))
    expect(parsed.name).toBe('Wembly')
    expect(parsed.valley).toEqual(course.valley)
    expect(parsed.objects.every(object => object.transform.x >= 0 && object.transform.x <= 1 && object.transform.z >= 0 && object.transform.z <= 1)).toBe(true)
  })

  it('moves a chair once and remains finite and stable on repeated contact', () => {
    const start = { position: { x: 4, y: 0, z: -3 }, hasMoved: false, collisionEnabled: true }
    const moved = resolveChairHit(start, { valid: true, impulse: { x: 3, y: 0.4, z: -2 } })
    expect(moved.hasMoved).toBe(true)
    expect(moved.collisionEnabled).toBe(true)
    expect(Object.values(moved.position).every(Number.isFinite)).toBe(true)
    const repeated = resolveChairHit(moved, { valid: true, impulse: { x: 90, y: 2, z: 90 } })
    expect(repeated).toEqual(moved)
    expect(resolveChairHit(start, { valid: false, impulse: { x: 90, y: 90, z: 90 } })).toEqual(start)
  })

  it('softly deflects Nap-Man without moving the sleeping obstacle', () => {
    const ball = { position: { x: 1, y: 0.8, z: 2 }, speed: 10, deflection: { x: 0.8, z: 0.6 } }
    const result = resolveNapManImpact({ fixed: true, deflection: 0.45, speedLoss: 0.34 }, ball)
    expect(result.position).toEqual(ball.position)
    expect(result.speed).toBeCloseTo(6.6)
    expect(Math.hypot(result.deflection.x, result.deflection.z)).toBeCloseTo(0.45)
  })
})

describe('Ukko and Garden Hippy deterministic rules', () => {
  it('improves Ukko with grass height and penalizes minimum/outside grass', () => {
    expect(insidePlayableGrass({ x: 0.5, z: 0.5 })).toBe(true)
    expect(ukkoAbilityModifier(1, true)).toBeGreaterThan(ukkoAbilityModifier(0, true))
    expect(ukkoAbilityModifier(0, true)).toBeLessThan(1)
    expect(ukkoAbilityModifier(0.8, false)).toBeLessThan(ukkoAbilityModifier(0, true))
  })

  it('makes RNG and personal currency effects bounded and deterministic', () => {
    expect(ukkoRngOutcome(0.5, 1, true, 0.5)).toBe(1)
    expect(ukkoRngOutcome(0.5, 0, true, 0.5)).toBe(0)
    expect(ukkoRngOutcome(0.5, 1, true, 0.5)).toBe(ukkoRngOutcome(0.5, 1, true, 0.5))
    expect(ukkoCurrencyGain(100, 'ukko')).toBeGreaterThan(ukkoCurrencyGain(100, 'other'))
    expect(ukkoCurrencyGain(10000, 'ukko')).toBeLessThanOrEqual(2500)
    expect(ukkoCurrencyGain(10000, 'ukko')).toBeGreaterThan(ukkoCurrencyGain(1000, 'other'))
  })

  it('triggers a rare long event, disqualifies both, and applies the 70% wait threshold without self-votes', () => {
    expect(shouldTriggerWrestling({ ukkoIsPlayer: true, hippyIsPlayer: true, hippyWateringNearby: false, rareRoll: 0.001 })).toBe(true)
    expect(shouldTriggerWrestling({ ukkoIsPlayer: false, hippyIsPlayer: false, hippyWateringNearby: true, rareRoll: 0.2 })).toBe(false)
    expect(shouldTriggerWrestling({ ukkoIsPlayer: false, hippyIsPlayer: false, hippyWateringNearby: true, rareRoll: 0.001 })).toBe(true)
    let state = triggerWrestling(createWrestlingState(), 12, 'dual-player')
    expect(state.active).toBe(true)
    expect(state.duration).toBe(WRESTLING_DURATION_SECONDS)
    state = disqualifyWrestlers(state, ['ukko', 'hippy'])
    expect(state.disqualified).toEqual(new Set(['ukko', 'hippy']))
    const threeOfThree = [{ playerId: 'ukko', wait: true, isWrestler: true }, { playerId: 'hippy', wait: true, isWrestler: true }, { playerId: 'a', wait: true }, { playerId: 'b', wait: true }, { playerId: 'c', wait: true }]
    expect(waitVotePasses(threeOfThree)).toBe(true)
    expect(applyWaitVote(state, threeOfThree).paused).toBe(true)
    expect(waitVotePasses([{ playerId: 'ukko', wait: true, isWrestler: true }, { playerId: 'hippy', wait: true, isWrestler: true }])).toBe(false)
    expect(waitVotePasses([{ playerId: 'a', wait: true }, { playerId: 'b', wait: true }, { playerId: 'c', wait: false }])).toBe(false)
  })

  it('keeps fictional local ability changes bounded and flags excess boosters', () => {
    let state = applyFrustration(createAbilityState(), true)
    expect(state.ability).toBeLessThan(1)
    state = consumeAbilityBooster(state, 'beet')
    expect(state.ability).toBeGreaterThan(0.25)
    for (let i = 0; i < 6; i += 1) state = consumeAbilityBooster(state, 'bakingSoda')
    expect(state.excessTriggered).toBe(true)
    expect(state.ability).toBeLessThanOrEqual(1.35)
  })
})
