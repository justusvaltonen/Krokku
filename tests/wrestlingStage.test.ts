import { describe, expect, it } from 'vitest'
import { STAGE_FINISHER_CLIPS, STAGE_INTRO_END, STAGE_MOVES, WRESTLING_SPECTACLE_ID } from '../src/game/wrestlingStage'
import { WRESTLING } from '../src/game/wrestling'
import { FINISHER_MOVES, SPECTACLE_VERSIONS, beatAt, crowdAwakeAt, CROWD_WAKE_AT, getSpectacleVersion } from '../src/wrestling-spectacle/variants'

const version = getSpectacleVersion(WRESTLING_SPECTACLE_ID)

describe('round show — stage clips for the Big Tree event', () => {
  it('uses version 05 and has one clip for each round (the last plays on the win)', () => {
    expect(WRESTLING_SPECTACLE_ID).toBe('finishers')
    expect(STAGE_FINISHER_CLIPS).toHaveLength(WRESTLING.durationRounds)
    expect(STAGE_FINISHER_CLIPS).toHaveLength(3)
  })

  it('holds the intro at a version beat, and the first clip starts there', () => {
    expect(beatAt(version, STAGE_INTRO_END)).toBe('TOP-ROPE TAUNT')
    expect(version.beats.some(beat => beat.at === STAGE_INTRO_END)).toBe(true)
    expect(STAGE_FINISHER_CLIPS[0].from).toBe(STAGE_INTRO_END)
  })

  it('plays clips in order, inside the version, with no overlap', () => {
    let previousTo = -Infinity
    for (const clip of STAGE_FINISHER_CLIPS) {
      expect(clip.from).toBeGreaterThan(previousTo)
      expect(clip.to).toBeGreaterThan(clip.from)
      expect(clip.to).toBeLessThan(version.duration)
      previousTo = clip.to
    }
  })

  it('stops each clip on a later beat than where it starts', () => {
    for (const clip of STAGE_FINISHER_CLIPS) {
      expect(beatAt(version, clip.to)).not.toBe(beatAt(version, clip.from))
    }
    expect(STAGE_FINISHER_CLIPS.map(clip => beatAt(version, clip.to))).toEqual([
      'FLYING ELBOW DROP!',
      'UKKO FLEXES',
      'SPEAR! BOTH DOWN',
    ])
  })

  it('the spectacle list still contains version 05', () => {
    expect(SPECTACLE_VERSIONS.some(v => v.id === WRESTLING_SPECTACLE_ID)).toBe(true)
  })

  it('names each move so more moves can be added to the catalog', () => {
    expect(STAGE_MOVES).toHaveLength(STAGE_FINISHER_CLIPS.length)
    expect(new Set(STAGE_MOVES.map(move => move.id)).size).toBe(STAGE_MOVES.length)
    for (const [index, move] of STAGE_MOVES.entries()) {
      expect(move.id).toMatch(/^[a-z0-9-]+$/)
      expect(move.name.length).toBeGreaterThan(2)
      expect({ from: move.from, to: move.to }).toEqual(STAGE_FINISHER_CLIPS[index])
    }
    expect(STAGE_MOVES.map(move => move.name)).toEqual(['Flying Elbow Drop', 'Stunner', 'Spear'])
  })

  it('builds the version 05 beats and the round-show clips from the move table', () => {
    expect(version.beats).toEqual(FINISHER_MOVES.flatMap(move => move.beats))
    const finishers = FINISHER_MOVES.filter(move => move.kind === 'finisher')
    expect(STAGE_FINISHER_CLIPS).toEqual(finishers.map(move => ({ from: move.from, to: move.to })))
    expect(STAGE_MOVES.map(move => ({ id: move.id, name: move.name, from: move.from, to: move.to }))).toEqual(
      finishers.map(move => ({ id: move.id, name: move.name, from: move.from, to: move.to })),
    )
    // Intro, finishers and outro cover the whole version in order with no gaps.
    expect(FINISHER_MOVES[0].from).toBe(0)
    expect(FINISHER_MOVES[FINISHER_MOVES.length - 1].to).toBe(version.duration)
    let previousTo = -Infinity
    for (const move of FINISHER_MOVES) {
      expect(move.from).toBeGreaterThanOrEqual(previousTo)
      expect(move.to).toBeGreaterThan(move.from)
      previousTo = move.to
    }
  })
})

describe('standalone spectacle page — crowd wakes up on every version', () => {
  it('wakes on a real beat before the end of each version', () => {
    for (const version of SPECTACLE_VERSIONS) {
      const wakeAt = CROWD_WAKE_AT[version.id]
      expect(wakeAt).toBeGreaterThan(0)
      expect(wakeAt).toBeLessThan(version.duration)
      expect(version.beats.some(beat => beat.at === wakeAt)).toBe(true)
      expect(crowdAwakeAt(version.id, wakeAt - 0.01)).toBe(false)
      expect(crowdAwakeAt(version.id, wakeAt)).toBe(true)
    }
  })
})
