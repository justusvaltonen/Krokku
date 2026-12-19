/**
 * Illustrated hitting styles (BACKLOG B10).
 *
 * Pure data + math — no Three.js, no DOM. Each style is a typed entry that
 * carries:
 *   - a readable label + one-line hint,
 *   - an illustrated placeholder pose (inline SVG, `currentColor` so the HUD
 *     can tint it with the active player's club colour),
 *   - the striker's stance offset beside the ball (aim frame) and the mallet
 *     pivot (hand) offset inside the character — together these change the
 *     visible swing without touching the club's identity colours,
 *   - bounded swing kinematics (wind-up scale, through-ball scale, duration,
 *     a bounded lateral "whip" for the exaggerated style),
 *   - bounded deterministic shot modifiers (speed multiplier + extra spread).
 *
 * Physics stays bounded and deterministic by construction: modifiers only
 * scale the already-computed launch speed and add a small bounded angle
 * delta through the same random channel the tamper uses. Styles can never
 * bypass tree collisions, jump clearance, gate rules or boundaries — they
 * are applied at launch only; every downstream rule is shared code.
 */

import { chargeWindup, swingRotation, STRIKE_CONTACT_POINT, STRIKE_DURATION } from './aim'

export type HittingStyleId = 'one-hand' | 'between-legs' | 'between-legs-reversed' | 'golf-putt' | 'whipping'

export type HittingStyle = {
  id: HittingStyleId
  label: string
  hint: string
  /** Illustrated placeholder pose (inline SVG using currentColor). */
  poseSvg: string
  /** Mirrored styles swing from the other side of the ball (stance + hand x flip). */
  mirrored: boolean
  /** Striker stance offset from the ball in the aim frame (x = right, z = behind). */
  stance: { x: number; z: number }
  /** Mallet pivot offset within the character group (see render.ts createCharacter). */
  hand: { x: number; y: number; z: number }
  swing: {
    /** Scales the charge wind-up rotation (0 rest .. MAX_WINDUP at full charge). */
    windupScale: number
    /** Scales the forward (negative) part of the swing — how far it drives through. */
    throughScale: number
    /** Total swing duration multiplier (contact stays at the same fraction). */
    durationScale: number
    /** Bounded lateral mallet roll during the swing (radians) — the "whip". */
    lateralRad: number
  }
  physics: {
    /** Launch speed multiplier (bounded). */
    speedMul: number
    /** Extra deterministic spread in radians, drawn through the injected roll. */
    extraSpreadRad: number
  }
}

/** Defensive bounds — registry values are trusted, but getters re-clamp so a
 *  bad value can never leak an unbounded shot or a NaN pose. */
export const STYLE_BOUNDS = {
  windupScale: [0.4, 1.4],
  throughScale: [0.7, 1.3],
  durationScale: [0.8, 1.3],
  lateralRad: [0, 0.36],
  speedMul: [0.94, 1.12],
  extraSpreadRad: [0, 0.06],
  stanceX: [-0.6, 0.6],
  stanceZ: [-0.95, -0.2],
} as const

const POSE = (body: string): string =>
  `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">${body}</svg>`

