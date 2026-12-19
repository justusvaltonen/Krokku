import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  DEFAULT_HITTING_STYLE,
  HITTING_STYLES,
  HITTING_STYLE_IDS,
  STYLE_BOUNDS,
  hittingStyle,
  nextHittingStyle,
  styleChargeWindup,
  styleHand,
  styleLateralRoll,
  styleShotModifiers,
  styleStance,
  styleSwingRotation,
  styleTiming,
} from '../src/game/hittingStyles'
import type { HittingStyleId } from '../src/game/hittingStyles'
import { computeLaunch } from '../src/game/shotLaunch'
import { MAX_WINDUP, STRIKE_CONTACT_POINT, STRIKE_DURATION } from '../src/game/aim'
import { CONFIG } from '../src/game/config'
import { clubIdentity } from '../src/game/club'
import { createCharacter } from '../src/game/render'
import type { WemblyCourse } from '../src/game/world'

// --- fixture ---------------------------------------------------------------

const BALL_R = CONFIG.player.ballRadius

const course: WemblyCourse = {
  version: 1,
  name: 'Style fixture',
  bounds: { width: 120, depth: 80 },
  seed: 7,
  grassHeight: 0.9,
  valley: { x: 0.5, z: 0.5, width: 0.6, depth: 0.6, fixed: true },
  objects: [],
  orderedGates: [],
}

const ALL_IDS = HITTING_STYLE_IDS

// --- registry completeness (B10) -------------------------------------------

describe('hitting-style registry (B10)', () => {
  it('defines exactly the five requested styles in canonical order', () => {
    expect(ALL_IDS).toEqual(['one-hand', 'between-legs', 'between-legs-reversed', 'golf-putt', 'whipping'])
    expect(Object.keys(HITTING_STYLES).sort()).toEqual([...ALL_IDS].sort())
    expect(DEFAULT_HITTING_STYLE).toBe('one-hand')
  })

  it('every style has a readable label, a hint and an illustrated pose', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      expect(style.id).toBe(id)
      expect(style.label.length).toBeGreaterThan(3)
      expect(style.hint.length).toBeGreaterThan(10)
      // Pose is an inline SVG illustration (placeholder art, non-graphic).
      expect(style.poseSvg).toContain('<svg')
      expect(style.poseSvg).toContain('viewBox')
    }
  })

  it('every pose illustration uses currentColor so the club identity tints it', () => {
    for (const id of ALL_IDS) {
      expect(HITTING_STYLES[id].poseSvg).toContain('currentColor')
      // No hardcoded player colours baked into the pose art.
      expect(HITTING_STYLES[id].poseSvg).not.toMatch(/#[0-9a-fA-F]{6}/)
    }
  })

  it('unknown style ids (old drafts) fall back to the default', () => {
    expect(hittingStyle('nope').id).toBe('one-hand')
    expect(hittingStyle('').id).toBe('one-hand')
  })

  it('cycles through all five styles and wraps', () => {
    const seen: HittingStyleId[] = [DEFAULT_HITTING_STYLE]
    let current: string = DEFAULT_HITTING_STYLE
    for (let i = 0; i < ALL_IDS.length - 1; i += 1) {
      const next = nextHittingStyle(current)
      seen.push(next.id)
      current = next.id
    }
    expect(seen).toEqual(ALL_IDS)
    // One more step wraps back to the start.
    expect(nextHittingStyle(current).id).toBe(ALL_IDS[0])
  })
})

// --- reversed-style identity -------------------------------------------------

describe('reversed-style identity (B10)', () => {
  it('only between-legs-reversed is mirrored', () => {
    const mirrored = ALL_IDS.filter(id => HITTING_STYLES[id].mirrored)
    expect(mirrored).toEqual(['between-legs-reversed'])
  })

  it('the reversed variant mirrors stance and hand across the ball line', () => {
    const fwd = HITTING_STYLES['between-legs']
    const rev = HITTING_STYLES['between-legs-reversed']
    expect(styleStance(rev).x).toBeCloseTo(-styleStance(fwd).x, 10)
    expect(styleStance(rev).z).toBeCloseTo(styleStance(fwd).z, 10)
    expect(styleHand(rev).x).toBeCloseTo(-styleHand(fwd).x, 10)
    expect(styleHand(rev).y).toBeCloseTo(styleHand(fwd).y, 10)
    // Kinematics stay in family: only the side flips, the swing itself matches.
    expect(rev.swing).toEqual(fwd.swing)
  })

  it('non-mirrored styles keep the classic right-side stance', () => {
    for (const id of ALL_IDS.filter(id => !HITTING_STYLES[id].mirrored)) {
      expect(styleStance(HITTING_STYLES[id]).x).toBeGreaterThan(0)
      expect(styleHand(HITTING_STYLES[id]).x).toBeLessThan(0)
    }
    // Stance + hand cancel: the mallet sweep plane still passes through the
    // ball. Whipping keeps a small deliberate offset for its lateral arc —
    // bounded well under the ball radius, so contact is still made.
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      const residual = Math.abs(styleStance(style).x + styleHand(style).x)
      if (id === 'whipping') expect(residual).toBeGreaterThan(0)
      else expect(residual).toBeCloseTo(0, 10)
      expect(residual).toBeLessThan(BALL_R)
    }
  })
})

