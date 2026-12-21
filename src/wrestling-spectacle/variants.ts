import * as THREE from 'three'
import { resetRig } from './puppet'
import type { WrestlerRig } from './puppet'

export const SPECTACLE_IDS = ['classic', 'sprinkle', 'grudge', 'forgotten', 'finishers'] as const
export type SpectacleId = (typeof SPECTACLE_IDS)[number]

export type SpectacleBeat = { at: number; label: string }

export type SpectacleVersion = {
  id: SpectacleId
  number: string
  name: string
  subtitle: string
  description: string
  duration: number
  beats: SpectacleBeat[]
}

/** Row of the SmackDown Finishers (version 05) move table. */
export type FinisherMove = {
  id: string
  name: string
  /** `finisher` rows play at round ends; intro and outro never do. */
  kind: 'intro' | 'finisher' | 'outro'
  from: number
  to: number
  beats: SpectacleBeat[]
  pose: (t: number, rigs: RigPair, effects: SpectacleEffects) => void
}

/**
 * One table for the whole version 05 timeline: move list, clips and beats.
 * To add a move: add a `finisher` row here and write its pose function. The
 * version 05 beat list and the round-show clips (wrestlingStage.ts) are
 * derived from this table.
 */
export const FINISHER_MOVES: FinisherMove[] = [
  {
    id: 'intro',
    name: 'Entrance & Tie-Up',
    kind: 'intro',
    from: 0,
    to: 5.2,
    beats: [
      { at: 0, label: 'ENTRANCE' },
      { at: 2.0, label: 'COLLAR & ELBOW TIE-UP' },
      { at: 3.0, label: 'UKKO SHOVES HIPPY BACK' },
      { at: 3.6, label: 'HIPPY TO THE CORNER POST' },
    ],
    pose: poseFinisherIntro,
  },
  {
    id: 'flying-elbow',
    name: 'Flying Elbow Drop',
    kind: 'finisher',
    from: 5.2,
    to: 6.99,
    beats: [
      { at: 5.2, label: 'TOP-ROPE TAUNT' },
      { at: 5.7, label: 'UKKO FLOPS DOWN' },
      { at: 6.3, label: 'FLYING ELBOW DROP!' },
    ],
    pose: poseFlyingElbow,
  },
  {
    id: 'stunner',
    name: 'Stunner',
    kind: 'finisher',
    from: 7.0,
    to: 10.79,
    beats: [
      { at: 7.0, label: 'BOTH BACK UP' },
      { at: 8.4, label: 'STUNNER KICK!' },
      { at: 9.4, label: 'STUNNER SIT-DOWN!' },
      { at: 9.9, label: 'UKKO FLEXES' },
    ],
    pose: poseStunner,
  },
  {
    id: 'spear',
    name: 'Spear',
    kind: 'finisher',
    from: 10.8,
    to: 13.29,
    beats: [
      { at: 10.8, label: 'HIPPY BACKING OFF' },
      { at: 11.5, label: 'SPEAR CHARGE!' },
      { at: 12.0, label: 'SPEAR! BOTH DOWN' },
    ],
    pose: poseSpear,
  },
  {
    id: 'outro',
    name: 'Respect & Salute',
    kind: 'outro',
    from: 13.3,
    to: 19,
    beats: [
      { at: 13.3, label: 'BACK ON THEIR FEET' },
      { at: 14.3, label: 'RESPECT & SALUTE' },
      { at: 15.5, label: 'WALK BACK TO THE CORNERS' },
    ],
    pose: poseFinisherOutro,
  },
]

export const SPECTACLE_VERSIONS: SpectacleVersion[] = [
  {
    id: 'classic',
    number: '01',
    name: 'BACKYARD CLASSIC',
    subtitle: 'GRAPPLE & HIP TOSS',
    description:
      'Side-on backyard comedy. Ukko and Garden Hippy circle, lock up collar-and-elbow, trade pushes, land a big hip toss, collide, wobble, then salute each other.',
    duration: 10,
    beats: [
      { at: 0, label: 'ENTRANCE' },
      { at: 1.2, label: 'APPROACH' },
      { at: 2.1, label: 'COLLAR & ELBOW TIE-UP' },
      { at: 4.2, label: 'HIP TOSS!' },
      { at: 5.15, label: 'UKKO DOWN · HIPPY FLEXES' },
      { at: 6.2, label: 'BACK TO THE FEET' },
      { at: 7.3, label: 'COLLISION!' },
      { at: 8.1, label: 'DAZED WOBBLE' },
      { at: 9.2, label: 'RESPECT & SALUTE' },
    ],
  },
  {
    id: 'sprinkle',
    number: '02',
    name: 'SPRINKLER SCRAMBLE',
    subtitle: 'CHASE, TACKLE & SPLASH',
    description:
      'Fast and silly. Garden Hippy jogs around the Big Tree with a watering can, Ukko catches up, both tumble in a splash, then Hippy gets up and gives Ukko one last squirt.',
    duration: 9,
    beats: [
      { at: 0, label: 'THE CHASE BEGINS' },
      { at: 1.4, label: 'AROUND THE BIG TREE' },
      { at: 4.2, label: 'UKKO CLOSES IN' },
      { at: 5.0, label: 'TACKLE & TUMBLE!' },
      { at: 5.75, label: 'SPLASHED & DAZED' },
      { at: 6.7, label: 'BACK ON THEIR FEET' },
      { at: 8.35, label: 'ONE LAST SQUIRT' },
    ],
  },
  {
    id: 'grudge',
    number: '03',
    name: 'BIG TREE GRUDGE',
    subtitle: 'CINEMATIC SLOW-MOTION SUPLEX',
    description:
      'Dusk lighting and an orbiting camera. A slow walk-in, a face-off, a spinning lock-up, a slow-motion throw, a shockwave slam, a shared salute, and a long walk back to the corners.',
    duration: 13,
    beats: [
      { at: 0, label: 'DUSK WALK-IN' },
      { at: 2.2, label: 'FACE-OFF' },
      { at: 3.2, label: 'SPINNING LOCK-UP' },
      { at: 4.2, label: 'SLOW-MOTION SUPLEX' },
      { at: 6.5, label: 'SHOCKWAVE SLAM' },
      { at: 7.6, label: 'HIPPY RISES' },
      { at: 9.3, label: 'HANDSHAKE' },
      { at: 10.1, label: 'VICTORY SALUTE' },
      { at: 10.6, label: 'WALK BACK TO THE CORNERS' },
    ],
  },
  {
    id: 'forgotten',
    number: '04',
    name: 'FORGOTTEN MOVES',
    subtitle: 'HELLEVATOR · TAKER ELBOW · BROCK LOCK',
    description:
      'The lost classics, backyard style. Ukko hoists Hippy into a long Hellevator hang and side slam, climbs the corner post for the Taker Elbow, Hippy answers with the Rocker Dropper theatre, Ukko hits the Lay-Out neckbreaker, and it ends in the Brock Lock and a tap out.',
    duration: 27,
    beats: [
      { at: 0, label: 'ENTRANCE' },
      { at: 2.0, label: 'COLLAR & ELBOW TIE-UP' },
      { at: 3.2, label: 'UKKO GRABS ON' },
      { at: 4.2, label: 'HELLEVATOR LIFT' },
      { at: 5.0, label: 'HANG TIME' },
      { at: 5.6, label: 'HELLEVATOR SLAM!' },
      { at: 7.2, label: 'UKKO TO THE CORNER' },
      { at: 8.2, label: 'CLIMB THE TOP TURN BUCKLE' },
      { at: 9.9, label: 'TAKER ELBOW!' },
      { at: 10.6, label: 'HIPPY BACK ON HIS FEET' },
      { at: 11.5, label: 'ROCKER DROPPER THEATRE' },
      { at: 12.6, label: 'ROCKER DROPPER!' },
      { at: 14.8, label: 'LAY-OUT NECKBREAKER!' },
      { at: 17.8, label: 'BROCK LOCK!' },
      { at: 20.7, label: 'TAP TAP TAP!' },
      { at: 21.3, label: 'RELEASE' },
      { at: 23.2, label: 'RESPECT & SALUTE' },
      { at: 24.2, label: 'WALK BACK TO THE CORNERS' },
    ],
  },
  {
    id: 'finishers',
    number: '05',
    name: 'SMACKDOWN FINISHERS',
    subtitle: 'STUNNER · FLYING ELBOW · SPEAR',
    description:
      'Classic WWE finishers, backyard style. Ukko shoves Hippy to the corner post, Hippy climbs the top turnbuckle and lands a flying elbow drop, Ukko answers with a Stunner-style kick and sit-down stunner, and Hippy charges in for a big spear.',
    duration: 19,
    beats: FINISHER_MOVES.flatMap(move => move.beats),
  },
]

/**
 * Time in each version where the audience outside the ring wakes up: the first
 * big impact beat. Before it the crowd just sways; from it onward it jumps
 * and waves.
 */
export const CROWD_WAKE_AT: Record<SpectacleId, number> = {
  classic: 4.2,
  sprinkle: 5.0,
  grudge: 4.2,
  forgotten: 5.6,
  finishers: 6.3,
}

/** True from the crowd wake-up beat onward for the version loop time t. */
export function crowdAwakeAt(id: SpectacleId, t: number): boolean {
  return t >= CROWD_WAKE_AT[id]
}

export function getSpectacleVersion(id: SpectacleId): SpectacleVersion {
  return SPECTACLE_VERSIONS.find(version => version.id === id) ?? SPECTACLE_VERSIONS[0]
}

/** Current beat label for a version at time t. */
export function beatAt(version: SpectacleVersion, t: number): string {
  let label = version.beats[0]?.label ?? ''
  for (const beat of version.beats) {
    if (t >= beat.at) label = beat.label
    else break
  }
  return label
}

export type RigPair = { ukko: WrestlerRig; hippy: WrestlerRig }

export type SpectacleEffects = {
  dust: THREE.Mesh[]
  droplets: THREE.Mesh[]
  confetti: THREE.Points
  confettiPositions: Float32Array
  shockwave: THREE.Mesh
}

const TAU = Math.PI * 2
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))
const between = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a))
const smooth = (value: number): number => {
  const c = clamp01(value)
  return c * c * (3 - 2 * c)
}
const ease = (t: number, a: number, b: number): number => smooth(between(t, a, b))
const mix = (a: number, b: number, p: number): number => a + (b - a) * p

function place(
  rig: WrestlerRig,
  p: { x: number; z: number; y?: number; rotY?: number; rotX?: number; rotZ?: number },
): void {
  rig.root.position.set(p.x, p.y ?? 0, p.z)
  rig.root.rotation.set(p.rotX ?? 0, p.rotY ?? 0, p.rotZ ?? 0)
}

function hideEffects(effects: SpectacleEffects): void {
  for (const mesh of effects.dust) mesh.visible = false
  for (const mesh of effects.droplets) mesh.visible = false
  effects.confetti.visible = false
  effects.shockwave.visible = false
}

