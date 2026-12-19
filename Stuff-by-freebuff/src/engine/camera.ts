import * as THREE from 'three'

/** Free camera rig: orbit around a focus point, zoom, and strafe/pan the focus.
 * The focus follows the ball plus a user pan offset, so the view tracks play while
 * still letting you swing around and inspect the field. */

export type CameraRigConfig = {
  minDistance: number
  maxDistance: number
  minElevation: number
  maxElevation: number
  rotateStep: number
  zoomFactor: number
  strafeStep: number
}

export const DEFAULT_CAMERA_RIG: CameraRigConfig = {
  minDistance: 4,
  maxDistance: 220,
  minElevation: 0.12,
  maxElevation: 1.45,
  rotateStep: 0.09,
  zoomFactor: 0.9,
  strafeStep: 1.6,
}

/** World-space offset from the focus to the camera for a spherical orbit. */
export function orbitOffset(azimuth: number, elevation: number, distance: number): { x: number; y: number; z: number } {
  const horizontal = Math.cos(elevation) * distance
  return {
    x: Math.sin(azimuth) * horizontal,
    y: Math.sin(elevation) * distance,
    z: Math.cos(azimuth) * horizontal,
  }
}

/** Flat (y=0) camera basis at a given azimuth. `forward` points from camera toward focus. */
export function panBasis(azimuth: number): { right: THREE.Vector3; forward: THREE.Vector3 } {
  const forward = new THREE.Vector3(-Math.sin(azimuth), 0, -Math.cos(azimuth))
  const right = new THREE.Vector3(-forward.z, 0, forward.x)
  return { right, forward }
}

export class CameraRig {
  azimuth = Math.PI
  elevation = 0.6
  distance = 40
  private readonly pan = new THREE.Vector3()

  constructor(private readonly config: CameraRigConfig = DEFAULT_CAMERA_RIG) {}

  reset(defaultDistance: number): void {
    this.azimuth = Math.PI
    this.elevation = 0.6
    this.distance = THREE.MathUtils.clamp(defaultDistance, this.config.minDistance, this.config.maxDistance)
    this.pan.set(0, 0, 0)
  }

  rotate(delta: number): void {
    this.azimuth += delta * this.config.rotateStep
  }

  /** Positive zooms in (reduces distance). */
  zoom(amount: number): void {
    const factor = amount > 0 ? this.config.zoomFactor : 1 / this.config.zoomFactor
    const steps = Math.min(Math.abs(amount), 4)
    for (let i = 0; i < steps; i += 1) this.distance *= factor
    this.distance = THREE.MathUtils.clamp(this.distance, this.config.minDistance, this.config.maxDistance)
  }

  elevate(delta: number): void {
    this.elevation = THREE.MathUtils.clamp(this.elevation + delta * 0.06, this.config.minElevation, this.config.maxElevation)
  }

  /** Drag-based orbit with raw (already-scaled) deltas. */
  orbit(deltaAzimuth: number, deltaElevation: number): void {
    this.azimuth += deltaAzimuth
    this.elevation = THREE.MathUtils.clamp(this.elevation + deltaElevation, this.config.minElevation, this.config.maxElevation)
  }

  /** Pan the focus: positive `rightAmount` moves the view right, positive `forwardAmount` dollies toward the aim. */
  strafe(rightAmount: number, forwardAmount: number): void {
    const { right, forward } = panBasis(this.azimuth)
    const scale = this.config.strafeStep * (this.distance / 40)
    this.pan.addScaledVector(right, rightAmount * scale)
    this.pan.addScaledVector(forward, forwardAmount * scale)
  }

  /** Camera position given the tracked target (e.g. ball position). */
  position(target: THREE.Vector3): THREE.Vector3 {
    const focus = target.clone().add(this.pan)
    const offset = orbitOffset(this.azimuth, this.elevation, this.distance)
    return focus.add(new THREE.Vector3(offset.x, offset.y, offset.z))
  }

  focus(target: THREE.Vector3): THREE.Vector3 {
    return target.clone().add(this.pan)
  }
}
