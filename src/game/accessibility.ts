/**
 * Accessibility preferences (F10): colour-blind-safe player colours and
 * reduced motion for the camera move and the wrestling show.
 *
 * Pure settings + guarded localStorage persistence (same pattern as the
 * sound and tutorial preferences). Defaults keep the standard look, so
 * existing screens and visual references do not change.
 */
import { safeGetItem, safeSetItem } from './tutorial'
import type { SimpleStorage } from './tutorial'

export type ColourMode = 'standard' | 'colour-blind'

export const COLOUR_MODE_KEY = 'wembly.colourMode'
export const REDUCED_MOTION_KEY = 'wembly.reducedMotion'

let cachedColourMode: ColourMode | null = null
let cachedReducedMotion: boolean | null = null

/** Read the saved colour mode (anything except 'colour-blind' is standard). */
export function readColourMode(storage?: SimpleStorage | null): ColourMode {
  return safeGetItem(COLOUR_MODE_KEY, storage) === 'colour-blind' ? 'colour-blind' : 'standard'
}

/** Persist the colour mode. */
export function writeColourMode(mode: ColourMode, storage?: SimpleStorage | null): void {
  safeSetItem(COLOUR_MODE_KEY, mode, storage)
}

/** Current colour mode (cached after the first read). */
export function colourMode(): ColourMode {
  if (cachedColourMode === null) cachedColourMode = readColourMode()
  return cachedColourMode
}

/** True while the colour-blind-safe player palette is selected. */
export function colourBlindOn(): boolean {
  return colourMode() === 'colour-blind'
}

/** Set and persist the colour mode. Returns the new boolean state. */
export function setColourBlind(on: boolean, storage?: SimpleStorage | null): boolean {
  cachedColourMode = on ? 'colour-blind' : 'standard'
  writeColourMode(cachedColourMode, storage)
  return on
}

/** Toggle and persist the colour mode. Returns the new boolean state. */
export function toggleColourBlind(storage?: SimpleStorage | null): boolean {
  return setColourBlind(!colourBlindOn(), storage)
}

/** Read the saved reduced-motion switch (default off). */
export function readReducedMotion(storage?: SimpleStorage | null): boolean {
  return safeGetItem(REDUCED_MOTION_KEY, storage) === 'on'
}

/** Persist the reduced-motion switch. */
export function writeReducedMotion(on: boolean, storage?: SimpleStorage | null): void {
  safeSetItem(REDUCED_MOTION_KEY, on ? 'on' : 'off', storage)
}

/** True while reduced motion is selected (cached after the first read). */
export function reducedMotionOn(): boolean {
  if (cachedReducedMotion === null) cachedReducedMotion = readReducedMotion()
  return cachedReducedMotion
}

/** Set and persist the reduced-motion switch. Returns the new state. */
export function setReducedMotion(on: boolean, storage?: SimpleStorage | null): boolean {
  cachedReducedMotion = Boolean(on)
  writeReducedMotion(cachedReducedMotion, storage)
  return cachedReducedMotion
}

/** Toggle and persist the reduced-motion switch. Returns the new state. */
export function toggleReducedMotion(storage?: SimpleStorage | null): boolean {
  return setReducedMotion(!reducedMotionOn(), storage)
}

/** Button label for the colour mode switch. */
export function colourModeLabel(on: boolean): string {
  return `PLAYER COLOURS: ${on ? 'COLOUR-BLIND SAFE' : 'STANDARD'}`
}

/** Button label for the reduced-motion switch. */
export function motionLabel(on: boolean): string {
  return `MOTION: ${on ? 'REDUCED' : 'FULL'}`
}

/** Clear the cached preferences (tests only). */
export function resetAccessibilityForTests(): void {
  cachedColourMode = null
  cachedReducedMotion = null
}
