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

export type RosterPlayer = {
  id: string
  name: string
  /** Identity colour as a Three.js-friendly hex number. */
  color: number
}

/** Canonical roster (accounts note plus MMA-Mike). Placeholder identities until
 *  bespoke characters land — the club/nameplate colours are the main thing
 *  consumed; MMA-Mike also has a bespoke mesh in render.ts. */
export const ROSTER: RosterPlayer[] = [
  { id: 'generic', name: 'Generic Croquet Player', color: 0x4fa3d1 },
  { id: 'rest-api', name: 'REST-API', color: 0xa184e0 },
  { id: 'crazyjew666', name: 'CrazyJew666', color: 0xe4638c },
  { id: 'ukko', name: 'Ukko', color: 0x63b86c },
  { id: 'garden-hippy', name: 'Garden Hippy', color: 0xe0a54f },
  { id: 'mma-mike', name: 'MMA-Mike', color: 0xd8342c },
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

/** Identity for a roster player id (unknown ids fall back to the active player). */
export function clubIdentity(playerId: string = ACTIVE_PLAYER_ID): ClubIdentity {
  const player = ROSTER.find(p => p.id === playerId) ?? ROSTER[0]
  return {
    playerId: player.id,
    playerName: player.name,
    initial: player.name.charAt(0).toUpperCase(),
    color: player.color,
    cssColor: cssColor(player.color),
    gripColor: player.color,
    shaftAccentColor: shade(player.color, 0.62),
    headMarkerColor: player.color,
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
