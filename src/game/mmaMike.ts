/**
 * MMA-Mike character profile — pure data + math (no Three.js, no DOM).
 *
 * MMA-Mike is a playable roster character:
 *   - look: ripped bare torso, MMA shorts, Rambo headband, MMA gloves;
 *   - ringside entrance music collection (titles only — the game plays its own
 *     WebAudio cues, not recorded music);
 *   - air-karate: while he waits on the bench he hops and cycles through three
 *     karate kicks, driven by a bounded, deterministic pose function;
 *   - his corner coach stands near the bench with a towel. The coach never
 *     joins the party, has no ball and is not a collision obstacle.
 */

export const MMA_MIKE_ID = 'mma-mike'

/** Ringside entrance tracks in his music collection. */
export type EntranceTrack = { title: string; artist: string }

export const MMA_MIKE_MUSIC: readonly EntranceTrack[] = [
  { title: 'Sandstorm', artist: 'Darude' },
  { title: 'Eye of the Tiger', artist: 'Survivor' },
  { title: 'Walk', artist: 'Pantera' },
]

/** Karate moves he does in the air, in cycle order. */
export const KARATE_MOVES = ['Flying front kick', 'Jumping side kick', 'Spinning back kick'] as const

export const MMA_MIKE_PROFILE = {
  /** Dark MMA trunks; the waistband and trim use the roster club colour. */
  shortsColor: 0x1c2433,
  headbandColor: 0xd8342c,
  gloveColor: 0x18181d,
  skinColor: 0xc98f68,
  skinShade: 0xb37c58,
  hairColor: 0x3b2a1e,
  /** Corner coach: stands beside MMA-Mike's bench spot and holds a towel. */
  coach: {
    shirtColor: 0x2f6f8f,
    capColor: 0xd8342c,
    pantsColor: 0x2a2f3a,
    towelColor: 0xf4f2ea,
    offsetX: -1.3,
    offsetZ: 0.5,
  },
} as const

export const AIR_KARATE = {
  /** Seconds for one complete hop-and-kick move. */
  cycleSeconds: 4.2,
  /** Peak hop height above the ground (metres). */
  jumpHeight: 0.55,
  /** Peak leg kick angle (radians, forward). */
  kickAngle: 1.25,
  /** Peak arm chop angle (radians, forward). */
  chopAngle: 0.9,
  /** Peak torso lean (radians). */
  leanAngle: 0.22,
} as const

export type AirKaratePose = {
  /** Karate move in progress. */
  move: string
  /** Height of the hop above the ground (metres). */
  hop: number
  torso: number
  legL: number
  legR: number
  armL: number
  armR: number
}

/** Entrance track for a round: always in his collection, same round → same track. */
export function entranceTrack(round: number): EntranceTrack {
  const count = MMA_MIKE_MUSIC.length
  const n = Number.isFinite(round) ? Math.floor(round) : 0
  const track = MMA_MIKE_MUSIC[((n % count) + count) % count]
  return { ...track }
}

/**
 * Air-karate pose at a time in seconds. Every cycle is one move: he crouches,
 * hops with a kick and a chop, then lands. The pose is periodic, bounded and
 * deterministic, so the game and tests get the same numbers for the same time.
 */
export function airKaratePose(time: number): AirKaratePose {
  const t = Number.isFinite(time) && time > 0 ? time : 0
  const cycle = t / AIR_KARATE.cycleSeconds
  const lap = Math.floor(cycle)
  const u = cycle - lap
  const move = KARATE_MOVES[lap % KARATE_MOVES.length]
  // Air window: 0.12..0.72 of the cycle, zero on the ground.
  const span = u > 0.12 && u < 0.72 ? Math.sin(Math.PI * ((u - 0.12) / 0.6)) : 0
  const kick = AIR_KARATE.kickAngle * span
  const chop = AIR_KARATE.chopAngle * span
  const right = lap % 2 === 0
  return {
    move,
    hop: AIR_KARATE.jumpHeight * span,
    torso: AIR_KARATE.leanAngle * span * (right ? -1 : 1),
    legL: right ? 0.18 * span : -kick,
    legR: right ? -kick : 0.18 * span,
    armL: right ? -chop : 0.45 * chop,
    armR: right ? 0.45 * chop : -chop,
  }
}