function dustBurst(
  effects: SpectacleEffects,
  start: number,
  t: number,
  center: [number, number, number],
  strength: number,
  duration = 0.85,
): void {
  const age = t - start
  if (age < 0 || age > duration) return
  const p = age / duration
  const count = effects.dust.length
  effects.dust.forEach((mesh, i) => {
    const angle = (i / count) * TAU + 0.35
    const radius = (0.35 + p * 1.15 * strength + (i % 3) * 0.12) * strength
    mesh.position.set(center[0] + Math.cos(angle) * radius, center[1] + p * 0.5 + (i % 2) * 0.12, center[2] + Math.sin(angle) * radius)
    mesh.scale.setScalar((0.45 + p * 0.9) * strength * (0.8 + (i % 3) * 0.12))
    mesh.rotation.y = angle
    mesh.visible = true
    ;(mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.62
  })
}

function shockwaveBurst(
  effects: SpectacleEffects,
  start: number,
  t: number,
  center: [number, number, number],
  duration = 1.05,
): void {
  const age = t - start
  if (age < 0 || age > duration) return
  const p = age / duration
  effects.shockwave.position.set(center[0], center[1], center[2])
  effects.shockwave.scale.setScalar(0.55 + p * 5.6)
  effects.shockwave.visible = true
  ;(effects.shockwave.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.8
}

function raiseArms(rig: WrestlerRig, amount: number): void {
  rig.armL.rotation.z = mix(-0.16, -2.42, amount)
  rig.armR.rotation.z = mix(0.16, 2.42, amount)
}

// --- Version 01: Backyard Classic ------------------------------------------

function applyClassic(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2

  if (t < 1.2) {
    const p = smooth(t / 1.2)
    place(ukko, { x: mix(-2.6, -1.6, p), z: 0, y: Math.abs(Math.sin(t * 8)) * 0.07, rotY: ukkoFace })
    place(hippy, { x: mix(2.6, 1.6, p), z: 0, y: Math.abs(Math.sin(t * 8 + 1)) * 0.07, rotY: hippyFace })
    ukko.armL.rotation.set(0, 0, -2.1 + Math.sin(t * 11) * 0.28)
    hippy.armR.rotation.set(0, 0, 2.1 + Math.sin(t * 11 + 1) * 0.28)
    const step = Math.sin(t * 10) * 0.4
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
    ukko.head.rotation.z = Math.sin(t * 7) * 0.06
    hippy.head.rotation.z = Math.sin(t * 7 + 1) * 0.06
  } else if (t < 2.1) {
    const p = ease(t, 1.2, 2.1)
    const x = mix(1.6, 0.62, p)
    place(ukko, { x: -x, z: 0, y: Math.abs(Math.sin(t * 14)) * 0.05 * (1 - p), rotY: ukkoFace })
    place(hippy, { x, z: 0, y: Math.abs(Math.sin(t * 14 + 1)) * 0.05 * (1 - p), rotY: hippyFace })
    for (const rig of [ukko, hippy]) {
      const stride = Math.sin(t * 15) * (1 - p) * 0.7
      rig.legL.rotation.x = stride
      rig.legR.rotation.x = -stride
      rig.torso.rotation.x = 0.16 * p
      rig.armL.rotation.set(-1.28 * p, 0, -0.16 - 0.18 * p)
      rig.armR.rotation.set(-1.28 * p, 0, 0.16 + 0.18 * p)
      rig.head.rotation.x = 0.04 * p
    }
  } else if (t < 4.2) {
    const phase = (t - 2.1) * 2.4
    const sway = Math.sin(phase)
    const cx = sway * 0.18
    const shuffle = Math.sin(t * 17) * 0.03
    place(ukko, { x: -0.62 + cx + shuffle, z: 0, y: -0.05, rotY: ukkoFace })
    place(hippy, { x: 0.62 + cx - shuffle, z: 0, y: -0.05, rotY: hippyFace })
    ukko.torso.rotation.x = 0.22 + sway * 0.07
    hippy.torso.rotation.x = 0.22 - sway * 0.07
    for (const rig of [ukko, hippy]) {
      rig.armL.rotation.set(-1.25, 0, -0.34)
      rig.armR.rotation.set(-1.25, 0, 0.34)
      rig.head.rotation.x = 0.08
    }
    ukko.legL.rotation.x = -0.28 + shuffle * 3
    ukko.legR.rotation.x = 0.2
    hippy.legL.rotation.x = 0.2
    hippy.legR.rotation.x = -0.28 - shuffle * 3
  } else if (t < 5.15) {
    const e = ease(t, 4.2, 5.0)
    place(hippy, { x: 0.55, z: 0, y: Math.sin(Math.PI * e) * 0.12, rotY: hippyFace, rotZ: -0.18 * (1 - e) })
    hippy.torso.rotation.x = 0.25 - 0.15 * e
    hippy.armL.rotation.set(-0.8 * (1 - e), 0, -mix(0.16, 2.35, e))
    hippy.armR.rotation.set(-0.8 * (1 - e), 0, mix(0.16, 2.35, e))
    hippy.legL.rotation.x = -0.25 * (1 - e)
    hippy.legR.rotation.x = 0.25 * (1 - e)

    place(ukko, {
      x: mix(-0.62, 0.75, e),
      z: 0,
      y: mix(0, 0.14, e) + Math.sin(Math.PI * e) * 1.75,
      rotY: ukkoFace,
      rotX: (TAU + Math.PI / 2) * e,
    })
    ukko.torso.rotation.x = 0.2 * (1 - e)
    ukko.armL.rotation.set(-0.9, 0, -0.9)
    ukko.armR.rotation.set(-0.9, 0, 0.9)
    ukko.legL.rotation.x = Math.sin(Math.PI * e) * 0.8
    ukko.legR.rotation.x = -Math.sin(Math.PI * e) * 0.6
    dustBurst(effects, 5.05, t, [1.35, 0.12, 0], 1.0)
  } else if (t < 6.2) {
    const age = t - 5.15
    place(ukko, {
      x: 0.75,
      z: 0,
      y: 0.14 + Math.abs(Math.sin(age * 7)) * 0.05 * Math.max(0, 1 - age * 1.5),
      rotY: ukkoFace,
      rotX: Math.PI / 2 + Math.sin(age * 8) * 0.06,
    })
    ukko.armL.rotation.set(0, 0, -1.25)
    ukko.armR.rotation.set(0, 0, 1.25)
    ukko.legL.rotation.x = -0.18
    ukko.legR.rotation.x = 0.22
    ukko.head.rotation.x = -0.1

    place(hippy, { x: 0.55, z: 0, y: Math.abs(Math.sin(age * 5.5)) * 0.13, rotY: hippyFace })
    hippy.torso.rotation.x = -0.08
    hippy.torso.rotation.z = Math.sin(age * 5) * 0.08
    raiseArms(hippy, Math.min(1, age / 0.25))
    hippy.legL.rotation.x = Math.sin(age * 5) * 0.08
    hippy.legR.rotation.x = -Math.sin(age * 5) * 0.08
    hippy.head.rotation.y = Math.sin(age * 6) * 0.15
  } else if (t < 7.3) {
    const p = ease(t, 6.2, 7.15)
    place(ukko, {
      x: mix(0.75, -1.35, p),
      z: 0,
      y: Math.sin(Math.PI * p) * 0.22,
      rotY: ukkoFace,
      rotX: mix(Math.PI / 2, 0, p),
    })
    place(hippy, { x: mix(0.55, 1.35, p), z: 0, y: Math.abs(Math.sin(t * 12)) * 0.05 * (1 - p), rotY: hippyFace })
    ukko.torso.rotation.x = 0.25 * Math.sin(Math.PI * p)
    ukko.legL.rotation.x = Math.sin(t * 14) * (1 - p) * 0.5
    ukko.legR.rotation.x = -Math.sin(t * 14) * (1 - p) * 0.5
    ukko.armL.rotation.set(-0.5 * Math.sin(Math.PI * p), 0, mix(-1.25, -0.16, p))
    ukko.armR.rotation.set(-0.5 * Math.sin(Math.PI * p), 0, mix(1.25, 0.16, p))
    raiseArms(hippy, 1 - p)
    hippy.legL.rotation.x = Math.sin(t * 14) * (1 - p) * 0.5
    hippy.legR.rotation.x = -Math.sin(t * 14) * (1 - p) * 0.5
  } else if (t < 8.1) {
    if (t < 7.62) {
      const p = ease(t, 7.3, 7.58)
      place(ukko, { x: mix(-1.35, -0.32, p), z: 0, rotY: ukkoFace })
      place(hippy, { x: mix(1.35, 0.32, p), z: 0, rotY: hippyFace })
      for (const rig of [ukko, hippy]) {
        const stride = Math.sin(t * 17) * (1 - p) * 0.75
        rig.legL.rotation.x = stride
        rig.legR.rotation.x = -stride
        rig.torso.rotation.x = 0.3 * p
        rig.armL.rotation.set(-1.35 * p, 0, -0.16 - 0.18 * p)
        rig.armR.rotation.set(-1.35 * p, 0, 0.16 + 0.18 * p)
      }
    } else {
      const p = ease(t, 7.62, 8.1)
      const bounce = Math.sin(Math.PI * p) * 0.25
      place(ukko, { x: mix(-0.32, -1.25, p), z: 0, y: bounce, rotY: ukkoFace, rotZ: 0.2 * Math.sin(Math.PI * p) })
      place(hippy, { x: mix(0.32, 1.25, p), z: 0, y: bounce, rotY: hippyFace, rotZ: -0.2 * Math.sin(Math.PI * p) })
      for (const rig of [ukko, hippy]) {
        rig.armL.rotation.set(-0.4 * Math.sin(Math.PI * p), 0, -1.3)
        rig.armR.rotation.set(-0.4 * Math.sin(Math.PI * p), 0, 1.3)
        rig.legL.rotation.x = Math.sin(Math.PI * p) * 0.55
        rig.legR.rotation.x = -Math.sin(Math.PI * p) * 0.45
        rig.torso.rotation.x = -0.1 * Math.sin(Math.PI * p)
      }
      dustBurst(effects, 7.62, t, [0, 0.12, 0], 0.75)
    }
  } else if (t < 9.2) {
    const age = t - 8.1
    place(ukko, { x: -1.25, z: 0, rotY: ukkoFace, rotZ: Math.sin(age * 5.2) * 0.11 })
    place(hippy, { x: 1.25, z: 0, rotY: hippyFace, rotZ: Math.sin(age * 5.2 + 1.4) * 0.11 })
    for (const rig of [ukko, hippy]) {
      rig.torso.rotation.z = Math.sin(age * 4.4 + (rig === ukko ? 0 : 1.2)) * 0.16
      rig.head.rotation.z = Math.sin(age * 5 + (rig === ukko ? 0.4 : 1.8)) * 0.22
      rig.armL.rotation.set(0, 0, -0.68)
      rig.armR.rotation.set(0, 0, 0.68)
    }
  } else {
    const p = ease(t, 9.2, 10.0)
    place(ukko, { x: mix(-1.25, -2.6, p), z: 0, y: Math.abs(Math.sin(t * 9)) * 0.06, rotY: ukkoFace })
    place(hippy, { x: mix(1.25, 2.6, p), z: 0, y: Math.abs(Math.sin(t * 9 + 1)) * 0.06, rotY: hippyFace })
    raiseArms(ukko, p)
    raiseArms(hippy, p)
    const step = Math.sin(t * 12) * 0.35
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
  }
}

// --- Version 02: Sprinkler Scramble ----------------------------------------

const SPRINKLE_RADIUS = 2.5
const SPRINKLE_CENTER_Z = 0.2
const SPRINKLE_START_HIPPY = Math.PI / 2
const SPRINKLE_START_UKKO = SPRINKLE_START_HIPPY - 0.55

function orbitPoint(angle: number): { x: number; z: number } {
  return {
    x: Math.cos(angle) * SPRINKLE_RADIUS,
    z: SPRINKLE_CENTER_Z + Math.sin(angle) * SPRINKLE_RADIUS,
  }
}

const SPRINKLE_IMPACT_ANGLE = SPRINKLE_START_HIPPY + 5.0
const SPRINKLE_IMPACT = orbitPoint(SPRINKLE_IMPACT_ANGLE)
const SPRINKLE_OUT = { x: Math.cos(SPRINKLE_IMPACT_ANGLE), z: Math.sin(SPRINKLE_IMPACT_ANGLE) }
const SPRINKLE_TUMBLE = {
  uLying: {
    x: SPRINKLE_IMPACT.x + SPRINKLE_OUT.x * 0.7,
    z: SPRINKLE_IMPACT.z + SPRINKLE_OUT.z * 0.7,
  },
  hLying: {
    x: SPRINKLE_IMPACT.x - SPRINKLE_OUT.x * 0.35,
    z: SPRINKLE_IMPACT.z - SPRINKLE_OUT.z * 0.35,
  },
}

function applySprinkle(t: number, { ukko, hippy }: RigPair): void {
  resetRig(ukko)
  resetRig(hippy)
  hippy.can.visible = true

  if (t < 5.0) {
    const aH = SPRINKLE_START_HIPPY + t
    const gap = mix(0.55, 0.08, ease(t, 4.0, 4.8))
    const aU = aH - gap
    const h = orbitPoint(aH)
    const u = orbitPoint(aU)
    place(hippy, { x: h.x, z: h.z, y: Math.abs(Math.sin(t * 12)) * 0.07, rotY: -aH })
    place(ukko, { x: u.x, z: u.z, y: Math.abs(Math.sin(t * 12 + 1.2)) * 0.07, rotY: -aU })
    const run = t * 12
    hippy.legL.rotation.x = Math.sin(run) * 0.8
    hippy.legR.rotation.x = -Math.sin(run) * 0.8
    ukko.legL.rotation.x = Math.sin(run + 1) * 0.95
    ukko.legR.rotation.x = -Math.sin(run + 1) * 0.95
    hippy.armL.rotation.set(-Math.sin(run) * 0.7, 0, -0.16)
    hippy.armR.rotation.set(-0.55, 0, 0.35)
    hippy.torso.rotation.x = 0.22
    hippy.head.rotation.y = -0.25 + Math.sin(t * 3) * 0.12
    hippy.can.rotation.set(0.42 + Math.sin(t * 10) * 0.08, 0, -0.12)

    const reach = ease(t, 4.2, 4.9)
    ukko.torso.rotation.x = 0.28
    ukko.armL.rotation.set(-Math.sin(run + 1) * 0.8 * (1 - reach) - 1.35 * reach, 0, -0.2 - 0.1 * reach)
    ukko.armR.rotation.set(Math.sin(run + 1) * 0.8 * (1 - reach) - 1.35 * reach, 0, 0.2 + 0.1 * reach)
    ukko.head.rotation.y = Math.sin(t * 4) * 0.08
  } else if (t < 5.75) {
    const p = between(t, 5.0, 5.75)
    const e = smooth(p)
    const { uLying, hLying } = SPRINKLE_TUMBLE
    place(ukko, {
      x: mix(SPRINKLE_IMPACT.x, uLying.x, e),
      z: mix(SPRINKLE_IMPACT.z, uLying.z, e),
      y: mix(0, 0.14, e) + Math.sin(Math.PI * p) * 1.3,
      rotY: -SPRINKLE_IMPACT_ANGLE,
      rotX: e * (TAU + Math.PI / 2),
    })
    place(hippy, {
      x: mix(SPRINKLE_IMPACT.x, hLying.x, e),
      z: mix(SPRINKLE_IMPACT.z, hLying.z, e),
      y: mix(0, 0.14, e) + Math.sin(Math.PI * p) * 0.9,
      rotY: -SPRINKLE_IMPACT_ANGLE,
      rotX: -e * (TAU - Math.PI / 2),
    })
    for (const rig of [ukko, hippy]) {
      rig.armL.rotation.set(-0.8 * Math.sin(Math.PI * p), 0, -mix(0.16, 1.4, e))
      rig.armR.rotation.set(-0.8 * Math.sin(Math.PI * p), 0, mix(0.16, 1.4, e))
      rig.legL.rotation.x = Math.sin(Math.PI * p) * 0.8
      rig.legR.rotation.x = -Math.sin(Math.PI * p) * 0.65
      rig.torso.rotation.x = 0.15 * Math.sin(Math.PI * p)
    }
    hippy.can.rotation.set(0.5 + Math.PI * p, 0.4 * p, -0.2)
  } else if (t < 6.7) {
    const age = t - 5.75
    const { uLying, hLying } = SPRINKLE_TUMBLE
    place(ukko, {
      x: uLying.x,
      z: uLying.z,
      y: 0.14,
      rotY: -SPRINKLE_IMPACT_ANGLE,
      rotX: Math.PI / 2 + Math.sin(age * 6) * 0.05,
    })
    place(hippy, {
      x: hLying.x,
      z: hLying.z,
      y: 0.14,
      rotY: -SPRINKLE_IMPACT_ANGLE,
      rotX: Math.PI / 2 + Math.sin(age * 6 + 1) * 0.05,
    })
    for (const rig of [ukko, hippy]) {
      rig.armL.rotation.set(0, 0, -1.3)
      rig.armR.rotation.set(0, 0, 1.3)
      rig.legL.rotation.x = -0.2 + Math.sin(age * 5) * 0.06
      rig.legR.rotation.x = 0.24 - Math.sin(age * 5) * 0.06
      rig.head.rotation.z = Math.sin(age * 5.5) * 0.16
    }
  } else if (t < 8.2) {
    const p = ease(t, 6.7, 8.15)
    const up = ease(t, 6.7, 7.4)
    const { uLying, hLying } = SPRINKLE_TUMBLE
    const uEnd = orbitPoint(SPRINKLE_START_UKKO)
    const hEnd = orbitPoint(SPRINKLE_START_HIPPY)
    place(ukko, {
      x: mix(uLying.x, uEnd.x, p),
      z: mix(uLying.z, uEnd.z, p),
      y: mix(0.14, 0, up) + Math.abs(Math.sin(t * 11)) * 0.05 * up,
      rotY: mix(-SPRINKLE_IMPACT_ANGLE, -SPRINKLE_START_UKKO, p),
      rotX: mix(Math.PI / 2, 0, up),
    })
    place(hippy, {
      x: mix(hLying.x, hEnd.x, p),
      z: mix(hLying.z, hEnd.z, p),
      y: mix(0.14, 0, up) + Math.abs(Math.sin(t * 11 + 1)) * 0.05 * up,
      rotY: mix(-SPRINKLE_IMPACT_ANGLE, -SPRINKLE_START_HIPPY, p),
      rotX: mix(Math.PI / 2, 0, up),
    })
    const run = t * 11
    for (const rig of [ukko, hippy]) {
      rig.legL.rotation.x = Math.sin(run) * 0.72 * up
      rig.legR.rotation.x = -Math.sin(run) * 0.72 * up
      rig.torso.rotation.x = 0.2 * up * p
      rig.armL.rotation.set(-Math.sin(run) * 0.55 * up, 0, -mix(0.16, 1.0, 1 - up))
      rig.armR.rotation.set(Math.sin(run) * 0.55 * up, 0, mix(0.16, 1.0, 1 - up))
    }
    hippy.armR.rotation.set(-0.55, 0, 0.35)
    hippy.head.rotation.y = -0.2
    hippy.can.rotation.set(0.3 + Math.sin(t * 8) * 0.05, 0, -0.12)
  } else {
    const h = orbitPoint(SPRINKLE_START_HIPPY)
    const u = orbitPoint(SPRINKLE_START_UKKO)
    if (t < 8.35) {
      place(hippy, { x: h.x, z: h.z, y: Math.abs(Math.sin(t * 6)) * 0.03, rotY: -SPRINKLE_START_HIPPY })
      place(ukko, { x: u.x, z: u.z, y: Math.abs(Math.sin(t * 6 + 1)) * 0.03, rotY: -SPRINKLE_START_UKKO })
      hippy.torso.rotation.x = 0.12
      ukko.torso.rotation.x = 0.12
      hippy.armR.rotation.set(-0.55, 0, 0.35)
      hippy.can.rotation.set(0.25, 0, -0.12)
      ukko.armL.rotation.set(-0.3, 0, -0.4)
      ukko.armR.rotation.set(-0.3, 0, 0.4)
    } else {
      const rotH = Math.atan2(u.x - h.x, u.z - h.z)
      const rotU = Math.atan2(h.x - u.x, h.z - u.z)
      const q = ease(t, 8.35, 8.55)
      place(hippy, { x: h.x, z: h.z, rotY: rotH })
      place(ukko, { x: u.x, z: u.z, rotY: rotU })
      hippy.torso.rotation.x = 0.18 * q
      hippy.armR.rotation.set(-1.15 * q, 0, 0.12)
      hippy.armL.rotation.set(-0.6 * q, 0, -0.3)
      hippy.can.rotation.set(0.12 * q, 0, -0.1)
      hippy.head.rotation.x = 0.06 * q
      ukko.torso.rotation.x = 0.16 * q
      ukko.head.rotation.x = -0.08 * q
      ukko.armL.rotation.set(-1.35 * q, 0, -0.65 * q)
      ukko.armR.rotation.set(-1.35 * q, 0, 0.65 * q)
      ukko.legL.rotation.x = -0.18 * q
      ukko.legR.rotation.x = 0.2 * q
    }
  }
}

function updateSprinkleWater(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  const drops = effects.droplets
  hippy.root.updateMatrixWorld(true)
  ukko.root.updateMatrixWorld(true)
  const canWorld = new THREE.Vector3()
  hippy.canMouth.getWorldPosition(canWorld)

  if (t < 5.0) {
    const count = Math.min(12, drops.length)
    for (let i = 0; i < count; i += 1) {
      const phase = (t * 1.7 + i / count) % 1
      const mesh = drops[i]
      mesh.position.set(
        canWorld.x + Math.sin(i * 2.7 + t * 0.5) * 0.16 * phase,
        canWorld.y - phase * phase * 0.9 + 0.04,
        canWorld.z + Math.cos(i * 1.9 + t * 0.7) * 0.16 * phase,
      )
      mesh.scale.setScalar(0.045 + 0.035 * (1 - phase))
      mesh.visible = true
    }
  } else if (t <= 6.0) {
    const p = t - 5.0
    const impact = SPRINKLE_IMPACT
    drops.forEach((mesh, i) => {
      const angle = (i / drops.length) * TAU + 0.2
      const speed = mix(1.2, 2.6, (i % 5) / 4)
      const y = 0.6 + (1.6 + (i % 3) * 0.45) * p - 2.8 * p * p
      if (y <= 0.04) {
        mesh.visible = false
        return
      }
      mesh.position.set(impact.x + Math.cos(angle) * speed * p, y, impact.z + Math.sin(angle) * speed * p)
      mesh.scale.setScalar(0.055)
      mesh.visible = true
    })
  } else if (t >= 8.35) {
    const ukkoHead = new THREE.Vector3()
    ukko.head.getWorldPosition(ukkoHead)
    const direction = ukkoHead.sub(canWorld)
    const distance = direction.length()
    direction.normalize()
    const side = new THREE.Vector3(-direction.z, 0, direction.x)
    drops.forEach((mesh, i) => {
      const phase = ((t - 8.35) * 2.4 + i / drops.length) % 1
      if (phase > 0.95) {
        mesh.visible = false
        return
      }
      const lateral = Math.sin(i * 13.7) * 0.14 * phase
      mesh.position.set(
        canWorld.x + direction.x * distance * phase * 0.85 + side.x * lateral,
        canWorld.y + direction.y * distance * phase * 0.85 + Math.sin(Math.PI * phase) * 0.24,
        canWorld.z + direction.z * distance * phase * 0.85 + side.z * lateral,
      )
      mesh.scale.setScalar(0.048 + 0.02 * (1 - phase))
      mesh.visible = true
    })
  }
}

// --- Version 03: Big Tree Grudge ------------------------------------------

function updateGrudgeConfetti(t: number, effects: SpectacleEffects): void {
  const positions = effects.confettiPositions
  const count = positions.length / 3
  for (let i = 0; i < count; i += 1) {
    const fx = Math.abs((Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1)
    const fz = Math.abs((Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1)
    const fs = Math.abs((Math.sin(i * 4.77 + 0.3) * 24634.6345) % 1)
    const cycle = (t * (0.16 + fs * 0.22) + fx) % 1
    const baseX = (fx - 0.5) * 11
    const baseZ = (fz - 0.5) * 8 - 0.8
    const rise = Math.sin(Math.PI * between(t, 4.2, 6.5)) * 0.8
    positions[i * 3] = baseX + Math.sin(t * 1.6 + i * 1.3) * (0.35 + rise)
    positions[i * 3 + 1] = 0.25 + (1 - cycle) * (5.4 + rise * 1.6)
    positions[i * 3 + 2] = baseZ + Math.cos(t * 1.25 + i * 1.7) * (0.3 + rise * 0.6)
  }
  effects.confetti.geometry.getAttribute('position').needsUpdate = true
}

function applyGrudge(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2
  const walk = (rig: WrestlerRig, phase: number, amp: number): void => {
    rig.legL.rotation.x = Math.sin(phase) * amp
    rig.legR.rotation.x = -Math.sin(phase) * amp
    rig.armL.rotation.x = -0.55
    rig.armR.rotation.x = -0.55
    rig.armL.rotation.z = -0.5
    rig.armR.rotation.z = 0.5
  }

  if (t < 2.2) {
    const p = smooth(t / 2.2)
    place(ukko, { x: mix(-4.3, -0.78, p), z: 0, y: Math.abs(Math.sin(t * 5.2)) * 0.04, rotY: ukkoFace })
    place(hippy, { x: mix(4.3, 0.78, p), z: 0, y: Math.abs(Math.sin(t * 5.2 + 1)) * 0.04, rotY: hippyFace })
    walk(ukko, t * 5.2, 0.46)
    walk(hippy, t * 5.2 + 1, 0.46)
    ukko.torso.rotation.x = 0.06
    hippy.torso.rotation.x = 0.06
    ukko.head.rotation.y = Math.sin(t * 2.2) * 0.08
    hippy.head.rotation.y = Math.sin(t * 2.2 + 1) * 0.08
  } else if (t < 3.2) {
    const sway = Math.sin((t - 2.2) * 4) * 0.035
    place(ukko, { x: -0.78 - sway, z: 0, rotY: ukkoFace })
    place(hippy, { x: 0.78 + sway, z: 0, rotY: hippyFace })
    const lock = ease(t, 2.8, 3.2)
    ukko.torso.rotation.x = 0.17
    hippy.torso.rotation.x = 0.17
    ukko.head.rotation.x = 0.07
    hippy.head.rotation.x = 0.07
    for (const rig of [ukko, hippy]) {
      rig.armL.rotation.set(-1.2 * lock, 0, -0.16 - 0.18 * lock)
      rig.armR.rotation.set(-1.2 * lock, 0, 0.16 + 0.18 * lock)
      rig.legL.rotation.x = -0.12
      rig.legR.rotation.x = 0.12
    }
  } else if (t < 4.2) {
    const q = between(t, 3.2, 4.2)
    const spin = 3 * Math.PI * smooth(q)
    const radius = mix(0.78, 0.55, q)
    const uAng = Math.PI + spin
    const hAng = spin
    const ux = Math.cos(uAng) * radius
    const uz = Math.sin(uAng) * radius
    const hx = Math.cos(hAng) * radius
    const hz = Math.sin(hAng) * radius
    place(ukko, { x: ux, z: uz, rotY: Math.atan2(hx - ux, hz - uz) })
    place(hippy, { x: hx, z: hz, rotY: Math.atan2(ux - hx, uz - hz) })
    const shuffle = Math.sin(t * 18) * 0.32
    for (const rig of [ukko, hippy]) {
      rig.torso.rotation.x = 0.2
      rig.armL.rotation.set(-1.22, 0, -0.34)
      rig.armR.rotation.set(-1.22, 0, 0.34)
      rig.legL.rotation.x = shuffle
      rig.legR.rotation.x = -shuffle
      rig.head.rotation.x = 0.06
    }
  } else if (t < 6.5) {
    const q = between(t, 4.2, 6.5)
    const e = smooth(q)
    place(ukko, {
      x: -0.55,
      z: 0,
      y: -0.08 * Math.sin(Math.PI * e),
      rotY: ukkoFace,
    })
    ukko.torso.rotation.x = 0.22 - 0.42 * e
    ukko.armL.rotation.set(-1.2 * (1 - e) + 0.35 * e, 0, -0.16 - 1.85 * e)
    ukko.armR.rotation.set(-1.2 * (1 - e) + 0.35 * e, 0, 0.16 + 1.85 * e)
    ukko.legL.rotation.x = -0.22 * Math.sin(Math.PI * e)
    ukko.legR.rotation.x = 0.22 * Math.sin(Math.PI * e)
    ukko.head.rotation.x = -0.1 * e

    place(hippy, {
      x: mix(0.55, -1.9, e),
      z: 0,
      y: Math.sin(Math.PI * q) * 2.8 + mix(0, 0.14, e),
      rotY: hippyFace,
      rotX: e * (TAU + Math.PI / 2),
    })
    hippy.torso.rotation.x = 0.15 * Math.sin(Math.PI * q)
    hippy.armL.rotation.set(-0.4 * Math.sin(Math.PI * q), 0, -mix(0.16, 1.5, e))
    hippy.armR.rotation.set(-0.4 * Math.sin(Math.PI * q), 0, mix(0.16, 1.5, e))
    hippy.legL.rotation.x = Math.sin(Math.PI * q) * 0.8
    hippy.legR.rotation.x = -Math.sin(Math.PI * q) * 0.65
  } else if (t < 7.6) {
    const age = t - 6.5
    const pose = ease(t, 6.5, 7.0)
    place(hippy, {
      x: -1.9,
      z: 0,
      y: 0.14 + Math.abs(Math.sin(age * 7)) * 0.04 * Math.max(0, 1 - age * 1.6),
      rotY: hippyFace,
      rotX: Math.PI / 2 + Math.sin(age * 7) * 0.05,
    })
    hippy.armL.rotation.set(0, 0, -1.25)
    hippy.armR.rotation.set(0, 0, 1.25)
    hippy.legL.rotation.x = -0.18
    hippy.legR.rotation.x = 0.22
    hippy.head.rotation.x = -0.08
    place(ukko, { x: mix(-0.55, 0, pose), z: 0, rotY: mix(ukkoFace, 0, pose) })
    ukko.torso.rotation.x = -0.06 * pose
    ukko.armL.rotation.set(-0.35 * pose, 0, -mix(0.16, 1.7, pose))
    ukko.armR.rotation.set(-0.35 * pose, 0, mix(0.16, 1.7, pose))
    ukko.legL.rotation.x = -0.18 * pose
    ukko.legR.rotation.x = 0.18 * pose
    ukko.head.rotation.x = -0.06 * pose
    dustBurst(effects, 6.5, t, [-1.9, 0.12, 0], 1.15)
    shockwaveBurst(effects, 6.5, t, [-1.9, 0.05, 0])
  } else if (t < 9.3) {
    const p = ease(t, 7.6, 9.1)
    const up = ease(t, 7.6, 8.8)
    const turnUkko = ease(t, 7.6, 8.2)
    place(hippy, {
      x: mix(-1.9, -1.15, p),
      z: 0,
      y: mix(0.14, 0, up) + Math.abs(Math.sin(t * 9)) * 0.04 * up,
      rotY: mix(hippyFace, ukkoFace, p),
      rotX: mix(TAU + Math.PI / 2, TAU, up),
    })
    hippy.armL.rotation.set(0, 0, -mix(1.25, 0.16, up))
    hippy.armR.rotation.set(0, 0, mix(1.25, 0.16, up))
    hippy.legL.rotation.x = Math.sin(t * 9) * 0.5 * up
    hippy.legR.rotation.x = -Math.sin(t * 9) * 0.5 * up
    hippy.torso.rotation.x = 0.22 * up * p
    place(ukko, { x: 0, z: 0, rotY: mix(0, -ukkoFace, turnUkko) })
    raiseArms(ukko, 1 - ease(t, 7.6, 8.1))
    ukko.torso.rotation.x = 0.06 * turnUkko
  } else if (t < 10.6) {
    if (t < 10.15) {
      const p = ease(t, 9.3, 10.0)
      place(ukko, { x: mix(0, -0.05, p), z: 0, rotY: -ukkoFace })
      place(hippy, { x: mix(-1.15, -0.95, p), z: 0, rotY: ukkoFace })
      for (const rig of [ukko, hippy]) {
        const stride = Math.sin(t * 11) * (1 - p) * 0.45
        rig.legL.rotation.x = stride
        rig.legR.rotation.x = -stride
        rig.torso.rotation.x = 0.12 * p
        rig.armL.rotation.set(-1.15 * p, 0, -0.32 * p - 0.16 * (1 - p))
        rig.armR.rotation.set(-1.15 * p, 0, 0.32 * p + 0.16 * (1 - p))
        rig.head.rotation.x = 0.05 * p
      }
    } else {
      const q = ease(t, 10.15, 10.55)
      place(ukko, { x: -0.05, z: 0, y: Math.abs(Math.sin(t * 6)) * 0.07 * q, rotY: mix(-ukkoFace, 0, q) })
      place(hippy, { x: -0.95, z: 0, y: Math.abs(Math.sin(t * 6 + 1)) * 0.07 * q, rotY: mix(ukkoFace, 0, q) })
      for (const rig of [ukko, hippy]) {
        rig.armL.rotation.set(-1.15 * (1 - q), 0, -mix(0.16, 2.35, q))
        rig.armR.rotation.set(-1.15 * (1 - q), 0, mix(0.16, 2.35, q))
        rig.torso.rotation.x = -0.05 * q
        rig.head.rotation.x = -0.04 * q
      }
    }
  } else if (t < 12.5) {
    const p = smooth(between(t, 10.6, 12.4))
    const turnOut = ease(t, 10.6, 11.0)
    const turnCenter = ease(t, 12.1, 12.5)
    const uRot = mix(mix(0, -ukkoFace, turnOut), ukkoFace, turnCenter)
    const hRot = mix(mix(0, ukkoFace, turnOut), -ukkoFace, turnCenter)
    const bounce = Math.abs(Math.sin(t * 10)) * 0.06 * (1 - turnCenter)
    place(ukko, { x: mix(-0.05, -4.3, p), z: 0, y: bounce, rotY: uRot })
    place(hippy, { x: mix(-0.95, 4.3, p), z: 0, y: Math.abs(Math.sin(t * 10 + 1)) * 0.06 * (1 - turnCenter), rotY: hRot })
    const stride = Math.sin(t * 11) * (1 - turnCenter) * 0.65
    for (const rig of [ukko, hippy]) {
      rig.legL.rotation.x = stride
      rig.legR.rotation.x = -stride
      raiseArms(rig, 1 - ease(t, 10.6, 11.0))
      rig.torso.rotation.x = 0.05 * (1 - turnCenter)
    }
  } else {
    const bob = Math.abs(Math.sin(t * 5)) * 0.025
    place(ukko, { x: -4.3, z: 0, y: bob, rotY: ukkoFace })
    place(hippy, { x: 4.3, z: 0, y: bob, rotY: hippyFace })
    ukko.torso.rotation.x = 0.02
    hippy.torso.rotation.x = 0.02
  }

  effects.confetti.visible = true
  updateGrudgeConfetti(t, effects)
}

// --- Version 04: Forgotten Moves -------------------------------------------

function applyForgotten(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2
  const lyingHippy = (y: number, rotX: number, headZ = 0): void => {
    place(hippy, { x: -0.35, z: 0, y, rotY: hippyFace, rotX })
    hippy.armL.rotation.set(0, 0, -1.25)
    hippy.armR.rotation.set(0, 0, 1.25)
    hippy.legL.rotation.x = -0.18
    hippy.legR.rotation.x = 0.22
    hippy.head.rotation.x = -0.1
    hippy.head.rotation.z = headZ
  }

  if (t < 2.0) {
    const p = smooth(t / 2.0)
    place(ukko, { x: mix(-3.2, -1.5, p), z: 0, y: Math.abs(Math.sin(t * 8)) * 0.07, rotY: ukkoFace })
    place(hippy, { x: mix(3.2, 1.5, p), z: 0, y: Math.abs(Math.sin(t * 8 + 1)) * 0.07, rotY: hippyFace })
    ukko.armL.rotation.set(0, 0, -2.1 + Math.sin(t * 11) * 0.28)
    hippy.armR.rotation.set(0, 0, 2.1 + Math.sin(t * 11 + 1) * 0.28)
    const step = Math.sin(t * 10) * 0.4
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
  } else if (t < 3.2) {
    const p = ease(t, 2.0, 3.0)
    const x = mix(1.5, 0.62, p)
    place(ukko, { x: -x, z: 0, y: Math.abs(Math.sin(t * 14)) * 0.05 * (1 - p), rotY: ukkoFace })
    place(hippy, { x, z: 0, y: Math.abs(Math.sin(t * 14 + 1)) * 0.05 * (1 - p), rotY: hippyFace })
    for (const rig of [ukko, hippy]) {
      const stride = Math.sin(t * 15) * (1 - p) * 0.7
      rig.legL.rotation.x = stride
      rig.legR.rotation.x = -stride
      rig.torso.rotation.x = 0.16 * p
      rig.armL.rotation.set(-1.28 * p, 0, -0.16 - 0.18 * p)
      rig.armR.rotation.set(-1.28 * p, 0, 0.16 + 0.18 * p)
      rig.head.rotation.x = 0.04 * p
    }
  } else if (t < 4.2) {
    const tug = Math.sin((t - 3.2) * 14) * 0.03
    const grab = ease(t, 3.5, 4.0)
    place(ukko, { x: -0.62 + tug, z: 0, rotY: ukkoFace })
    place(hippy, { x: 0.62 - tug, z: 0, rotY: hippyFace })
    ukko.torso.rotation.x = 0.22 + 0.28 * grab
    ukko.armL.rotation.set(-1.25 - 0.2 * grab, 0, -0.34 + 0.1 * grab)
    ukko.armR.rotation.set(-1.25 - 0.2 * grab, 0, 0.34 - 0.1 * grab)
    hippy.torso.rotation.x = 0.22 + 0.33 * grab
    hippy.head.rotation.x = 0.05 + 0.2 * grab
    hippy.armL.rotation.set(-1.25 * (1 - grab), 0, -0.34 - 0.3 * grab)
    hippy.armR.rotation.set(-1.25 * (1 - grab), 0, 0.34 + 0.3 * grab)
    ukko.legL.rotation.x = -0.2 * grab
    ukko.legR.rotation.x = 0.2 * grab
    hippy.legL.rotation.x = 0.2 * grab
    hippy.legR.rotation.x = -0.2 * grab
  } else if (t < 5.0) {
    const e = ease(t, 4.2, 4.9)
    place(hippy, {
      x: mix(0.62, 0.25, e),
      z: 0,
      y: mix(0, 2.3, e) + Math.sin(Math.PI * e) * 0.35,
      rotY: hippyFace,
      rotX: e * Math.PI,
    })
    hippy.torso.rotation.x = 0.55 * (1 - e)
    hippy.head.rotation.x = mix(0.25, 0.1, e)
    hippy.armL.rotation.set(0, 0, -mix(0.64, 2.5, e))
    hippy.armR.rotation.set(0, 0, mix(0.64, 2.5, e))
    hippy.legL.rotation.x = mix(0.2, 0.3, e)
    hippy.legR.rotation.x = mix(-0.2, 0.3, e)
    place(ukko, { x: mix(-0.62, -0.45, e), z: 0, y: Math.sin(Math.PI * e) * 0.08, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.5, -0.1, e)
    ukko.armL.rotation.set(mix(-1.45, -1.3, e), 0, mix(-0.24, -0.2, e))
    ukko.armR.rotation.set(mix(-1.45, -1.3, e), 0, mix(0.24, 0.2, e))
    ukko.legL.rotation.x = 0.25
    ukko.legR.rotation.x = -0.25
    ukko.head.rotation.x = mix(0.04, -0.12, e)
  } else if (t < 5.6) {
    const age = t - 5.0
    const sway = Math.sin(age * 7) * 0.05
    const kick = Math.sin(age * 9) * 0.35 * (1 - age / 0.6)
    place(hippy, { x: 0.25 + sway, z: 0, y: 2.3 - Math.abs(sway) * 0.2, rotY: hippyFace + sway, rotX: Math.PI })
    hippy.armL.rotation.set(0, 0, -2.5)
    hippy.armR.rotation.set(0, 0, 2.5)
    hippy.legL.rotation.x = 0.3 + kick
    hippy.legR.rotation.x = 0.3 - kick
    hippy.head.rotation.x = 0.1
    place(ukko, { x: -0.45, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = -0.1 + Math.sin(age * 7) * 0.03
    ukko.armL.rotation.set(-1.3, 0, -0.2)
    ukko.armR.rotation.set(-1.3, 0, 0.2)
    ukko.legL.rotation.x = 0.25
    ukko.legR.rotation.x = -0.25
    ukko.head.rotation.x = -0.12
  } else if (t < 6.2) {
    const q = between(t, 5.6, 6.15)
    const e = q * q
    place(hippy, {
      x: mix(0.25, -0.35, e),
      z: 0,
      y: mix(2.3, 0.14, e),
      rotY: hippyFace,
      rotX: Math.PI + (Math.PI / 2) * e,
    })
    hippy.armL.rotation.set(0, 0, -mix(2.5, 1.25, e))
    hippy.armR.rotation.set(0, 0, mix(2.5, 1.25, e))
    hippy.legL.rotation.x = mix(0.3, -0.18, e)
    hippy.legR.rotation.x = mix(0.3, 0.22, e)
    hippy.head.rotation.x = 0.1 - 0.2 * e
    place(ukko, { x: mix(-0.45, -0.95, e), z: 0, y: mix(0, -0.12, e), rotY: ukkoFace })
    ukko.torso.rotation.x = mix(-0.12, 0.35, e)
    ukko.armL.rotation.set(mix(-1.3, -0.6, e), 0, -0.25)
    ukko.armR.rotation.set(mix(-1.3, -0.6, e), 0, 0.25)
    ukko.legL.rotation.x = mix(0.25, 0.5, e)
    ukko.legR.rotation.x = mix(-0.25, -0.5, e)
    ukko.head.rotation.x = mix(-0.12, 0.1, e)
  } else if (t < 7.2) {
    const rise = ease(t, 6.25, 6.9)
    place(ukko, { x: -0.95, z: 0, y: mix(-0.12, 0, rise), rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.35, 0.05, rise)
    raiseArms(ukko, ease(t, 6.6, 6.95))
    ukko.legL.rotation.x = mix(0.5, -0.2, rise)
    ukko.legR.rotation.x = mix(-0.5, 0.2, rise)
    ukko.head.rotation.x = mix(0.1, -0.1, rise)
    const age = t - 6.2
    const bounce = Math.abs(Math.sin(age * 7)) * 0.04 * Math.max(0, 1 - age * 1.5)
    lyingHippy(0.14 + bounce, Math.PI * 1.5 + Math.sin(age * 8) * 0.06)
    dustBurst(effects, 6.15, t, [-0.35, 0.12, 0], 1.0, 0.9)
  } else if (t < 8.2) {
    const p = ease(t, 7.2, 8.15)
    const stride = Math.sin(t * 14) * 0.6
    place(ukko, { x: mix(-0.95, 3.05, p), z: -0.95 * Math.sin(Math.PI * p), y: Math.abs(Math.sin(t * 14)) * 0.05, rotY: ukkoFace })
    ukko.legL.rotation.x = stride
    ukko.legR.rotation.x = -stride
    ukko.armL.rotation.set(-0.5, 0, -0.4)
    ukko.armR.rotation.set(-0.5, 0, 0.4)
    ukko.torso.rotation.x = 0.08
    lyingHippy(0.14, Math.PI * 1.5, Math.sin(t * 2.5) * 0.1)
  } else if (t < 9.3) {
    const p = ease(t, 8.2, 9.25)
    place(ukko, { x: mix(3.05, 2.95, p), z: 0, y: 1.62 * p, rotY: ukkoFace })
    ukko.legL.rotation.x = Math.sin(t * 13) * 0.6 * (1 - p)
    ukko.legR.rotation.x = -Math.sin(t * 13) * 0.6 * (1 - p)
    ukko.armL.rotation.set(-1.9 * (1 - 0.4 * p), 0, -0.25)
    ukko.armR.rotation.set(-1.9 * (1 - 0.4 * p), 0, 0.25)
    ukko.torso.rotation.x = 0.15
    ukko.head.rotation.x = -0.15 * p
    lyingHippy(0.14, Math.PI * 1.5, Math.sin(t * 2.5) * 0.1)
  } else if (t < 9.8) {
    const age = t - 9.3
    place(ukko, { x: 2.95, z: 0, y: 1.62 + Math.sin(age * 9) * 0.02, rotY: ukkoFace })
    ukko.torso.rotation.x = -0.08
    ukko.armR.rotation.set(0, 0, 2.42)
    ukko.armL.rotation.set(-0.4, 0, -0.7)
    ukko.head.rotation.x = -0.2
    ukko.legL.rotation.x = -0.15
    ukko.legR.rotation.x = 0.15
    lyingHippy(0.14, Math.PI * 1.5, Math.sin(t * 2.5) * 0.1)
  } else if (t < 10.4) {
    const q = between(t, 9.8, 10.4)
    place(ukko, {
      x: mix(2.95, -0.65, q),
      z: mix(0, -0.5, q),
      y: mix(1.62, 0.14, q) + Math.sin(Math.PI * q) * 1.3,
      rotY: ukkoFace,
      rotX: q * (Math.PI / 2),
    })
    ukko.torso.rotation.x = 0.2
    ukko.armR.rotation.set(-2.0, 0, 0.5)
    ukko.armL.rotation.set(0.3, 0, -0.9)
    ukko.legL.rotation.x = 0.35
    ukko.legR.rotation.x = -0.35
    lyingHippy(0.14, Math.PI * 1.5, Math.sin(t * 2.5) * 0.1)
  } else if (t < 11.5) {
    dustBurst(effects, 10.4, t, [-0.5, 0.12, -0.4], 0.9)
    const age = t - 10.4
    const bounce = Math.abs(Math.sin(age * 7)) * 0.03 * Math.max(0, 1 - age * 2)
    place(ukko, { x: -0.65, z: -0.5, y: 0.14 + bounce, rotY: ukkoFace, rotX: Math.PI / 2 + Math.sin(age * 8) * 0.05 })
    ukko.torso.rotation.x = 0.15
    ukko.armL.rotation.set(-0.4, 0, -1.3)
    ukko.armR.rotation.set(-1.4, 0, 0.5)
    ukko.legL.rotation.x = -0.18
    ukko.legR.rotation.x = 0.22
    ukko.head.rotation.x = -0.1
    const up = ease(t, 10.7, 11.45)
    const stride = Math.sin(t * 14) * up * 0.5
    place(hippy, { x: mix(-0.35, 2.7, up), z: 0, y: Math.abs(Math.sin(t * 12)) * 0.05 * up, rotY: hippyFace, rotX: mix(Math.PI * 1.5, Math.PI * 2, up) })
    hippy.armL.rotation.set(0, 0, -mix(1.25, 0.16, up))
    hippy.armR.rotation.set(0, 0, mix(1.25, 0.16, up))
    hippy.legL.rotation.x = stride
    hippy.legR.rotation.x = -stride
    hippy.torso.rotation.x = 0.2 * up
    hippy.head.rotation.x = -0.1 * (1 - up)
  } else if (t < 12.6) {
    const age = t - 11.5
    const wiggle = Math.sin(age * 10)
    place(hippy, { x: 2.7 + wiggle * 0.12, z: 0, y: Math.abs(Math.sin(age * 12)) * 0.05, rotY: hippyFace, rotZ: wiggle * 0.1 })
    hippy.torso.rotation.x = 0.05
    hippy.armL.rotation.set(-1.5 - wiggle * 0.25, 0, -0.5)
    hippy.armR.rotation.set(-1.5 + wiggle * 0.25, 0, 0.5)
    hippy.legL.rotation.x = 0.2 * wiggle
    hippy.legR.rotation.x = -0.2 * wiggle
    hippy.head.rotation.z = wiggle * 0.15
    hippy.head.rotation.y = Math.sin(age * 8) * 0.2
    const up = ease(t, 11.6, 12.35)
    const bend = ease(t, 12.15, 12.55)
    place(ukko, { x: mix(-0.65, -0.25, up), z: mix(-0.5, 0, up), y: mix(0.14, 0, up), rotY: ukkoFace, rotX: mix(Math.PI / 2, 0, up) })
    ukko.torso.rotation.x = 0.15 * (1 - up) + 0.8 * bend
    ukko.armL.rotation.set(mix(-0.4, -0.5, up), 0, mix(-1.3, -0.16, up))
    ukko.armR.rotation.set(mix(-1.4, -0.5, up), 0, mix(0.5, 0.16, up))
    ukko.legL.rotation.x = mix(-0.18, 0.15, up)
    ukko.legR.rotation.x = mix(0.22, -0.15, up)
    ukko.head.rotation.x = -0.1 * (1 - up) + 0.45 * bend
  } else if (t < 13.1) {
    const p = between(t, 12.6, 13.05)
    const leap = ease(t, 12.85, 13.05)
    const run = Math.sin(t * 16) * 0.7 * (1 - leap)
    place(hippy, { x: mix(2.7, 2.35, p), z: 0, y: Math.sin(Math.PI * between(t, 12.85, 13.1)) * 0.55 - 0.52 * leap, rotY: hippyFace })
    hippy.torso.rotation.x = 0.2
    hippy.armL.rotation.set(mix(-1.25, -0.4, p) - 0.2 * leap, 0, -0.5)
    hippy.armR.rotation.set(mix(-1.25, -0.4, p) - 0.2 * leap, 0, 0.5)
    hippy.legL.rotation.x = mix(run, -1.25, leap)
    hippy.legR.rotation.x = mix(-run, -1.7, leap)
    place(ukko, { x: -0.25, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = 0.95 + Math.sin(t * 8) * 0.03
    ukko.head.rotation.x = 0.45
    ukko.armL.rotation.set(-0.5, 0, -0.16)
    ukko.armR.rotation.set(-0.5, 0, 0.16)
    ukko.legL.rotation.x = 0.15
    ukko.legR.rotation.x = -0.15
  } else if (t < 14.0) {
    const fall = ease(t, 13.1, 13.35)
    place(ukko, { x: mix(-0.25, -0.45, fall), z: 0, y: mix(0, 0.14, fall), rotY: ukkoFace, rotX: fall * (Math.PI / 2) })
    ukko.torso.rotation.x = mix(0.95, 0.15, fall)
    ukko.head.rotation.x = mix(0.45, -0.1, fall)
    ukko.armL.rotation.set(mix(-0.5, -0.4, fall), 0, mix(-0.16, -1.25, fall))
    ukko.armR.rotation.set(mix(-0.5, -0.4, fall), 0, mix(0.16, 1.25, fall))
    ukko.legL.rotation.x = mix(0.15, -0.18, fall)
    ukko.legR.rotation.x = mix(-0.15, 0.22, fall)
    const age = t - 13.1
    const bounce = Math.abs(Math.sin(age * 9)) * 0.04 * Math.max(0, 1 - age * 2)
    const flex = ease(t, 13.35, 13.7)
    place(hippy, { x: 2.35, z: 0, y: -0.52 + bounce, rotY: hippyFace })
    hippy.torso.rotation.x = 0.1
    hippy.armL.rotation.set(mix(-0.6, -0.2, flex), 0, -mix(0.5, 2.2, flex))
    hippy.armR.rotation.set(mix(-0.6, -0.2, flex), 0, mix(0.5, 2.2, flex))
    hippy.legL.rotation.x = -1.25
    hippy.legR.rotation.x = -1.7
    hippy.head.rotation.x = -0.05
    dustBurst(effects, 13.1, t, [0.9, 0.12, 0], 0.8)
  } else if (t < 15.4) {
    const upU = ease(t, 14.0, 14.6)
    const walkU = ease(t, 14.6, 15.35)
    const strideU = Math.sin(t * 14) * Math.sin(Math.PI * walkU) * 0.55
    place(ukko, {
      x: mix(-0.55, -0.15, walkU),
      z: 0,
      y: mix(0.14, 0, upU) + Math.abs(Math.sin(t * 13)) * 0.04 * Math.sin(Math.PI * walkU),
      rotY: ukkoFace,
      rotX: (Math.PI / 2) * (1 - upU),
    })
    ukko.torso.rotation.x = 0.15 * (1 - upU) + 0.08 * Math.sin(Math.PI * walkU)
    ukko.armL.rotation.set(mix(-0.4, -0.5, walkU), 0, -mix(1.25, 0.16, upU))
    ukko.armR.rotation.set(mix(-0.4, -0.5, walkU), 0, mix(1.25, 0.16, upU))
    ukko.legL.rotation.x = mix(-0.18, 0, upU) + strideU
    ukko.legR.rotation.x = mix(0.22, 0, upU) - strideU
    ukko.head.rotation.x = -0.1 * (1 - upU)

    const upH = ease(t, 14.0, 14.55)
    const walkH = ease(t, 14.55, 15.35)
    const strideH = Math.sin(t * 14) * Math.sin(Math.PI * walkH) * 0.65
    place(hippy, {
      x: 2.2 - 1.75 * walkH,
      z: 0,
      y: mix(-0.52, 0, upH) + Math.abs(Math.sin(t * 13 + 1)) * 0.04 * Math.sin(Math.PI * walkH),
      rotY: hippyFace,
    })
    hippy.torso.rotation.x = 0.1 * (1 - upH) + 0.08 * Math.sin(Math.PI * walkH)
    hippy.armL.rotation.set(-0.5 * Math.sin(Math.PI * walkH), 0, -mix(2.2, 0.16, upH))
    hippy.armR.rotation.set(-0.5 * Math.sin(Math.PI * walkH), 0, mix(2.2, 0.16, upH))
    hippy.legL.rotation.x = mix(-1.25, 0, upH) + strideH
    hippy.legR.rotation.x = mix(-1.7, 0, upH) - strideH
    hippy.head.rotation.x = -0.05 * (1 - upH)
  } else if (t < 16.0) {
    const hook = ease(t, 15.4, 15.65)
    const q = between(t, 15.65, 16.0)
    const e = smooth(q)
    place(ukko, { x: mix(-0.15, 0.1, e), z: 0, y: -0.55 * e, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.1 + 0.15 * hook, -0.15, e)
    ukko.armR.rotation.set(mix(-0.5, -1.5, hook) + 0.2 * e, 0, mix(mix(0.16, 0.45, hook), 0.16, e))
    ukko.armL.rotation.set(-0.5 * (1 - e) - 0.2 * e, 0, mix(mix(-0.16, -0.6, hook), -0.16, e))
    ukko.legL.rotation.x = -1.4 * e
    ukko.legR.rotation.x = -1.3 * e
    ukko.head.rotation.x = 0.1 * hook

    place(hippy, {
      x: mix(0.45, 0.55, e),
      z: 0,
      y: mix(0, 0.14, e) + Math.sin(Math.PI * q) * 0.45,
      rotY: hippyFace,
      rotX: -Math.PI / 2 * e,
    })
    hippy.torso.rotation.x = 0.35 * hook * (1 - e)
    hippy.head.rotation.x = 0.2 * hook * (1 - e)
    hippy.armL.rotation.set(-0.6 * hook, 0, -mix(0.16, 1.25, e))
    hippy.armR.rotation.set(-0.6 * hook, 0, mix(0.16, 1.25, e))
    hippy.legL.rotation.x = Math.sin(Math.PI * q) * 0.7
    hippy.legR.rotation.x = -Math.sin(Math.PI * q) * 0.6
  } else if (t < 17.0) {
    dustBurst(effects, 16.0, t, [0.6, 0.12, 0], 1.0)
    const age = t - 16.0
    const pose = ease(t, 16.0, 16.35)
    place(ukko, { x: 0.1, z: 0, y: -0.55, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(-0.15, -0.05, pose)
    ukko.armL.rotation.set(-0.2 * (1 - pose), 0, 0)
    ukko.armR.rotation.set(-1.3 * (1 - pose), 0, 0)
    raiseArms(ukko, ease(t, 16.45, 16.9) * 0.9)
    ukko.legL.rotation.x = -1.4
    ukko.legR.rotation.x = -1.3
    ukko.head.rotation.x = -0.05
    const bounce = Math.abs(Math.sin(age * 7)) * 0.04 * Math.max(0, 1 - age * 1.5)
    place(hippy, {
      x: 0.55,
      z: 0,
      y: 0.14 + bounce,
      rotY: hippyFace,
      rotX: -Math.PI / 2 + Math.sin(age * 8) * 0.06,
    })
    hippy.armL.rotation.set(0, 0, -1.25)
    hippy.armR.rotation.set(0, 0, 1.25)
    hippy.legL.rotation.x = -0.18
    hippy.legR.rotation.x = 0.22
    hippy.head.rotation.x = -0.1
  } else if (t < 17.8) {
    const roll = ease(t, 17.0, 17.6)
    place(hippy, {
      x: mix(0.55, 0.9, roll),
      z: 0,
      y: 0.14 + Math.sin(Math.PI * roll) * 0.1,
      rotY: hippyFace,
      rotX: -Math.PI / 2 + Math.PI * roll,
    })
    hippy.armL.rotation.set(0, 0, -mix(1.25, 0.9, roll))
    hippy.armR.rotation.set(0, 0, mix(1.25, 0.9, roll))
    hippy.legL.rotation.x = -0.18
    hippy.legR.rotation.x = 0.22
    hippy.head.rotation.x = -0.05
    const upU = ease(t, 17.0, 17.6)
    place(ukko, { x: mix(0.1, 0.3, upU), z: 0, y: mix(-0.55, 0, upU), rotY: ukkoFace })
    ukko.torso.rotation.x = mix(-0.15, 0.05, upU)
    ukko.legL.rotation.x = mix(-1.4, 0, upU)
    ukko.legR.rotation.x = mix(-1.3, 0, upU)
    raiseArms(ukko, 0.9 * (1 - upU))
  } else if (t < 18.7) {
    const e = ease(t, 17.8, 18.6)
    place(hippy, {
      x: mix(0.9, 0.95, e),
      z: 0,
      y: mix(0.14, 1.6, e),
      rotY: hippyFace,
      rotX: Math.PI / 2 + 1.88 * e,
    })
    hippy.torso.rotation.x = -0.15 * e
    hippy.armL.rotation.set(0, 0, -mix(0.9, 2.5, e))
    hippy.armR.rotation.set(0, 0, mix(0.9, 2.5, e))
    hippy.legL.rotation.x = mix(-0.18, -0.5, e)
    hippy.legR.rotation.x = mix(0.22, 0.2, e)
    hippy.head.rotation.x = 0.25 * e
    place(ukko, { x: 0.3, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = 0.12 + 0.12 * e
    ukko.armL.rotation.set(-2.0 * e, 0, -mix(0.16, 0.45, e))
    ukko.armR.rotation.set(-2.0 * e, 0, mix(0.16, 0.45, e))
    ukko.legL.rotation.x = -0.3 * e
    ukko.legR.rotation.x = 0.3 * e
    ukko.head.rotation.x = -0.1 * e
  } else if (t < 20.7) {
    const age = t - 18.7
    const strain = Math.sin(age * 9)
    place(hippy, { x: 0.95 + strain * 0.015, z: 0, y: 1.6 + Math.abs(strain) * 0.02, rotY: hippyFace, rotX: 2.45 + strain * 0.03 })
    hippy.torso.rotation.x = -0.15
    hippy.armL.rotation.set(0, 0, -2.5)
    hippy.armR.rotation.set(0, 0, 2.5)
    hippy.legL.rotation.x = -0.5 + Math.sin(age * 11) * 0.25
    hippy.legR.rotation.x = 0.2
    hippy.head.rotation.x = 0.25 + strain * 0.08
    place(ukko, { x: 0.3 + strain * 0.01, z: 0, rotY: ukkoFace, rotZ: strain * 0.04 })
    ukko.torso.rotation.x = 0.24
    ukko.armL.rotation.set(-2.0, 0, -0.45)
    ukko.armR.rotation.set(-2.0, 0, 0.45)
    ukko.legL.rotation.x = -0.3
    ukko.legR.rotation.x = 0.3
    ukko.head.rotation.x = -0.1
  } else if (t < 21.3) {
    const tap = Math.abs(Math.sin((t - 20.7) * Math.PI * 5))
    const crank = smooth(between(t, 20.7, 21.3))
    place(hippy, { x: 0.95, z: 0, y: 1.6 + tap * 0.03, rotY: hippyFace, rotX: 2.45 + crank * 0.06 })
    hippy.torso.rotation.x = -0.15
    hippy.armL.rotation.set(-0.4 * tap, 0, -2.5 + 1.3 * tap)
    hippy.armR.rotation.set(0, 0, 2.5)
    hippy.legL.rotation.x = -0.5 + Math.sin(t * 16) * 0.3
    hippy.legR.rotation.x = 0.2
    hippy.head.rotation.x = 0.25 + crank * 0.1
    place(ukko, { x: 0.3, z: 0, rotY: ukkoFace, rotZ: Math.sin(t * 22) * 0.03 })
    ukko.torso.rotation.x = 0.24 + 0.1 * crank
    ukko.armL.rotation.set(-2.0 - 0.2 * crank, 0, -0.45)
    ukko.armR.rotation.set(-2.0 - 0.2 * crank, 0, 0.45)
    ukko.legL.rotation.x = -0.3
    ukko.legR.rotation.x = 0.3
    ukko.head.rotation.x = -0.1
  } else if (t < 22.3) {
    const rel = ease(t, 21.3, 21.65)
    const drop = ease(t, 21.65, 22.0)
    place(hippy, {
      x: 0.95,
      z: 0,
      y: mix(1.6, 0.14, drop) + Math.abs(Math.sin(drop * Math.PI * 2)) * 0.05 * (1 - drop),
      rotY: hippyFace,
      rotX: mix(2.51, Math.PI / 2, drop),
    })
    hippy.torso.rotation.x = -0.15 * (1 - drop)
    hippy.armL.rotation.set(0, 0, -mix(2.5, 1.2, rel))
    hippy.armR.rotation.set(0, 0, mix(2.5, 1.2, rel))
    hippy.legL.rotation.x = mix(-0.5, -0.18, drop)
    hippy.legR.rotation.x = mix(0.2, 0.22, drop)
    hippy.head.rotation.x = mix(0.35, -0.1, drop)
    dustBurst(effects, 21.7, t, [0.95, 0.12, 0], 0.6, 0.8)

    const back = ease(t, 21.3, 21.9)
    const cheer = ease(t, 21.9, 22.3)
    const armZ = mix(mix(0.45, 0.16, back), 2.42, cheer)
    place(ukko, { x: mix(0.3, -0.15, back), z: 0, y: Math.abs(Math.sin(t * 14)) * 0.04 * back * (1 - back), rotY: ukkoFace })
    ukko.torso.rotation.x = 0.24 * (1 - back)
    ukko.armL.rotation.set(-2.2 * (1 - back), 0, -armZ)
    ukko.armR.rotation.set(-2.2 * (1 - back), 0, armZ)
    ukko.legL.rotation.x = mix(-0.3, 0, back)
    ukko.legR.rotation.x = mix(0.3, 0, back)
    ukko.head.rotation.x = -0.1 * (1 - back)
  } else if (t < 23.2) {
    const up = ease(t, 22.3, 22.95)
    place(hippy, { x: mix(0.95, 0.7, up), z: 0, y: 0.14 * (1 - up), rotY: hippyFace, rotX: (Math.PI / 2) * (1 - up) })
    hippy.torso.rotation.x = -0.15 * (1 - up)
    hippy.head.rotation.x = -0.1 * (1 - up)
    hippy.armL.rotation.set(0, 0, -mix(1.2, 0.16, up))
    hippy.armR.rotation.set(0, 0, mix(1.2, 0.16, up))
    hippy.legL.rotation.x = mix(-0.18, 0, up)
    hippy.legR.rotation.x = mix(0.22, 0, up)
    place(ukko, { x: -0.15, z: 0, rotY: ukkoFace })
    const armZ = mix(2.42, 0.16, ease(t, 22.7, 23.2))
    ukko.armL.rotation.set(0, 0, -armZ)
    ukko.armR.rotation.set(0, 0, armZ)
  } else if (t < 24.2) {
    const p = smooth(between(t, 23.2, 23.8))
    const bow = Math.sin(Math.PI * between(t, 23.2, 24.2))
    place(ukko, { x: -0.15, z: 0, y: Math.abs(Math.sin(t * 6)) * 0.04 * p, rotY: ukkoFace })
    place(hippy, { x: 0.7, z: 0, y: Math.abs(Math.sin(t * 6 + 1)) * 0.04 * p, rotY: hippyFace })
    raiseArms(ukko, p)
    raiseArms(hippy, p)
    ukko.torso.rotation.x = 0.3 * bow
    hippy.torso.rotation.x = 0.3 * bow
    ukko.head.rotation.y = Math.sin(t * 3) * 0.1
    hippy.head.rotation.y = Math.sin(t * 3 + 1) * 0.1
  } else {
    const p = smooth(between(t, 24.2, 26.6))
    const wave = Math.sin(t * 7) * 0.16
    place(ukko, { x: mix(-0.15, -3.3, p), z: 0, y: Math.abs(Math.sin(t * 9)) * 0.05 * (1 - p), rotY: ukkoFace })
    place(hippy, { x: mix(0.7, 3.3, p), z: 0, y: Math.abs(Math.sin(t * 9 + 1)) * 0.05 * (1 - p), rotY: hippyFace })
    const step = Math.sin(t * 10) * 0.4 * (1 - p)
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
    ukko.armL.rotation.set(0, 0, -2.42)
    ukko.armR.rotation.set(0, 0, 2.42 + wave)
    hippy.armL.rotation.set(0, 0, -2.42 + wave)
    hippy.armR.rotation.set(0, 0, 2.42)
  }
}

// --- Version 05: SmackDown Finishers ---------------------------------------

function applyFinishers(t: number, rigs: RigPair, effects: SpectacleEffects): void {
  let row = FINISHER_MOVES[0]
  for (const move of FINISHER_MOVES) {
    if (t >= move.from) row = move
  }
  row.pose(t, rigs, effects)
}

function poseFinisherIntro(t: number, { ukko, hippy }: RigPair, _effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2

  if (t < 2.0) {
    const p = smooth(t / 2.0)
    place(ukko, { x: mix(-3.2, -1.5, p), z: 0, y: Math.abs(Math.sin(t * 8)) * 0.07, rotY: ukkoFace })
    place(hippy, { x: mix(3.2, 1.5, p), z: 0, y: Math.abs(Math.sin(t * 8 + 1)) * 0.07, rotY: hippyFace })
    ukko.armL.rotation.set(0, 0, -2.1 + Math.sin(t * 11) * 0.28)
    hippy.armR.rotation.set(0, 0, 2.1 + Math.sin(t * 11 + 1) * 0.28)
    const step = Math.sin(t * 10) * 0.4
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
  } else if (t < 3.0) {
    const p = ease(t, 2.0, 2.8)
    const x = mix(1.5, 0.55, p)
    place(ukko, { x: -x, z: 0, y: Math.abs(Math.sin(t * 14)) * 0.05 * (1 - p), rotY: ukkoFace })
    place(hippy, { x, z: 0, y: Math.abs(Math.sin(t * 14 + 1)) * 0.05 * (1 - p), rotY: hippyFace })
    for (const rig of [ukko, hippy]) {
      const stride = Math.sin(t * 15) * (1 - p) * 0.7
      rig.legL.rotation.x = stride
      rig.legR.rotation.x = -stride
      rig.torso.rotation.x = 0.16 * p
      // Arms reach further forward so the hands lock together in the tie-up.
      rig.armL.rotation.set(-1.42 * p, 0, -0.16 - 0.18 * p)
      rig.armR.rotation.set(-1.42 * p, 0, 0.16 + 0.18 * p)
      rig.head.rotation.x = 0.04 * p
    }
  } else if (t < 3.6) {
    const push = ease(t, 3.0, 3.5)
    const flail = Math.sin(Math.PI * push)
    place(ukko, { x: -0.55, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.22, 0.05, push)
    ukko.armL.rotation.set(mix(-1.42, 0, push), 0, -mix(0.34, 0.16, push))
    ukko.armR.rotation.set(mix(-1.42, 0, push), 0, mix(0.34, 0.16, push))
    ukko.legL.rotation.x = -0.2 * (1 - push)
    ukko.legR.rotation.x = 0.2 * (1 - push)
    place(hippy, { x: mix(0.55, 2.5, push), z: 0, y: Math.abs(Math.sin(push * Math.PI * 2)) * 0.05, rotY: hippyFace })
    hippy.torso.rotation.x = mix(0.22, 0, push) - 0.15 * flail
    hippy.armL.rotation.set(mix(-1.25, 0, push) - 0.6 * flail, 0, -mix(0.34, 0.16, push))
    hippy.armR.rotation.set(mix(-1.25, 0, push) - 0.6 * flail, 0, mix(0.34, 0.16, push))
    hippy.legL.rotation.x = Math.sin(t * 18) * 0.6 * flail
    hippy.legR.rotation.x = -Math.sin(t * 18) * 0.6 * flail
  } else {
    const climb = ease(t, 4.0, 5.1)
    const p = ease(t, 3.6, 5.1)
    place(hippy, { x: mix(2.5, 2.92, p), z: 0, y: 1.62 * climb, rotY: hippyFace })
    hippy.legL.rotation.x = Math.sin(t * 13) * 0.6 * (1 - climb)
    hippy.legR.rotation.x = -Math.sin(t * 13) * 0.6 * (1 - climb)
    hippy.armL.rotation.set(-1.9 * climb * (1 - 0.4 * p), 0, -0.25)
    hippy.armR.rotation.set(-1.9 * climb * (1 - 0.4 * p), 0, 0.25)
    hippy.torso.rotation.x = 0.15 * climb
    hippy.head.rotation.x = -0.15 * climb
    place(ukko, { x: -0.55, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = 0.05
    ukko.head.rotation.x = -0.15 * climb
  }
}

function poseFlyingElbow(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2
  const ukkoOnBack = (x: number, y: number, rotX: number): void => {
    place(ukko, { x, z: 0, y, rotY: ukkoFace, rotX })
    ukko.armL.rotation.set(0, 0, -1.25)
    ukko.armR.rotation.set(0, 0, 1.25)
    ukko.legL.rotation.x = -0.18
    ukko.legR.rotation.x = 0.22
    ukko.head.rotation.x = -0.1
  }

  if (t < 5.7) {
    const age = t - 5.2
    place(hippy, { x: 2.92, z: 0, y: 1.62 + Math.sin(age * 9) * 0.02, rotY: hippyFace })
    hippy.torso.rotation.x = -0.08
    hippy.armR.rotation.set(0, 0, 2.42)
    hippy.armL.rotation.set(-0.4, 0, -0.7)
    hippy.head.rotation.x = -0.2
    hippy.legL.rotation.x = -0.15
    hippy.legR.rotation.x = 0.15
    const stag = ease(t, 5.2, 5.7)
    place(ukko, { x: mix(-0.55, 0.55, stag), z: 0, y: Math.abs(Math.sin(stag * Math.PI * 2)) * 0.06, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.05, -0.25, stag)
    ukko.armL.rotation.set(-0.4 * stag, 0, -mix(0.16, 1.2, stag))
    ukko.armR.rotation.set(-0.4 * stag, 0, mix(0.16, 1.2, stag))
    ukko.legL.rotation.x = 0.35 * stag
    ukko.legR.rotation.x = -0.25 * stag
    ukko.head.rotation.x = mix(-0.15, 0.15, stag)
  } else if (t < 6.3) {
    const q = between(t, 5.7, 6.25)
    // The elbow drop lands on Ukko's chest, not beside him.
    place(hippy, {
      x: mix(2.92, 0.95, q),
      z: 0,
      y: mix(1.62, 0.44, q) + Math.sin(Math.PI * q) * 1.2,
      rotY: hippyFace,
      rotX: q * (Math.PI / 2),
    })
    hippy.torso.rotation.x = 0.2
    hippy.armR.rotation.set(-2.0, 0, 0.5)
    hippy.armL.rotation.set(0.3, 0, -0.9)
    hippy.legL.rotation.x = 0.35
    hippy.legR.rotation.x = -0.35
    const f = ease(t, 5.7, 6.1)
    place(ukko, {
      x: mix(0.55, 1.0, f),
      z: 0,
      y: mix(0, 0.14, f) + Math.sin(Math.PI * f) * 0.12,
      rotY: ukkoFace,
      rotX: -(Math.PI / 2) * f,
    })
    ukko.torso.rotation.x = -0.25 * (1 - f)
    ukko.armL.rotation.set(0, 0, -mix(1.2, 1.25, f))
    ukko.armR.rotation.set(0, 0, mix(1.2, 1.25, f))
    ukko.legL.rotation.x = mix(0.35, -0.18, f)
    ukko.legR.rotation.x = mix(-0.25, 0.22, f)
    ukko.head.rotation.x = mix(0.15, -0.1, f)
  } else if (t < 7.0) {
    dustBurst(effects, 6.25, t, [0.2, 0.12, 0], 1.0)
    const age = t - 6.25
    const hit = Math.max(0, 1 - age * 2.5)
    ukkoOnBack(1.0, 0.14, -Math.PI / 2 + Math.sin(age * 8) * 0.05)
    ukko.armL.rotation.set(-0.5 * hit, 0, -1.25)
    ukko.armR.rotation.set(-0.5 * hit, 0, 1.25)
    ukko.legL.rotation.x = -0.18 - 0.6 * hit
    ukko.legR.rotation.x = 0.22 + 0.5 * hit
    // Hippy bounces off Ukko and rolls to the side, so both bodies stay apart.
    const roll = ease(t, 6.3, 6.65)
    place(hippy, {
      x: 0.95,
      z: mix(0, 0.85, roll),
      y: mix(0.44, 0.14, roll) + Math.abs(Math.sin(age * 8)) * 0.04 * hit,
      rotY: hippyFace,
      rotX: Math.PI / 2 + Math.sin(age * 9) * 0.05,
    })
    hippy.armR.rotation.set(-1.6, 0, 0.5)
    hippy.armL.rotation.set(-0.6, 0, -1.0)
    hippy.legL.rotation.x = 0.2
    hippy.legR.rotation.x = -0.25
    hippy.head.rotation.x = -0.1
  }
}

function poseStunner(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2

  if (t < 8.4) {
    const upH = ease(t, 7.0, 7.6)
    place(hippy, {
      x: mix(0.95, 0.4, upH),
      z: mix(0.85, 0, upH),
      y: mix(0.14, 0, upH),
      rotY: hippyFace,
      rotX: (Math.PI / 2) * (1 - upH),
    })
    hippy.torso.rotation.x = 0.3 * Math.sin(Math.PI * upH)
    hippy.armR.rotation.set(mix(-1.6, -0.4, upH), 0, mix(0.5, 0.16, upH))
    hippy.armL.rotation.set(mix(-0.6, -0.4, upH), 0, mix(-1.0, -0.16, upH))
    hippy.legL.rotation.x = mix(0.2, 0, upH)
    hippy.legR.rotation.x = mix(-0.25, 0, upH)
    hippy.head.rotation.x = -0.1 * (1 - upH)

    const upU = ease(t, 7.5, 8.35)
    const stride = Math.sin(t * 15) * 0.4 * Math.sin(Math.PI * upU)
    place(ukko, {
      x: mix(1.0, -0.3, upU),
      z: 0,
      y: mix(0.14, 0, upU) + Math.abs(Math.sin(t * 12)) * 0.05 * Math.sin(Math.PI * upU),
      rotY: ukkoFace,
      rotX: -(Math.PI / 2) * (1 - upU),
    })
    ukko.torso.rotation.x = 0.2 * Math.sin(Math.PI * upU)
    ukko.armL.rotation.set(0, 0, -mix(1.25, 0.16, upU))
    ukko.armR.rotation.set(0, 0, mix(1.25, 0.16, upU))
    ukko.legL.rotation.x = mix(-0.18, 0, upU) + stride
    ukko.legR.rotation.x = mix(0.22, 0, upU) - stride
    ukko.head.rotation.x = -0.1 * (1 - upU)
  } else if (t < 9.0) {
    const kick = Math.sin(Math.PI * between(t, 8.45, 8.95))
    const hunch = ease(t, 8.65, 8.95)
    place(ukko, { x: -0.2, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = -0.15 * kick
    ukko.armL.rotation.set(-0.3 * kick, 0, -mix(0.16, 0.5, kick))
    ukko.armR.rotation.set(-0.3 * kick, 0, mix(0.16, 0.5, kick))
    ukko.legR.rotation.x = -1.5 * kick
    ukko.legL.rotation.x = 0.1 * kick
    ukko.head.rotation.x = -0.05 * kick
    place(hippy, { x: 0.4, z: 0, y: 0.02 * hunch, rotY: hippyFace })
    hippy.torso.rotation.x = 0.9 * hunch
    hippy.head.rotation.x = 0.45 * hunch
    hippy.armL.rotation.set(mix(-0.4, -0.7, hunch), 0, -mix(0.16, 0.3, hunch))
    hippy.armR.rotation.set(mix(-0.4, -0.7, hunch), 0, mix(0.16, 0.3, hunch))
    hippy.legL.rotation.x = 0.15 * hunch
    hippy.legR.rotation.x = -0.15 * hunch
  } else if (t < 9.4) {
    const hook = ease(t, 9.0, 9.3)
    place(ukko, { x: -0.2, z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = 0.1 * hook
    ukko.armL.rotation.set(-1.5 * hook, 0, -mix(0.16, 0.45, hook))
    ukko.armR.rotation.set(-1.5 * hook, 0, mix(0.16, 0.45, hook))
    ukko.legR.rotation.x = -0.35 * hook
    ukko.legL.rotation.x = 0.15 * hook
    ukko.head.rotation.x = 0.05 * hook
    place(hippy, { x: 0.4, z: 0, y: 0.02, rotY: hippyFace })
    hippy.torso.rotation.x = 0.9
    hippy.head.rotation.x = 0.45
    hippy.armL.rotation.set(-0.7, 0, -0.3)
    hippy.armR.rotation.set(-0.7, 0, 0.3)
    hippy.legL.rotation.x = 0.15
    hippy.legR.rotation.x = -0.15
  } else if (t < 9.9) {
    const q = between(t, 9.4, 9.85)
    const e = smooth(q)
    place(ukko, { x: mix(-0.2, -0.1, e), z: 0, y: -0.55 * e, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.1, -0.15, e)
    ukko.armL.rotation.set(-1.5, 0, -0.45)
    ukko.armR.rotation.set(-1.5, 0, 0.45)
    ukko.legL.rotation.x = mix(0.15, -1.4, e)
    ukko.legR.rotation.x = mix(-0.35, -1.35, e)
    ukko.head.rotation.x = mix(0.05, -0.05, e)
    place(hippy, {
      x: mix(0.4, 0.95, e),
      z: 0,
      y: 0.02 * (1 - e) + 0.14 * e + Math.sin(Math.PI * q) * 0.45,
      rotY: hippyFace,
      rotX: -(Math.PI / 2) * e,
    })
    hippy.torso.rotation.x = 0.9 * (1 - e)
    hippy.head.rotation.x = mix(0.45, -0.1, e)
    hippy.armL.rotation.set(-0.7 * (1 - e), 0, -mix(0.3, 1.25, e))
    hippy.armR.rotation.set(-0.7 * (1 - e), 0, mix(0.3, 1.25, e))
    hippy.legL.rotation.x = Math.sin(Math.PI * q) * 0.6 + mix(0.15, -0.18, e)
    hippy.legR.rotation.x = -Math.sin(Math.PI * q) * 0.5 + mix(-0.15, 0.22, e)
  } else {
    dustBurst(effects, 9.85, t, [0.35, 0.12, 0], 1.0)
    const age = t - 9.9
    const rise = ease(t, 10.0, 10.55)
    const step = ease(t, 10.25, 10.75)
    const stride = Math.sin(t * 13) * 0.3 * Math.sin(Math.PI * step)
    const cheer = ease(t, 10.1, 10.5)
    place(ukko, { x: mix(-0.1, -1.3, step), z: 0, y: -0.55 * (1 - rise), rotY: ukkoFace })
    ukko.torso.rotation.x = mix(-0.15, 0.05, rise)
    ukko.armL.rotation.set(-1.5 * (1 - cheer), 0, -mix(0.45, 2.42, cheer))
    ukko.armR.rotation.set(-1.5 * (1 - cheer), 0, mix(0.45, 2.42, cheer))
    ukko.legL.rotation.x = mix(-1.4, 0, rise) + stride
    ukko.legR.rotation.x = mix(-1.35, 0, rise) - stride
    ukko.head.rotation.x = mix(-0.05, -0.1, rise)
    place(hippy, {
      x: 0.95,
      z: 0,
      y: 0.14 + Math.abs(Math.sin(age * 7)) * 0.04 * Math.max(0, 1 - age * 1.5),
      rotY: hippyFace,
      rotX: -Math.PI / 2 + Math.sin(age * 8) * 0.06,
    })
    hippy.armL.rotation.set(0, 0, -1.25)
    hippy.armR.rotation.set(0, 0, 1.25)
    hippy.legL.rotation.x = -0.18
    hippy.legR.rotation.x = 0.22
    hippy.head.rotation.x = -0.1
  }
}

function poseSpear(t: number, { ukko, hippy }: RigPair, effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2

  if (t < 11.5) {
    const up = ease(t, 10.8, 11.35)
    const back = ease(t, 11.05, 11.5)
    const stride = Math.sin(t * 14) * 0.5 * Math.sin(Math.PI * back)
    place(hippy, {
      x: 0.95 + 1.75 * back,
      z: 0,
      y: 0.14 * (1 - up) + Math.abs(Math.sin(t * 13)) * 0.04 * Math.sin(Math.PI * back),
      rotY: hippyFace,
      rotX: -(Math.PI / 2) * (1 - up),
    })
    hippy.torso.rotation.x = 0.15 * Math.sin(Math.PI * up) + 0.1 * Math.sin(Math.PI * back)
    hippy.head.rotation.x = -0.1 * (1 - up)
    hippy.armL.rotation.set(0.3 * Math.sin(Math.PI * back), 0, -mix(1.25, 0.16, up) - 0.5 * Math.sin(Math.PI * back))
    hippy.armR.rotation.set(0.3 * Math.sin(Math.PI * back), 0, mix(1.25, 0.16, up) + 0.5 * Math.sin(Math.PI * back))
    hippy.legL.rotation.x = mix(-0.18, 0, up) + stride
    hippy.legR.rotation.x = mix(0.22, 0, up) - stride

    const fwd = ease(t, 11.1, 11.5)
    const strideU = Math.sin(t * 14) * 0.4 * Math.sin(Math.PI * fwd)
    place(ukko, { x: mix(-1.3, 0.4, fwd), z: 0, rotY: ukkoFace })
    ukko.torso.rotation.x = mix(0.05, 0.1, fwd)
    const armZ = mix(2.42, 0.3, fwd)
    ukko.armL.rotation.set(-0.4 * fwd, 0, -armZ)
    ukko.armR.rotation.set(-0.4 * fwd, 0, armZ)
    ukko.legL.rotation.x = strideU
    ukko.legR.rotation.x = -strideU
    ukko.head.rotation.x = -0.08 * fwd
  } else if (t < 12.0) {
    const q = between(t, 11.5, 11.98)
    const e = q * q
    const run = Math.sin(t * 18) * 0.85 * (1 - e)
    place(hippy, { x: mix(2.7, 1.0, e), z: 0, y: Math.abs(Math.sin(t * 18)) * 0.06 * (1 - e), rotY: hippyFace })
    hippy.torso.rotation.x = 0.55
    hippy.head.rotation.x = 0.25
    hippy.armL.rotation.set(-0.8, 0, 0.55)
    hippy.armR.rotation.set(-0.8, 0, -0.55)
    hippy.legL.rotation.x = run
    hippy.legR.rotation.x = -run
    const brace = ease(t, 11.6, 11.98)
    place(ukko, { x: 0.4, z: 0, y: -0.08 * brace, rotY: ukkoFace })
    ukko.torso.rotation.x = 0.1 + 0.25 * brace
    ukko.armL.rotation.set(-0.4 - 0.4 * brace, 0, -mix(0.3, 0.5, brace))
    ukko.armR.rotation.set(-0.4 - 0.4 * brace, 0, mix(0.3, 0.5, brace))
    ukko.legL.rotation.x = 0.3 * brace
    ukko.legR.rotation.x = -0.3 * brace
    ukko.head.rotation.x = 0.15 * brace
  } else {
    dustBurst(effects, 12.0, t, [0.55, 0.12, 0], 1.1)
    shockwaveBurst(effects, 12.0, t, [0.55, 0.05, 0])
    const age = t - 12.0
    const slam = ease(t, 12.0, 12.25)
    const settle = Math.max(0, 1 - age * 1.8)
    const kick = Math.sin(Math.PI * between(t, 12.0, 12.4))
    place(ukko, {
      x: mix(0.4, -0.75, slam),
      z: 0,
      y: mix(-0.08, 0.14, slam) + Math.abs(Math.sin(age * 7)) * 0.03 * settle,
      rotY: ukkoFace,
      rotX: -(Math.PI / 2) * slam + Math.sin(age * 8) * 0.05 * settle,
    })
    ukko.torso.rotation.x = 0.35 * (1 - slam)
    ukko.armL.rotation.set(mix(-0.8, -0.5, slam), 0, -mix(0.5, 1.25, slam))
    ukko.armR.rotation.set(mix(-0.8, -0.5, slam), 0, mix(0.5, 1.25, slam))
    ukko.legL.rotation.x = mix(0.3, -0.18, slam) - 0.4 * kick
    ukko.legR.rotation.x = mix(-0.3, 0.22, slam) + 0.35 * kick
    ukko.head.rotation.x = mix(0.15, -0.1, slam)
    // Both lie on their backs with the heads pointing away from each other,
    // so the two bodies stay apart.
    place(hippy, {
      x: mix(1.0, 0.15, slam),
      z: 0,
      y: mix(0, 0.14, slam) + Math.abs(Math.sin(age * 6)) * 0.03 * settle,
      rotY: hippyFace,
      rotX: -(Math.PI / 2) * slam + Math.sin(age * 7) * 0.04 * settle,
    })
    hippy.torso.rotation.x = 0.4 * (1 - slam)
    hippy.head.rotation.x = mix(0.25, -0.1, slam)
    hippy.armL.rotation.set(mix(-0.8, 0, slam), 0, mix(0.55, -1.25, slam))
    hippy.armR.rotation.set(mix(-0.8, 0, slam), 0, mix(-0.55, 1.25, slam))
    hippy.legL.rotation.x = mix(0, -0.18, slam)
    hippy.legR.rotation.x = mix(0, 0.22, slam)
  }
}

function poseFinisherOutro(t: number, { ukko, hippy }: RigPair, _effects: SpectacleEffects): void {
  resetRig(ukko)
  resetRig(hippy)
  const ukkoFace = Math.PI / 2
  const hippyFace = -Math.PI / 2

  if (t < 14.3) {
    const upU = ease(t, 13.3, 14.1)
    place(ukko, {
      x: -0.75,
      z: 0,
      y: mix(0.14, 0, upU),
      rotY: ukkoFace,
      rotX: -(Math.PI / 2) * (1 - upU),
    })
    ukko.torso.rotation.x = 0.2 * Math.sin(Math.PI * upU)
    ukko.armL.rotation.set(0, 0, -mix(1.25, 0.16, upU))
    ukko.armR.rotation.set(0, 0, mix(1.25, 0.16, upU))
    ukko.legL.rotation.x = mix(-0.18, 0, upU)
    ukko.legR.rotation.x = mix(0.22, 0, upU)
    ukko.head.rotation.x = -0.1 * (1 - upU)
    const upH = ease(t, 13.4, 14.2)
    place(hippy, {
      x: mix(0.15, 0.35, upH),
      z: 0,
      y: mix(0.14, 0, upH),
      rotY: hippyFace,
      rotX: -(Math.PI / 2) * (1 - upH),
    })
    hippy.torso.rotation.x = 0.3 * Math.sin(Math.PI * upH)
    hippy.armL.rotation.set(0, 0, -mix(1.25, 0.16, upH))
    hippy.armR.rotation.set(0, 0, mix(1.25, 0.16, upH))
    hippy.legL.rotation.x = mix(-0.18, 0, upH)
    hippy.legR.rotation.x = mix(0.22, 0, upH)
    hippy.head.rotation.x = -0.1 * (1 - upH)
  } else if (t < 15.5) {
    const p = smooth(between(t, 14.3, 15.0))
    const bow = Math.sin(Math.PI * between(t, 14.3, 15.5))
    place(ukko, { x: -0.75, z: 0, y: Math.abs(Math.sin(t * 6)) * 0.04 * p, rotY: ukkoFace })
    place(hippy, { x: 0.35, z: 0, y: Math.abs(Math.sin(t * 6 + 1)) * 0.04 * p, rotY: hippyFace })
    raiseArms(ukko, p)
    raiseArms(hippy, p)
    ukko.torso.rotation.x = 0.3 * bow
    hippy.torso.rotation.x = 0.3 * bow
    ukko.head.rotation.y = Math.sin(t * 3) * 0.1
    hippy.head.rotation.y = Math.sin(t * 3 + 1) * 0.1
  } else {
    const p = smooth(between(t, 15.5, 18.6))
    const wave = Math.sin(t * 7) * 0.16
    place(ukko, { x: mix(-0.75, -3.3, p), z: 0, y: Math.abs(Math.sin(t * 9)) * 0.05 * (1 - p), rotY: ukkoFace })
    place(hippy, { x: mix(0.35, 3.3, p), z: 0, y: Math.abs(Math.sin(t * 9 + 1)) * 0.05 * (1 - p), rotY: hippyFace })
    const step = Math.sin(t * 10) * 0.4 * (1 - p)
    ukko.legL.rotation.x = step
    ukko.legR.rotation.x = -step
    hippy.legL.rotation.x = -step
    hippy.legR.rotation.x = step
    ukko.armL.rotation.set(0, 0, -2.42)
    ukko.armR.rotation.set(0, 0, 2.42 + wave)
    hippy.armL.rotation.set(0, 0, -2.42 + wave)
    hippy.armR.rotation.set(0, 0, 2.42)
  }
}

/** Pose both wrestlers and update the stage effects for a version at time t. */
export function applySpectacle(
  id: SpectacleId,
  t: number,
  rigs: RigPair,
  effects: SpectacleEffects,
): void {
  hideEffects(effects)
  if (id === 'classic') {
    applyClassic(t, rigs, effects)
  } else if (id === 'sprinkle') {
    applySprinkle(t, rigs)
    updateSprinkleWater(t, rigs, effects)
  } else if (id === 'grudge') {
    applyGrudge(t, rigs, effects)
  } else if (id === 'forgotten') {
    applyForgotten(t, rigs, effects)
  } else {
    applyFinishers(t, rigs, effects)
  }
}

/** Camera framing for each version at time t. */
export function cameraFor(id: SpectacleId, t: number): { position: [number, number, number]; target: [number, number, number] } {
  if (id === 'classic') {
    const slam = Math.sin(Math.PI * between(t, 4.9, 5.7))
    return {
      position: [Math.sin(t * 0.35) * 0.55, 4.15 - slam * 0.25, 11.6 - slam * 0.7],
      target: [0.15, 1.5, -0.35],
    }
  }
  if (id === 'sprinkle') {
    return {
      position: [Math.sin(t * 0.35) * 0.55, 5.15, 10.5],
      target: [0, 1.35, -0.25],
    }
  }
  if (id === 'forgotten') {
    const slam = Math.sin(Math.PI * between(t, 5.6, 6.5))
    const dive = Math.sin(Math.PI * between(t, 9.8, 10.6))
    const lock = Math.sin(Math.PI * between(t, 17.8, 22.3))
    return {
      position: [
        Math.sin(t * 0.28) * 0.5,
        4.0 - slam * 0.2 - dive * 0.15 - lock * 0.1,
        12.0 - slam * 0.45 - dive * 0.35 - lock * 0.3,
      ],
      target: [0, 1.55 + dive * 0.3, -0.3],
    }
  }
  if (id === 'finishers') {
    const elbow = Math.sin(Math.PI * between(t, 6.2, 7.0))
    const stunner = Math.sin(Math.PI * between(t, 9.4, 10.2))
    const spear = Math.sin(Math.PI * between(t, 12.0, 13.0))
    return {
      position: [
        Math.sin(t * 0.3) * 0.5,
        4.0 - elbow * 0.2 - spear * 0.3,
        12.0 - elbow * 0.35 - stunner * 0.3 - spear * 0.6,
      ],
      target: [0, 1.55 + elbow * 0.3, -0.3],
    }
  }
  const slow = between(t, 4.2, 6.5) * (1 - between(t, 7.4, 8.6))
  const angle = -0.38 + 0.3 * Math.sin(t * 0.32)
  const radius = 11.6 - slow * 1.9
  const height = 3.9 - slow * 0.45 + 0.25 * Math.sin(t * 0.25)
  return {
    position: [Math.sin(angle) * radius, height, Math.cos(angle) * radius],
    target: [0, 1.55, -0.3],
  }
}
