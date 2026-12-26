/**
 * Player identity + club presentation (BACKLOG B5).
 *
 * Pure data + math — no Three.js, no DOM. The game uses it to colour the
 * active player's full club (grip / shaft accent / head marker) and the HUD
 * nameplate; `render.ts` stamps the colours onto the club geometry; tests pin
 * roster completeness and colour derivation without a browser.
 *
 * The roster is the canonical character list from the accounts work. The
 * active-vs-stowed distinction drives the scene: only the active player's club
 * is rendered, every other roster member waits with their club stowed. Hot-seat
 * turn rotation lives in `game.ts` + `touching.ts` (one ball per roster player).
 */
import type { ColourMode } from './accessibility'

export type RosterPlayer = {
  id: string
  name: string
  /** Identity colour as a Three.js-friendly hex number. */
  color: number
  /** Colour-blind-safe identity colour (Okabe-Ito palette for colour vision deficiency). */
  colourBlindColor: number
}

/** Canonical roster (accounts note plus MMA-Mike). Placeholder identities until
 *  bespoke characters land — the club/nameplate colours are the main thing
 *  consumed; MMA-Mike also has a bespoke mesh in render.ts. The
 *  colour-blind-safe colours follow the Okabe-Ito set (blue, purple, yellow,
 *  bluish green, orange, vermillion), chosen to stay distinct for the common
 *  forms of colour vision deficiency. */
export const ROSTER: RosterPlayer[] = [
  { id: 'generic', name: 'Generic Croquet Player', color: 0x4fa3d1, colourBlindColor: 0x56b4e9 },
  { id: 'rest-api', name: 'REST-API', color: 0xa184e0, colourBlindColor: 0xcc79a7 },
  { id: 'crazyjew666', name: 'CrazyJew666', color: 0xe4638c, colourBlindColor: 0xf0e442 },
  { id: 'ukko', name: 'Ukko', color: 0x63b86c, colourBlindColor: 0x009e73 },
  { id: 'garden-hippy', name: 'Garden Hippy', color: 0xe0a54f, colourBlindColor: 0xe69f00 },
  { id: 'mma-mike', name: 'MMA-Mike', color: 0xd8342c, colourBlindColor: 0xd55e00 },
]

/** Default starting player (player 0 of the hot-seat turn rotation). */
export const ACTIVE_PLAYER_ID = 'generic'

export type ClubIdentity = {
  playerId: string
  playerName: string
  /** Portrait initial for the HUD nameplate. */
  initial: string
  /** Identity colour (hex number for materials). */
  color: number
  /** Identity colour as '#rrggbb' for CSS (nameplate accent). */
  cssColor: string
  /** Club part colours: grip + head marker carry the identity colour; the
   *  shaft accent is a darker shade of it so the wood still reads as wood. */
  gripColor: number
  shaftAccentColor: number
  headMarkerColor: number
}

/** Player colour for a palette mode (unknown ids fall back to the active player). */
export function playerColor(playerId: string, mode: ColourMode = 'standard'): number {
  const player = ROSTER.find(p => p.id === playerId) ?? ROSTER[0]
  return mode === 'colour-blind' ? player.colourBlindColor : player.color
}

/** Identity for a roster player id (unknown ids fall back to the active player). */
export function clubIdentity(playerId: string = ACTIVE_PLAYER_ID, mode: ColourMode = 'standard'): ClubIdentity {
  const player = ROSTER.find(p => p.id === playerId) ?? ROSTER[0]
  const color = playerColor(player.id, mode)
  return {
    playerId: player.id,
    playerName: player.name,
    initial: player.name.charAt(0).toUpperCase(),
    color,
    cssColor: cssColor(color),
    gripColor: color,
    shaftAccentColor: shade(color, 0.62),
    headMarkerColor: color,
  }
}

/** Whether a player's club is rendered on the course (active) or stowed (hidden). */
export function isClubShown(playerId: string, activeId: string = ACTIVE_PLAYER_ID): boolean {
  return playerId === activeId
}

/** Hex number → '#rrggbb'. */
export function cssColor(hex: number): string {
  return `#${(hex >>> 0 & 0xffffff).toString(16).padStart(6, '0')}`
}

/** Scale a hex colour's channels by `factor` (0 = black, 1 = unchanged,
 *  >1 brightens, channels clamped). Used for the darker shaft accent. */
export function shade(hex: number, factor: number): number {
  const f = Math.max(0, Number.isFinite(factor) ? factor : 1)
  const channel = (shift: number): number => Math.min(255, Math.round(((hex >>> shift) & 0xff) * f))
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}
