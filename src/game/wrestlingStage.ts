/**
 * In-world wrestling stage for the Big Tree event (B8).
 *
 * Reuses the spectacle puppets, effects and move choreography, fixed to
 * version 05 (SmackDown Finishers). The stage sits in front of the Big Tree
 * with its back to the tree, so the default game camera sees the action.
 * A small crowd stands just outside the ring; it wakes up on round 2.
 */
import * as THREE from 'three'
import { createWrestler } from '../wrestling-spectacle/puppet'
import { createBunting, createCornerPost, createCrowd, updateCrowd } from '../wrestling-spectacle/props'
import type { Crowd } from '../wrestling-spectacle/props'
import { applySpectacle, getSpectacleVersion } from '../wrestling-spectacle/variants'
import type { RigPair, SpectacleEffects, SpectacleVersion } from '../wrestling-spectacle/variants'

/** Spectacle version used by the main game wrestling event. */
export const WRESTLING_SPECTACLE_ID = 'finishers' as const

/** Offset of the tree prop behind the action in the spectacle scene. */
export const STAGE_TREE_OFFSET = 3.2

/** Version 05 timeline end of the opening build-up (entrance, tie-up, corner climb). */
export const STAGE_INTRO_END = 5.2

/** Seconds the stage takes to fade out when the event ends. */
export const STAGE_FADE_SECONDS = 0.8

export type FinisherClip = { from: number; to: number }

/**
 * Named finisher moves of the stage, in order. One move plays at each round
 * end. To add a move later: add an entry here and give it its own time range
 * in the version timeline (variants.ts). Times are cut just before the next
 * beat so the hold frame keeps its label.
 */
export type WrestlingMove = { id: string; name: string; from: number; to: number }

export const STAGE_MOVES: readonly WrestlingMove[] = [
  { id: 'flying-elbow', name: 'Flying Elbow Drop', from: 5.2, to: 6.99 },
  { id: 'stunner', name: 'Stunner', from: 7.0, to: 10.79 },
  { id: 'spear', name: 'Spear', from: 10.8, to: 13.29 },
]

/** Time ranges of the moves (one clip per round end). */
export const STAGE_FINISHER_CLIPS: readonly FinisherClip[] = STAGE_MOVES.map(({ from, to }) => ({
  from,
  to,
}))

export type WrestlingStage = {
  group: THREE.Group
  rigs: RigPair
  effects: SpectacleEffects
  crowd: Crowd
  version: SpectacleVersion
  /** Pose both wrestlers, the crowd and the effects at time t. */
  apply: (t: number) => void
  /** Awake the crowd (from round 2 of the event) or calm it. */
  setCrowd: (awake: boolean) => void
  /** Opacity of the whole stage: 1 = full, 0 = clear. */
  setAlpha: (alpha: number) => void
}

export function createWrestlingStage(): WrestlingStage {
  const version = getSpectacleVersion(WRESTLING_SPECTACLE_ID)
  const group = new THREE.Group()
  group.name = 'wrestling-stage'
  // The spectacle is viewed from +z; the game's default camera looks from -z.
  group.rotation.y = Math.PI

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.35, 3.45, 72),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.62, depthWrite: false }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.set(0, 0.02, 0.1)
  group.add(ring)
  group.add(createBunting())
  group.add(createCornerPost())

  const crowd = createCrowd()
  group.add(crowd.group)

  const ukko = createWrestler('ukko')
  const hippy = createWrestler('garden-hippy')
  group.add(ukko.root)
  group.add(hippy.root)
  const rigs: RigPair = { ukko, hippy }

  const dustGeo = new THREE.IcosahedronGeometry(0.32, 0)
  const dust: THREE.Mesh[] = []
  for (let i = 0; i < 9; i += 1) {
    const mesh = new THREE.Mesh(
      dustGeo,
      new THREE.MeshBasicMaterial({ color: 0xe9d6a8, transparent: true, opacity: 0, depthWrite: false }),
    )
    mesh.visible = false
    mesh.renderOrder = 2
    group.add(mesh)
    dust.push(mesh)
  }

  const shockwaveGeo = new THREE.RingGeometry(0.62, 0.82, 48)
  shockwaveGeo.rotateX(-Math.PI / 2)
  const shockwave = new THREE.Mesh(
    shockwaveGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffd35c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  shockwave.visible = false
  shockwave.renderOrder = 1
  group.add(shockwave)

  // Version 05 does not use droplets or confetti; empty holders satisfy the
  // shared effects shape.
  const confetti = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
  const effects: SpectacleEffects = {
    dust,
    droplets: [],
    confetti,
    confettiPositions: new Float32Array(0),
    shockwave,
  }

  // Fade support: collect every material once. Effect materials (dust,
  // droplets, confetti, shockwave) change opacity each frame in
  // applySpectacle, so their base is read again after each apply.
  const dynamic = new Set<THREE.Material>()
  for (const mesh of effects.dust) dynamic.add(mesh.material as THREE.Material)
  for (const mesh of effects.droplets) dynamic.add(mesh.material as THREE.Material)
  dynamic.add(effects.confetti.material as THREE.Material)
  dynamic.add(effects.shockwave.material as THREE.Material)
  type FadeEntry = { material: THREE.Material; base: number; transparent: boolean; dynamic: boolean }
  const fadeEntries: FadeEntry[] = []
  const seen = new Set<THREE.Material>()
  group.traverse(obj => {
    const material = (obj as { material?: THREE.Material | THREE.Material[] }).material
    if (!material) return
    for (const mat of Array.isArray(material) ? material : [material]) {
      if (seen.has(mat)) continue
      seen.add(mat)
      fadeEntries.push({ material: mat, base: mat.opacity, transparent: mat.transparent, dynamic: dynamic.has(mat) })
    }
  })
  let fade = 1
  let crowdAwake = false
  const writeFade = (): void => {
    for (const entry of fadeEntries) {
      const mat = entry.material
      // Only turn on material transparency while fading, so full opacity keeps
      // the normal render order.
      const transparent = fade < 1 ? true : entry.transparent
      if (mat.transparent !== transparent) {
        mat.transparent = transparent
        mat.needsUpdate = true
      }
      mat.opacity = entry.base * fade
    }
  }

  const apply = (t: number): void => {
    applySpectacle(WRESTLING_SPECTACLE_ID, t, rigs, effects)
    updateCrowd(crowd, t, crowdAwake)
    for (const entry of fadeEntries) {
      if (entry.dynamic) entry.base = entry.material.opacity
    }
    writeFade()
  }
  const setCrowd = (awake: boolean): void => {
    crowdAwake = awake
  }
  const setAlpha = (alpha: number): void => {
    fade = Math.max(0, Math.min(1, alpha))
    writeFade()
  }
  apply(0)

  return { group, rigs, effects, crowd, version, apply, setCrowd, setAlpha }
}
