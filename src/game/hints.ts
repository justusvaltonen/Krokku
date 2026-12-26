/**
 * Player control hints (F3 touch controls, F10 key remapping): keyboard
 * wording on desktop, touch wording when the on-screen touch controls are
 * shown. Pure string helpers plus a guarded media-query check.
 */

export type HintText = { text: string; title: string }

/**
 * True when the touch controls are shown. Uses the same media query as the
 * `@media (any-pointer: coarse)` rules that display `.touch-controls`.
 */
export function touchControlsShown(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(any-pointer: coarse)').matches
  )
}

/** UNDO button label + tooltip. */
export function undoHint(key: string, touch: boolean): HintText {
  return touch
    ? { text: 'UNDO', title: 'Undo the last shot' }
    : { text: `UNDO — ${key}`, title: `Undo the last shot (${key})` }
}

/** REPLAY button label + tooltip. */
export function replayHint(touch: boolean): HintText {
  return touch
    ? { text: 'REPLAY', title: 'Replay the last shot' }
    : { text: 'REPLAY — B', title: 'Replay the last shot (B)' }
}

/** Hitting style button label. */
export function styleHint(label: string, key: string, touch: boolean): string {
  return `HITTING STYLE: ${label.toUpperCase()} — ${touch ? 'TAP TO CYCLE' : `${key} TO CYCLE`}`
}

/** Party size button label. */
export function partyHint(size: number, key: string, touch: boolean): string {
  return `PARTY: ${size} PLAYER${size === 1 ? '' : 'S'} — ${touch ? 'TAP TO CHANGE' : `${key} TO CHANGE`}`
}

/** Charge hint shown in the event line while the strike key is held. */
export function chargeHint(key: string, touch: boolean): string {
  return touch ? 'release to strike.' : `release ${key} to strike.`
}
