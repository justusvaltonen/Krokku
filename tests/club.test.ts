import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ACTIVE_PLAYER_ID, ROSTER, clubIdentity, cssColor, isClubShown, shade } from '../src/game/club'
import { createCharacter } from '../src/game/render'
import type { WemblyCourse } from '../src/game/world'

// --- fixture ---------------------------------------------------------------

const course: WemblyCourse = {
  version: 1,
  name: 'Fixture',
  bounds: { width: 120, depth: 80 },
  seed: 1,
  grassHeight: 0.9,
  valley: { x: 0.5, z: 0.5, width: 0.6, depth: 0.6, fixed: true },
  objects: [],
  orderedGates: [],
}

type ClubParts = {
  grip: THREE.Mesh
  shaft: THREE.Mesh
  accent: THREE.Mesh
  head: THREE.Mesh
  marker: THREE.Mesh
}

function partsOf(character: THREE.Group): ClubParts {
  return character.userData.club as ClubParts
}

function colorOf(mesh: THREE.Mesh): number {
  return (mesh.material as THREE.MeshStandardMaterial).color.getHex()
}

// --- roster ----------------------------------------------------------------

describe('roster (B5)', () => {
  it('is the canonical roster including MMA-Mike', () => {
    expect(ROSTER.map(p => p.id)).toEqual(['generic', 'rest-api', 'crazyjew666', 'ukko', 'garden-hippy', 'mma-mike'])
  })

  it('has unique ids, unique colours and non-empty names', () => {
    expect(new Set(ROSTER.map(p => p.id)).size).toBe(ROSTER.length)
    expect(new Set(ROSTER.map(p => p.color)).size).toBe(ROSTER.length)
    for (const player of ROSTER) expect(player.name.trim().length).toBeGreaterThan(0)
  })

  it('the active player is on the roster', () => {
    expect(ROSTER.some(p => p.id === ACTIVE_PLAYER_ID)).toBe(true)
  })
})

// --- identity --------------------------------------------------------------

describe('clubIdentity', () => {
  it('defaults to the active player', () => {
    const identity = clubIdentity()
    expect(identity.playerId).toBe(ACTIVE_PLAYER_ID)
    expect(identity.playerName).toBe(ROSTER.find(p => p.id === ACTIVE_PLAYER_ID)?.name)
  })

  it('derives an uppercase portrait initial', () => {
    expect(clubIdentity().initial).toBe('G')
    for (const player of ROSTER) {
      expect(clubIdentity(player.id).initial).toBe(player.name.charAt(0).toUpperCase())
    }
  })

  it('grip and head marker carry the identity colour; shaft accent is darker', () => {
    for (const player of ROSTER) {
      const identity = clubIdentity(player.id)
      expect(identity.color).toBe(player.color)
      expect(identity.gripColor).toBe(player.color)
      expect(identity.headMarkerColor).toBe(player.color)
      const r = (identity.shaftAccentColor >> 16) & 0xff
      const g = (identity.shaftAccentColor >> 8) & 0xff
      const b = identity.shaftAccentColor & 0xff
      expect(r).toBeLessThan((player.color >> 16) & 0xff)
      expect(g).toBeLessThanOrEqual((player.color >> 8) & 0xff)
      expect(b).toBeLessThanOrEqual(player.color & 0xff)
    }
  })

  it('css colour round-trips the hex number', () => {
    for (const player of ROSTER) {
      expect(clubIdentity(player.id).cssColor).toBe(cssColor(player.color))
      expect(clubIdentity(player.id).cssColor).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('falls back to the active player for unknown ids', () => {
    expect(clubIdentity('nobody').playerId).toBe(ACTIVE_PLAYER_ID)
  })

  it('every roster player gets a distinct css colour', () => {
    const css = ROSTER.map(p => clubIdentity(p.id).cssColor)
    expect(new Set(css).size).toBe(ROSTER.length)
  })
})

describe('shade / cssColor', () => {
  it('factor 1 is identity, factor 0 is black', () => {
    expect(shade(0x4fa3d1, 1)).toBe(0x4fa3d1)
    expect(shade(0x4fa3d1, 0)).toBe(0)
  })

  it('brightening clamps channels at 255', () => {
    expect(shade(0xffffff, 2)).toBe(0xffffff)
    expect(shade(0x808080, 2)).toBe(0xffffff)
  })

  it('non-finite factors leave the colour unchanged', () => {
    expect(shade(0x4fa3d1, Number.NaN)).toBe(0x4fa3d1)
  })

  it('cssColor zero-pads', () => {
    expect(cssColor(0x0000ff)).toBe('#0000ff')
  })
})

// --- active-vs-stowed ------------------------------------------------------

describe('isClubShown', () => {
  it('is true only for the active player', () => {
    for (const player of ROSTER) {
      expect(isClubShown(player.id)).toBe(player.id === ACTIVE_PLAYER_ID)
    }
  })
})

// --- full-club geometry ----------------------------------------------------

describe('createCharacter — full club with identity colours (B5)', () => {
  it('builds all club parts: grip, shaft, accent, head, marker', () => {
    const scene = new THREE.Scene()
    const character = createCharacter(scene, 0, 0, course)
    const club = partsOf(character)
    for (const part of ['grip', 'shaft', 'accent', 'head', 'marker'] as const) {
      expect(club[part], `club.${part}`).toBeInstanceOf(THREE.Mesh)
      expect(character.children).toContain(club[part].parent)
    }
    expect(character.userData.playerId).toBe(ACTIVE_PLAYER_ID)
  })

  it('colours grip + head marker with the identity colour, accent darker', () => {
    const scene = new THREE.Scene()
    for (const player of ROSTER) {
      const identity = clubIdentity(player.id)
      const character = createCharacter(scene, 0, 0, course, identity)
      const club = partsOf(character)
      expect(colorOf(club.grip)).toBe(identity.gripColor)
      expect(colorOf(club.marker)).toBe(identity.headMarkerColor)
      expect(colorOf(club.accent)).toBe(identity.shaftAccentColor)
      expect(character.userData.playerId).toBe(player.id)
    }
  })

  it('club is visible for the active player and stowable without hiding the body', () => {
    const scene = new THREE.Scene()
    const character = createCharacter(scene, 0, 0, course)
    const mallet = character.userData.mallet as THREE.Group
    const setClubVisible = character.userData.setClubVisible as (visible: boolean) => void

    expect(isClubShown(character.userData.playerId)).toBe(true)
    expect(mallet.visible).toBe(true)

    setClubVisible(false)
    expect(mallet.visible).toBe(false)
    // The character body stays put — only the club is stowed.
    for (const child of character.children) {
      if (child === mallet) continue
      expect(child.visible).toBe(true)
    }

    setClubVisible(true)
    expect(mallet.visible).toBe(true)
  })

  it('non-active roster members stow their clubs; only the active club is out', () => {
    const scene = new THREE.Scene()
    const shown: string[] = []
    const stowed: string[] = []
    for (const player of ROSTER) {
      const character = createCharacter(scene, 0, 0, course, clubIdentity(player.id))
      const setClubVisible = character.userData.setClubVisible as (visible: boolean) => void
      const clubShown = isClubShown(player.id)
      setClubVisible(clubShown)
      const mallet = character.userData.mallet as THREE.Group
      expect(mallet.visible).toBe(clubShown)
      ;(clubShown ? shown : stowed).push(player.id)
    }
    expect(shown).toEqual([ACTIVE_PLAYER_ID])
    expect(stowed).toEqual(ROSTER.filter(p => p.id !== ACTIVE_PLAYER_ID).map(p => p.id))
  })
})
