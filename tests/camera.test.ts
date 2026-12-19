import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CameraRig, orbitOffset, panBasis } from '../src/engine/camera'

describe('orbitOffset', () => {
  it('preserves distance from the focus', () => {
    for (const azimuth of [0, 1, 2.5]) {
      for (const elevation of [0, 0.5, 1.2]) {
        const offset = orbitOffset(azimuth, elevation, 40)
        expect(Math.hypot(offset.x, offset.y, offset.z)).toBeCloseTo(40, 6)
      }
    }
  })

  it('maps azimuth/elevation onto the expected axes', () => {
    const front = orbitOffset(0, 0, 10)
    expect(front.z).toBeCloseTo(10, 6)
    expect(front.x).toBeCloseTo(0, 6)
    expect(front.y).toBeCloseTo(0, 6)

    const right = orbitOffset(Math.PI / 2, 0, 10)
    expect(right.x).toBeCloseTo(10, 6)
    expect(right.z).toBeCloseTo(0, 6)

    const up = orbitOffset(0, Math.PI / 2, 10)
    expect(up.y).toBeCloseTo(10, 6)
  })
})

describe('panBasis', () => {
  it('returns orthogonal unit vectors on the ground plane', () => {
    const { right, forward } = panBasis(1.1)
    expect(right.y).toBe(0)
    expect(forward.y).toBe(0)
    expect(right.length()).toBeCloseTo(1, 6)
    expect(forward.length()).toBeCloseTo(1, 6)
    expect(right.dot(forward)).toBeCloseTo(0, 6)
  })
})

describe('CameraRig', () => {
  it('clamps zoom within bounds', () => {
    const rig = new CameraRig()
    rig.reset(40)
    for (let i = 0; i < 60; i += 1) rig.zoom(1)
    expect(rig.distance).toBeGreaterThanOrEqual(4)
    for (let i = 0; i < 80; i += 1) rig.zoom(-1)
    expect(rig.distance).toBeLessThanOrEqual(220)
  })

  it('strafe pans the focus away from the tracked target', () => {
    const rig = new CameraRig()
    rig.reset(40)
    const target = new THREE.Vector3(0, 0, 0)
    const before = rig.focus(target).clone()
    rig.strafe(5, 0)
    expect(rig.focus(target).distanceTo(before)).toBeGreaterThan(0)
  })

  it('reset clears pan and restores orientation', () => {
    const rig = new CameraRig()
    rig.reset(40)
    rig.strafe(5, 5)
    rig.zoom(-3)
    rig.rotate(2)
    rig.reset(40)
    const target = new THREE.Vector3(1, 2, 3)
    expect(rig.focus(target).distanceTo(target)).toBeCloseTo(0, 6)
  })

  it('position sits at the orbit distance from the focus', () => {
    const rig = new CameraRig()
    rig.reset(40)
    const target = new THREE.Vector3(5, 0, -3)
    const focus = rig.focus(target)
    expect(rig.position(target).distanceTo(focus)).toBeCloseTo(rig.distance, 6)
  })
})
