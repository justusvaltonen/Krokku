/**
 * Jump-clearance overlay (B7).
 *
 * For a selected `fallen-tree-with-jump` the editor draws a translucent
 * vertical measurement column at the trunk showing the exact world threshold
 * the ball's bottom must reach for Test Play physics to clear the log, plus a
 * numeric label. The threshold mirrors `game.ts` exactly:
 *
 *   threshold = properties.jumpClearance × transform.scale
 *   (raw must be finite and > 0 — otherwise the game treats the log as
 *    uncrossable: `clearance: null` → the ball always collides)
 *
 * The indicator is purely visual — it lives outside every picking root, so it
 * can never be mistaken for (or behave as) a collidable object, and it hides
 * as soon as the object is deselected or the overlay toggle is off.
 */

import * as THREE from 'three'
import type { CourseObject } from '../game/world'
import { makeTextSprite } from '../game/render'

/** Only this type carries a jump clearance. */
export function isJumpObject(obj: CourseObject | null | undefined): boolean {
  return obj?.type === 'fallen-tree-with-jump'
}

/** Raw authored `jumpClearance` in metres; null when missing/invalid (never clears). */
export function rawJumpClearance(obj: CourseObject): number | null {
  const raw = Number(obj.properties.jumpClearance)
  return Number.isFinite(raw) && raw > 0 ? raw : null
}

/** World-space threshold in metres (raw × scale); null when the log can never be cleared. */
export function jumpThreshold(obj: CourseObject): number | null {
  const raw = rawJumpClearance(obj)
  if (raw === null) return null
  return raw * (obj.transform.scale || 1)
}

/** Numeric label shared by the 3-D sprite and the inspector legend. */
export function jumpThresholdLabel(obj: CourseObject): string {
  const raw = rawJumpClearance(obj)
  if (raw === null) return 'ALWAYS COLLIDES — no jump clearance'
  const scale = obj.transform.scale || 1
  const base = `≥ ${(raw * scale).toFixed(2)} m`
  return Math.abs(scale - 1) < 1e-6 ? base : `${base} (${raw.toFixed(2)} × ${scale.toFixed(2)})`
}

/** Visibility rule: only for a selected jump object, and only with the overlay on. */
export function jumpOverlayVisible(selected: CourseObject | null, overlayOn: boolean): boolean {
  return overlayOn && isJumpObject(selected)
}

type LabelFactory = (text: string, color: string) => THREE.Sprite

export type JumpIndicator = {
  /** Positioned by the editor at the object's ground point. */
  readonly group: THREE.Group
  /** Apply a new world threshold (null = never clears); rebuilds the label only when its text changes. */
  setThreshold(threshold: number | null, labelText: string): void
  dispose(): void
}

const MINT = 0x8be8af
const GOLD = 0xffd35c
const RED = 0xff6b5e

/**
 * Translucent measurement column + ground/base rings + numeric sprite label.
 * `makeLabel` is injectable so the geometry is testable without a DOM.
 */
export function createJumpIndicator(makeLabel: LabelFactory = makeTextSprite): JumpIndicator {
  const group = new THREE.Group()
  group.name = 'jump-indicator'

  // Vertical column: two crossed unit-height planes, scaled to the threshold.
  const columnMaterial = new THREE.MeshBasicMaterial({
    color: MINT,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const column = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1), columnMaterial)
  column.position.y = 0.5
  group.add(column)
  const columnCross = new THREE.Mesh(column.geometry, columnMaterial)
  columnCross.position.y = 0.5
  columnCross.rotation.y = Math.PI / 2
  group.add(columnCross)

  // Ground base ring + threshold cap ring (both read well from top-down too).
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: GOLD,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const base = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 32), ringMaterial)
  base.rotation.x = -Math.PI / 2
  base.position.y = 0.03
  base.name = 'base'
  group.add(base)
  const cap = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 32), ringMaterial)
  cap.rotation.x = -Math.PI / 2
  cap.position.y = 0.5
  cap.name = 'cap'
  group.add(cap)

  let label: THREE.Sprite | null = null
  let labelText = ''

  const setThreshold = (threshold: number | null, text: string): void => {
    const height = threshold === null ? 1.1 : Math.max(0.05, threshold)
    column.scale.y = height
    columnCross.scale.y = height
    cap.position.y = height + 0.02
    columnMaterial.color.setHex(threshold === null ? RED : MINT)
    if (text !== labelText || !label) {
      label?.material.map?.dispose()
      label?.material.dispose()
      label?.removeFromParent()
      label = makeLabel(text, threshold === null ? '#ff9a90' : '#ffe2b0')
      label.name = 'label'
      label.scale.set(3.4, 0.85, 1)
      group.add(label)
      labelText = text
    }
    label.position.y = height + 0.65
  }

  const dispose = (): void => {
    column.geometry.dispose()
    base.geometry.dispose()
    cap.geometry.dispose()
    columnMaterial.dispose()
    ringMaterial.dispose()
    if (label) {
      label.material.map?.dispose()
      label.material.dispose()
      label.removeFromParent()
      label = null
    }
    group.removeFromParent()
  }

  return { group, setThreshold, dispose }
}
