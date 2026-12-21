/**
 * In-world wrestling stage for the Big Tree event (B8).
 *
 * Reuses the spectacle puppets, effects and move choreography, fixed to
 * version 05 (SmackDown Finishers). The stage sits in front of the Big Tree
 * with its back to the tree, so the default game camera sees the action.
 */
import * as THREE from 'three'
import { createWrestler } from '../wrestling-spectacle/puppet'
import { createBunting, createCornerPost } from '../wrestling-spectacle/props'
import { applySpectacle, getSpectacleVersion } from '../wrestling-spectacle/variants'
import type { RigPair, SpectacleEffects, SpectacleVersion } from '../wrestling-spectacle/variants'

/** Spectacle version used by the main game wrestling event. */
export const WRESTLING_SPECTACLE_ID = 'finishers' as const

/** Offset of the tree prop behind the action in the spectacle scene. */
export const STAGE_TREE_OFFSET = 3.2

/** Version 05 timeline end of the opening build-up (entrance, tie-up, corner climb). */
export const STAGE_INTRO_END = 5.2

export type FinisherClip = { from: number; to: number }

/**
 * Finisher clips of version 05, in order. One clip plays at each round end.
 * Times are cut just before the next beat so the hold frame keeps its label.
 */
export const STAGE_FINISHER_CLIPS: readonly FinisherClip[] = [
  { from: 5.2, to: 6.99 },
  { from: 7.0, to: 10.79 },
  { from: 10.8, to: 13.29 },
]

export type WrestlingStage = {
  group: THREE.Group
  rigs: RigPair
  effects: SpectacleEffects
  version: SpectacleVersion
  /** Pose both wrestlers and update the dust/shockwave effects at time t. */
  apply: (t: number) => void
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

  const apply = (t: number): void => {
    applySpectacle(WRESTLING_SPECTACLE_ID, t, rigs, effects)
  }
  apply(0)

  return { group, rigs, effects, version, apply }
}
