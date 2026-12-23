/**
 * MMA-Mike character checks: roster entry, ringside entrance music, air-karate
 * pose, bespoke mesh (shorts, Rambo headband, gloves, ripped torso) and the
 * corner coach with the towel.
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ROSTER, clubIdentity } from '../src/game/club'
import { createCharacter, createCoach } from '../src/game/render'
import {
  AIR_KARATE,
  KARATE_MOVES,
  MMA_MIKE_ID,
  MMA_MIKE_MUSIC,
  airKaratePose,
  entranceTrack,
} from '../src/game/mmaMike'
import { isWrestler } from '../src/game/wrestling'
import type { WemblyCourse } from '../src/game/world'

const course: WemblyCourse = {
  version: 1,
  name: 'Fixture',
  bounds: { width: 120, depth: 80 },
  seed: 1,
  grassHeight: 0.9,
  valley: { x: 0.5, z: 0.5, width: 0.6, depth: 0.6, fixed: true },
  objects: [],
  orderedGates: [],
}

describe('MMA-Mike roster entry', () => {
  it('is a playable roster character with his own name and colour', () => {
    const mike = ROSTER.find(p => p.id === MMA_MIKE_ID)
    expect(mike?.name).toBe('MMA-Mike')
    expect(mike?.color).toBe(0xd8342c)
    expect(clubIdentity(MMA_MIKE_ID).initial).toBe('M')
    expect(isWrestler(MMA_MIKE_ID)).toBe(false)
  })
})

describe('MMA-Mike entrance music', () => {
  it('lists the requested ringside tracks', () => {
    const titles = MMA_MIKE_MUSIC.map(track => `${track.title} — ${track.artist}`)
    expect(titles).toContain('Sandstorm — Darude')
    expect(titles).toContain('Eye of the Tiger — Survivor')
    expect(titles).toContain('Walk — Pantera')
    expect(MMA_MIKE_MUSIC.length).toBe(3)
  })

  it('picks a track for every round deterministically and wraps', () => {
    const first = entranceTrack(1)
    expect(entranceTrack(1)).toEqual(first)
    expect(first).toEqual(MMA_MIKE_MUSIC[1])
    expect(entranceTrack(0)).toEqual(MMA_MIKE_MUSIC[0])
    expect(entranceTrack(MMA_MIKE_MUSIC.length)).toEqual(MMA_MIKE_MUSIC[0])
    expect(entranceTrack(Number.NaN)).toEqual(MMA_MIKE_MUSIC[0])
  })
})

describe('MMA-Mike air-karate', () => {
  it('cycles through the three karate moves in the air', () => {
    const seen = new Set<string>()
    for (let i = 0; i < KARATE_MOVES.length; i += 1) {
      seen.add(airKaratePose(i * AIR_KARATE.cycleSeconds + AIR_KARATE.cycleSeconds * 0.4).move)
    }
    expect([...seen]).toEqual([...KARATE_MOVES])
  })

  it('is bounded: finite hop and angles, hop on the ground between moves', () => {
    for (let i = 0; i <= 200; i += 1) {
      const pose = airKaratePose(i * 0.05)
      expect(Number.isFinite(pose.hop)).toBe(true)
      expect(pose.hop).toBeGreaterThanOrEqual(0)
      expect(pose.hop).toBeLessThanOrEqual(AIR_KARATE.jumpHeight)
      expect(Math.abs(pose.legL)).toBeLessThanOrEqual(AIR_KARATE.kickAngle)
      expect(Math.abs(pose.legR)).toBeLessThanOrEqual(AIR_KARATE.kickAngle)
      expect(Math.abs(pose.armL)).toBeLessThanOrEqual(AIR_KARATE.chopAngle)
      expect(Math.abs(pose.armR)).toBeLessThanOrEqual(AIR_KARATE.chopAngle)
      expect(Math.abs(pose.torso)).toBeLessThanOrEqual(AIR_KARATE.leanAngle)
    }
    expect(airKaratePose(0).hop).toBe(0)
    expect(airKaratePose(AIR_KARATE.cycleSeconds * 0.4).hop).toBeGreaterThan(0.2)
  })

  it('is deterministic and periodic, and handles bad input', () => {
    expect(airKaratePose(1.234)).toEqual(airKaratePose(1.234))
    // The kick side alternates each move, so the full pose repeats after
    // twice the move count (6 cycles).
    const period = AIR_KARATE.cycleSeconds * KARATE_MOVES.length * 2
    const a = airKaratePose(2.7)
    const b = airKaratePose(2.7 + period)
    expect(b.move).toBe(a.move)
    for (const key of ['hop', 'torso', 'legL', 'legR', 'armL', 'armR'] as const) {
      expect(b[key]).toBeCloseTo(a[key], 9)
    }
    expect(airKaratePose(Number.NaN).hop).toBe(0)
    expect(airKaratePose(-5).hop).toBe(0)
  })
})

describe('MMA-Mike mesh', () => {
  it('has the MMA gear and an articulated rig for air-karate', () => {
    const scene = new THREE.Scene()
    const mike = createCharacter(scene, 0, 0, course, clubIdentity(MMA_MIKE_ID))
    expect(mike.userData.playerId).toBe(MMA_MIKE_ID)
    expect(mike.userData.gear).toEqual(['mma-shorts', 'rambo-headband', 'mma-gloves', 'ripped-torso'])
    const karate = mike.userData.karate as Record<string, THREE.Group>
    for (const part of ['torso', 'legL', 'legR', 'armL', 'armR'] as const) {
      expect(karate[part]).toBeInstanceOf(THREE.Group)
    }
    expect(mike.userData.mallet).toBeInstanceOf(THREE.Group)
  })

  it('leaves other characters with the generic body (no karate rig)', () => {
    const scene = new THREE.Scene()
    const generic = createCharacter(scene, 0, 0, course)
    expect(generic.userData.karate).toBeUndefined()
    expect(generic.userData.gear).toBeUndefined()
  })
})

describe('MMA-Mike corner coach', () => {
  it('is a separate scenery figure with a towel, not a roster player', () => {
    const scene = new THREE.Scene()
    const coach = createCoach(scene, 2, 3, course)
    expect(coach.userData.coach).toBe(true)
    expect(coach.userData.towel).toBeInstanceOf(THREE.Mesh)
    expect(scene.children).toContain(coach)
    expect(ROSTER.some(player => player.id === 'coach')).toBe(false)
  })
})
