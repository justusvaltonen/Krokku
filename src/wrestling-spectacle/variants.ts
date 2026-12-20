import * as THREE from 'three'
import { resetRig } from './puppet'
import type { WrestlerRig } from './puppet'

export const SPECTACLE_IDS = ['classic', 'sprinkle', 'grudge'] as const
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
]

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
  const p = clamp01(age / duration)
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
  const p = clamp01(age / duration)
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
    const q = between(t, 4.2, 5.0)
    const e = smooth(q)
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
    }
    dustBurst(effects, 7.62, t, [0, 0.12, 0], 0.75)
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

function sprinkleTumblePositions(): { uLying: { x: number; z: number }; hLying: { x: number; z: number }; impact: { x: number; z: number } } {
  const impactAngle = SPRINKLE_START_HIPPY + 5.0
  const impact = orbitPoint(impactAngle)
  const outX = Math.cos(impactAngle)
  const outZ = Math.sin(impactAngle)
  return {
    impact,
    uLying: { x: impact.x + outX * 0.7, z: impact.z + outZ * 0.7 },
    hLying: { x: impact.x - outX * 0.35, z: impact.z - outZ * 0.35 },
  }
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
    const { impact, uLying, hLying } = sprinkleTumblePositions()
    const impactAngle = SPRINKLE_START_HIPPY + 5.0
    place(ukko, {
      x: mix(impact.x, uLying.x, e),
      z: mix(impact.z, uLying.z, e),
      y: mix(0, 0.14, e) + Math.sin(Math.PI * p) * 1.3,
      rotY: -impactAngle,
      rotX: e * (TAU + Math.PI / 2),
    })
    place(hippy, {
      x: mix(impact.x, hLying.x, e),
      z: mix(impact.z, hLying.z, e),
      y: mix(0, 0.14, e) + Math.sin(Math.PI * p) * 0.9,
      rotY: -impactAngle,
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
    const { uLying, hLying } = sprinkleTumblePositions()
    const impactAngle = SPRINKLE_START_HIPPY + 5.0
    place(ukko, {
      x: uLying.x,
      z: uLying.z,
      y: 0.14,
      rotY: -impactAngle,
      rotX: Math.PI / 2 + Math.sin(age * 6) * 0.05,
    })
    place(hippy, {
      x: hLying.x,
      z: hLying.z,
      y: 0.14,
      rotY: -impactAngle,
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
    const { uLying, hLying } = sprinkleTumblePositions()
    const uEnd = orbitPoint(SPRINKLE_START_UKKO)
    const hEnd = orbitPoint(SPRINKLE_START_HIPPY)
    const impactAngle = SPRINKLE_START_HIPPY + 5.0
    place(ukko, {
      x: mix(uLying.x, uEnd.x, p),
      z: mix(uLying.z, uEnd.z, p),
      y: mix(0.14, 0, up) + Math.abs(Math.sin(t * 11)) * 0.05 * up,
      rotY: mix(-impactAngle, -SPRINKLE_START_UKKO, p),
      rotX: mix(Math.PI / 2, 0, up),
    })
    place(hippy, {
      x: mix(hLying.x, hEnd.x, p),
      z: mix(hLying.z, hEnd.z, p),
      y: mix(0.14, 0, up) + Math.abs(Math.sin(t * 11 + 1)) * 0.05 * up,
      rotY: mix(-impactAngle, -SPRINKLE_START_HIPPY, p),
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
  } else if (t >= 5.0 && t <= 6.0) {
    const p = (t - 5.0) / 1.0
    const { impact } = sprinkleTumblePositions()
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
    const direction = ukkoHead.clone().sub(canWorld)
    const distance = direction.length() || 1
    direction.normalize()
    const side = new THREE.Vector3(-direction.z, 0, direction.x)
    drops.forEach((mesh, i) => {
      const phase = (((t - 8.35) * 2.4 + i / drops.length) % 1 + 1) % 1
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
    const sx = (Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1
    const sz = (Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1
    const sp = (Math.sin(i * 4.77 + 0.3) * 24634.6345) % 1
    const fx = Math.abs(sx)
    const fz = Math.abs(sz)
    const fs = Math.abs(sp)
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
    dustBurst(effects, 6.5, t, [-1.9, 0.12, 0], 1.15)
    shockwaveBurst(effects, 6.5, t, [-1.9, 0.05, 0])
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
  } else {
    applyGrudge(t, rigs, effects)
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
  const slow = between(t, 4.2, 6.5) * (1 - between(t, 7.4, 8.6))
  const angle = -0.38 + 0.3 * Math.sin(t * 0.32)
  const radius = 11.6 - slow * 1.9
  const height = 3.9 - slow * 0.45 + 0.25 * Math.sin(t * 0.25)
  return {
    position: [Math.sin(angle) * radius, height, Math.cos(angle) * radius],
    target: [0, 1.55, -0.3],
  }
}