export const HITTING_STYLES: Record<HittingStyleId, HittingStyle> = {
  'one-hand': {
    id: 'one-hand',
    label: 'One-Hand',
    hint: 'Classic one-handed swing. Honest, balanced, no tricks.',
    poseSvg: POSE(
      '<circle cx="20" cy="9" r="3.4"/><path d="M20 12.4v11m0 0-4.5 9m4.5-9 4.5 8M20 16l7-3.5"/><path d="M31 8v13" stroke-width="3"/><path d="M28.5 21h5"/>',
    ),
    mirrored: false,
    stance: { x: 0.3, z: -0.55 },
    hand: { x: -0.3, y: 0.95, z: 0.2 },
    swing: { windupScale: 1, throughScale: 1, durationScale: 1, lateralRad: 0 },
    physics: { speedMul: 1, extraSpreadRad: 0 },
  },
  'between-legs': {
    id: 'between-legs',
    label: 'Between-Legs',
    hint: 'Club drops between the legs — low hands, tidy contact.',
    poseSvg: POSE(
      '<circle cx="22" cy="9" r="3.4"/><path d="M22 12.4v10m0 0-5.5 10m5.5-10 5.5 10M22 15l-6 4"/><path d="M22 22v14" stroke-width="3"/><path d="M19.5 36h5"/>',
    ),
    mirrored: false,
    stance: { x: 0.12, z: -0.5 },
    hand: { x: -0.12, y: 0.72, z: 0.24 },
    swing: { windupScale: 0.85, throughScale: 1.05, durationScale: 1, lateralRad: 0 },
    physics: { speedMul: 1, extraSpreadRad: 0.01 },
  },
  'between-legs-reversed': {
    id: 'between-legs-reversed',
    label: 'Between-Legs Reversed',
    hint: 'The same trick swung backhand — stance and club mirror across the ball line.',
    poseSvg: POSE(
      '<g transform="translate(48 0) scale(-1 1)"><circle cx="22" cy="9" r="3.4"/><path d="M22 12.4v10m0 0-5.5 10m5.5-10 5.5 10M22 15l-6 4"/><path d="M22 22v14" stroke-width="3"/><path d="M19.5 36h5"/></g><path d="M8 40h32" stroke-dasharray="3 4" stroke-width="1.6"/>',
    ),
    mirrored: true,
    stance: { x: 0.12, z: -0.5 },
    hand: { x: -0.12, y: 0.72, z: 0.24 },
    swing: { windupScale: 0.85, throughScale: 1.05, durationScale: 1, lateralRad: 0 },
    physics: { speedMul: 1, extraSpreadRad: 0.015 },
  },
  'golf-putt': {
    id: 'golf-putt',
    label: 'Golf Putt',
    hint: 'Low two-handed pendulum. Softer, straighter, shorter.',
    poseSvg: POSE(
      '<circle cx="16" cy="11" r="3.4"/><path d="M16 14.4v9m0 0-3 11m3-11 3 11M16 17l6.5 3.5"/><path d="M26 36 38 21" stroke-width="3"/><path d="M36 22l4-2"/>',
    ),
    mirrored: false,
    stance: { x: 0.26, z: -0.42 },
    hand: { x: -0.26, y: 0.62, z: 0.26 },
    swing: { windupScale: 0.45, throughScale: 0.8, durationScale: 1.15, lateralRad: 0 },
    physics: { speedMul: 0.96, extraSpreadRad: 0 },
  },
  whipping: {
    id: 'whipping',
    label: 'Whipping',
    hint: 'Exaggerated wind-up and a lateral whip — biggest carry, widest miss.',
    poseSvg: POSE(
      '<circle cx="18" cy="10" r="3.4"/><path d="M18 13.4v10m0 0-4 10m4-10 5 9M18 17l8-5"/><path d="M33 6c4 5 3 12-2 16" stroke-width="3"/><path d="M28 21l3.5 1.5M28 21l1-3.6"/>',
    ),
    mirrored: false,
    stance: { x: 0.34, z: -0.62 },
    hand: { x: -0.3, y: 1.05, z: 0.16 },
    swing: { windupScale: 1.3, throughScale: 1.2, durationScale: 0.92, lateralRad: 0.3 },
    physics: { speedMul: 1.1, extraSpreadRad: 0.05 },
  },
}

/** Canonical order used by the HUD cycler and tests. */
export const HITTING_STYLE_IDS: HittingStyleId[] = [
  'one-hand',
  'between-legs',
  'between-legs-reversed',
  'golf-putt',
  'whipping',
]

export const DEFAULT_HITTING_STYLE: HittingStyleId = 'one-hand'