// --- preview selection --------------------------------------------------------

describe('preview selection (B10)', () => {
  it('preview data (label, hint, pose) is stable per style and distinct across styles', () => {
    const labels = ALL_IDS.map(id => HITTING_STYLES[id].label)
    expect(new Set(labels).size).toBe(ALL_IDS.length)
    const poses = ALL_IDS.map(id => HITTING_STYLES[id].poseSvg)
    expect(new Set(poses).size).toBe(ALL_IDS.length)
  })

  it('swinging mirrored keeps the same contact fraction (hit still matches animation)', () => {
    for (const id of ALL_IDS) {
      const { duration, contactDelay } = styleTiming(HITTING_STYLES[id])
      expect(duration).toBeGreaterThan(0)
      expect(contactDelay / duration).toBeCloseTo(STRIKE_CONTACT_POINT, 10)
      expect(duration).toBeLessThanOrEqual(STRIKE_DURATION * STYLE_BOUNDS.durationScale[1])
    }
  })

  it('charge wind-up stays bounded for any charge input', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      for (const power of [0, 0.5, 1, 1.5, Number.NaN]) {
        const windup = styleChargeWindup(style, power)
        expect(Number.isFinite(windup)).toBe(true)
        expect(windup).toBeGreaterThanOrEqual(0)
        expect(windup).toBeLessThanOrEqual(2.4)
      }
      // Full charge never exceeds MAX_WINDUP by more than its scale bound.
      expect(styleChargeWindup(style, 1)).toBeLessThanOrEqual(MAX_WINDUP * STYLE_BOUNDS.windupScale[1])
    }
  })

  it('swing rotation is finite and bounded across the whole swing', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      for (let t = 0; t <= 1.0001; t += 0.01) {
        const rot = styleSwingRotation(style, t, MAX_WINDUP)
        expect(Number.isFinite(rot)).toBe(true)
        expect(rot).toBeGreaterThanOrEqual(-1.6)
        expect(rot).toBeLessThanOrEqual(2.4)
      }
    }
  })
})

// --- color propagation ---------------------------------------------------------

describe('color propagation (B10)', () => {
  it('styles carry no colours — identity stays sourced from the club registry', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      // No colour fields on the style itself…
      expect(Object.keys(style)).not.toContain('color')
      expect(Object.keys(style.physics)).not.toContain('color')
      // …and no hex colours baked into the pose art (it uses currentColor).
      expect(style.poseSvg).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    }
  })

  it('the active club renders in the player identity colour for every style pose', () => {
    for (const playerId of ['generic', 'rest-api', 'crazyjew666', 'ukko', 'garden-hippy']) {
      const identity = clubIdentity(playerId)
      const character = createCharacter(new THREE.Scene(), 0, 0, course, identity)
      const club = character.userData.club as Record<string, THREE.Mesh>
      for (const part of ['grip', 'accent', 'marker']) {
        const hex = (club[part].material as THREE.MeshStandardMaterial).color.getHex()
        expect(hex).toBe(identity[part === 'grip' ? 'gripColor' : part === 'accent' ? 'shaftAccentColor' : 'headMarkerColor'])
      }
      // Choosing a style moves the mallet pivot only — never the colours.
      const mallet = character.userData.mallet as THREE.Group
      for (const id of ALL_IDS) {
        const hand = styleHand(HITTING_STYLES[id])
        mallet.position.set(hand.x, hand.y, hand.z)
        const hex = (club.grip.material as THREE.MeshStandardMaterial).color.getHex()
        expect(hex).toBe(identity.gripColor)
      }
    }
  })
})

// --- shot-rule compatibility -----------------------------------------------------

