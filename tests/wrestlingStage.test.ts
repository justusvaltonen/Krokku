import { describe, expect, it } from 'vitest'
import { STAGE_FINISHER_CLIPS, STAGE_INTRO_END, WRESTLING_SPECTACLE_ID } from '../src/game/wrestlingStage'
import { WRESTLING } from '../src/game/wrestling'
import { SPECTACLE_VERSIONS, beatAt, getSpectacleVersion } from '../src/wrestling-spectacle/variants'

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
})