/** Look up a style; unknown ids (e.g. old drafts) fall back to the default. */
export function hittingStyle(id: string): HittingStyle {
  return HITTING_STYLES[id as HittingStyleId] ?? HITTING_STYLES[DEFAULT_HITTING_STYLE]
}

/** Next style in canonical cycle order (wraps). */
export function nextHittingStyle(currentId: string): HittingStyle {
  const index = HITTING_STYLE_IDS.indexOf(currentId as HittingStyleId)
  return HITTING_STYLES[HITTING_STYLE_IDS[(index + 1) % HITTING_STYLE_IDS.length]]
}

/** Effective stance beside the ball (mirrored styles swing from the other side). */
export function styleStance(style: HittingStyle): { x: number; z: number } {
  const m = style.mirrored ? -1 : 1
  return {
    x: clamp(style.stance.x * m, -0.6, 0.6),
    z: clamp(style.stance.z, STYLE_BOUNDS.stanceZ[0], STYLE_BOUNDS.stanceZ[1]),
  }
}

/** Mallet pivot offset within the character (hand x mirrors with the stance). */
export function styleHand(style: HittingStyle): { x: number; y: number; z: number } {
  const m = style.mirrored ? -1 : 1
  return { x: style.hand.x * m, y: style.hand.y, z: style.hand.z }
}

/** Swing duration + ball-contact delay for a style (contact stays at the same
 *  fraction of the swing so the hit always matches the animation). */
export function styleTiming(style: HittingStyle): { duration: number; contactDelay: number } {
  const duration = STRIKE_DURATION * clamp(style.swing.durationScale, ...STYLE_BOUNDS.durationScale)
  return { duration, contactDelay: duration * STRIKE_CONTACT_POINT }
}

/** Mallet rotation while charging: rest → scaled wind-up at full charge. */
export function styleChargeWindup(style: HittingStyle, power01: number): number {
  return clamp(chargeWindup(power01) * clamp(style.swing.windupScale, ...STYLE_BOUNDS.windupScale), 0, 2.4)
}

/** Mallet rotation through a strike: the forward (negative) drive is scaled by
 *  the style so some strokes whip further through than others. Deterministic
 *  and bounded; the contact fraction is unchanged. */
export function styleSwingRotation(style: HittingStyle, t: number, windup: number): number {
  const base = swingRotation(t, windup)
  const scaled = base < 0 ? base * clamp(style.swing.throughScale, ...STYLE_BOUNDS.throughScale) : base
  return clamp(scaled, -1.6, 2.4)
}

/** Bounded lateral mallet roll (radians) during a strike — 0 outside the swing
 *  and for styles without a whip. Peaks mid-swing. */
export function styleLateralRoll(style: HittingStyle, t: number): number {
  const amplitude = clamp(style.swing.lateralRad, ...STYLE_BOUNDS.lateralRad)
  if (amplitude === 0) return 0
  const p = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0))
  // Exact zeros at the swing ends (sin(π) is only ~1e-17 in float).
  if (p === 0 || p === 1) return 0
  return amplitude * Math.sin(p * Math.PI)
}

/** Bounded deterministic shot modifiers for a launch. `roll01` is injected so
 *  tests and replays are reproducible; the same roll always yields the same
 *  delta. Spread is signed, symmetric and capped by STYLE_BOUNDS.extraSpreadRad. */
export function styleShotModifiers(
  style: HittingStyle,
  roll01: number,
): { speedMul: number; angleDeltaRad: number } {
  const speedMul = clamp(style.physics.speedMul, ...STYLE_BOUNDS.speedMul)
  const spread = clamp(style.physics.extraSpreadRad, ...STYLE_BOUNDS.extraSpreadRad)
  const roll = Number.isFinite(roll01) ? Math.max(0, Math.min(1, roll01)) : 0.5
  return { speedMul, angleDeltaRad: (roll - 0.5) * 2 * spread }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min))
}