describe('shot-rule compatibility (B10/B11)', () => {
  it('style modifiers are bounded, deterministic, and symmetric in spread', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      for (const roll of [0, 0.25, 0.5, 0.75, 1]) {
        const mods = styleShotModifiers(style, roll)
        expect(mods.speedMul).toBeGreaterThanOrEqual(STYLE_BOUNDS.speedMul[0])
        expect(mods.speedMul).toBeLessThanOrEqual(STYLE_BOUNDS.speedMul[1])
        expect(Math.abs(mods.angleDeltaRad)).toBeLessThanOrEqual(STYLE_BOUNDS.extraSpreadRad[1])
        // Same roll → same modifiers (deterministic).
        expect(styleShotModifiers(style, roll)).toEqual(mods)
      }
      // Symmetric around the aim line: roll 0 and roll 1 cancel, 0.5 is straight.
      expect(styleShotModifiers(style, 0).angleDeltaRad).toBeCloseTo(-styleShotModifiers(style, 1).angleDeltaRad, 12)
      expect(styleShotModifiers(style, 0.5).angleDeltaRad).toBe(0)
    }
  })

  it('garbage rolls never produce unbounded output', () => {
    for (const bad of [Number.NaN, Infinity, -3, 42]) {
      const mods = styleShotModifiers(HITTING_STYLES.whipping, bad)
      expect(Number.isFinite(mods.angleDeltaRad)).toBe(true)
      expect(Number.isFinite(mods.speedMul)).toBe(true)
    }
  })

  it('computeLaunch stays bounded and finite for every style (max charge)', () => {
    for (const id of ALL_IDS) {
      const launch = computeLaunch({
        angle: 0.35,
        handleHeight: 1.1,
        charge: 1,
        grass: 'High',
        tamperStacks: 0,
        style: HITTING_STYLES[id],
        tamperRoll: 0.5,
        styleRoll: 0.5,
      })
      expect(Number.isFinite(launch.speed)).toBe(true)
      expect(launch.speed).toBeGreaterThan(0)
      expect(launch.speed).toBeLessThan(20)
      expect(Math.hypot(launch.direction.x, launch.direction.z)).toBeCloseTo(1, 10)
      expect(Math.abs(launch.shotAngle - 0.35)).toBeLessThanOrEqual(STYLE_BOUNDS.extraSpreadRad[1] + 1e-12)
    }
  })

  it('lateral whip is bounded, mid-swing peaked, and zero for the other styles', () => {
    for (const id of ALL_IDS) {
      const style = HITTING_STYLES[id]
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const roll = styleLateralRoll(style, t)
        expect(Math.abs(roll)).toBeLessThanOrEqual(STYLE_BOUNDS.lateralRad[1])
      }
      expect(styleLateralRoll(style, 0)).toBe(0)
      expect(styleLateralRoll(style, 1)).toBe(0)
      if (id !== 'whipping') expect(styleLateralRoll(style, 0.5)).toBe(0)
    }
    expect(styleLateralRoll(HITTING_STYLES.whipping, 0.5)).toBeGreaterThan(0)
  })

  it('golf-putt is strictly softer than one-hand, whipping strictly harder', () => {
    const base = computeLaunch({
      angle: 0,
      handleHeight: 0.2,
      charge: 0.8,
      grass: 'Lawn',
      tamperStacks: 0,
      style: HITTING_STYLES['one-hand'],
      tamperRoll: 0.5,
      styleRoll: 0.5,
    })
    const putt = computeLaunch({
      angle: 0,
      handleHeight: 0.2,
      charge: 0.8,
      grass: 'Lawn',
      tamperStacks: 0,
      style: HITTING_STYLES['golf-putt'],
      tamperRoll: 0.5,
      styleRoll: 0.5,
    })
    const whip = computeLaunch({
      angle: 0,
      handleHeight: 0.2,
      charge: 0.8,
      grass: 'Lawn',
      tamperStacks: 0,
      style: HITTING_STYLES.whipping,
      tamperRoll: 0.5,
      styleRoll: 0.5,
    })
    expect(putt.speed).toBeLessThan(base.speed)
    expect(whip.speed).toBeGreaterThan(base.speed)
  })

  it('launch ignores style when style modifiers are 1.0 / 0 (one-hand == classic)', () => {
    const style = computeLaunch({
      angle: 0.35,
      handleHeight: 0.2,
      charge: 0.8,
      grass: 'Trimmed',
      tamperStacks: 0,
      style: HITTING_STYLES['one-hand'],
      tamperRoll: 0.5,
      styleRoll: 0.5,
    })
    expect(style.shotAngle).toBeCloseTo(0.35, 12)
    expect(style.styleSpeedMul).toBe(1)
  })
})
