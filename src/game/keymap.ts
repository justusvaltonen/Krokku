/**
 * Key remapping (F10): players can change the main Wembly control keys.
 *
 * Pure keymap + guarded localStorage persistence (same pattern as the other
 * accessibility preferences). Defaults keep the standard keys, so existing
 * screens, smokes and visual references do not change.
 */
import { safeGetItem, safeSetItem } from './tutorial'
import type { SimpleStorage } from './tutorial'

export type KeyAction =
  | 'aim-left'
  | 'aim-right'
  | 'handle-up'
  | 'handle-down'
  | 'strike'
  | 'luckshot'
  | 'style'
  | 'undo'
  | 'vectors'
  | 'party'

export type KeyMap = Record<KeyAction, string>

export const KEYMAP_KEY = 'wembly.keyMap'

export interface KeyActionInfo {
  id: KeyAction
  label: string
  defaultCode: string
}

/** Remappable controls, in the order shown in the key panel. */
export const KEY_ACTIONS: readonly KeyActionInfo[] = [
  { id: 'aim-left', label: 'Aim left', defaultCode: 'KeyA' },
  { id: 'aim-right', label: 'Aim right', defaultCode: 'KeyD' },
  { id: 'handle-up', label: 'Raise handle', defaultCode: 'KeyW' },
  { id: 'handle-down', label: 'Lower handle', defaultCode: 'KeyS' },
  { id: 'strike', label: 'Hold to strike', defaultCode: 'Space' },
  { id: 'luckshot', label: 'Luckshot', defaultCode: 'KeyL' },
  { id: 'style', label: 'Cycle hitting style', defaultCode: 'KeyH' },
  { id: 'undo', label: 'Undo last shot', defaultCode: 'KeyU' },
  { id: 'vectors', label: 'Elevation vectors', defaultCode: 'KeyV' },
  { id: 'party', label: 'Party size', defaultCode: 'KeyP' },
]

/**
 * Letter keys that stay fixed: replay, restart, grass, wobble, tamper, camera
 * and the other game shortcuts. Other keys (arrows, Enter, Esc, digits) cannot
 * be bound anyway because `isBindableCode` only accepts letters, Space and F-keys.
 */
const RESERVED_CODES = new Set(['KeyB', 'KeyC', 'KeyE', 'KeyG', 'KeyK', 'KeyN', 'KeyQ', 'KeyR', 'KeyT', 'KeyY', 'KeyZ'])

export type BindResult =
  | { ok: true; map: KeyMap; swappedWith: KeyAction | null }
  | { ok: false; map: KeyMap; reason: 'reserved' }

let cachedKeyMap: KeyMap | null = null

/** The default key for each action. */
export function defaultKeyMap(): KeyMap {
  const map = {} as KeyMap
  for (const action of KEY_ACTIONS) map[action.id] = action.defaultCode
  return map
}

/** True when a key code may be bound to a remappable action. */
export function isBindableCode(code: string): boolean {
  if (!code || RESERVED_CODES.has(code)) return false
  return /^Key[A-Z]$/.test(code) || code === 'Space' || /^F([1-9]|1[0-2])$/.test(code)
}

/** Human label for an action ('Hold to strike'). */
export function actionLabel(action: KeyAction): string {
  return KEY_ACTIONS.find(a => a.id === action)?.label ?? action
}

/** Short label for a key code: 'KeyF' → 'F', 'Space' → 'SPACE', 'F2' → 'F2'. */
export function keyLabel(code: string): string {
  if (code === 'Space') return 'SPACE'
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  return code
}

/**
 * Clean a stored or partial keymap. Unknown actions are ignored. A key that
 * is invalid, reserved or already used by an earlier action falls back to the
 * action's default (and if that default is taken too, to the next free key).
 */
export function sanitizeKeyMap(raw: unknown): KeyMap {
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const map = defaultKeyMap()
  for (const action of KEY_ACTIONS) {
    const value = stored[action.id]
    map[action.id] = typeof value === 'string' && isBindableCode(value) ? value : action.defaultCode
  }
  // Resolve duplicates deterministically: first action keeps the key.
  const seen = new Set<string>()
  for (const action of KEY_ACTIONS) {
    let code = map[action.id]
    if (seen.has(code)) {
      code = action.defaultCode
      if (seen.has(code)) code = KEY_ACTIONS.find(a => !seen.has(a.defaultCode))?.defaultCode ?? code
      map[action.id] = code
    }
    seen.add(code)
  }
  return map
}

/** Read the saved keymap; a missing or broken value gives the defaults. */
export function readKeyMap(storage?: SimpleStorage | null): KeyMap {
  const text = safeGetItem(KEYMAP_KEY, storage)
  if (!text) return defaultKeyMap()
  try {
    return sanitizeKeyMap(JSON.parse(text))
  } catch {
    return defaultKeyMap()
  }
}

/** Persist the keymap. */
export function writeKeyMap(map: KeyMap, storage?: SimpleStorage | null): void {
  safeSetItem(KEYMAP_KEY, JSON.stringify(sanitizeKeyMap(map)), storage)
}

/** Current keymap (cached after the first read). */
export function keyMap(): KeyMap {
  if (cachedKeyMap === null) cachedKeyMap = readKeyMap()
  return { ...cachedKeyMap }
}

/** The key code currently bound to an action. */
export function boundKey(action: KeyAction): string {
  return keyMap()[action]
}

/** The action for a key code, or null when the key is not bound. */
export function actionFor(code: string, map: KeyMap = keyMap()): KeyAction | null {
  for (const action of KEY_ACTIONS) {
    if (map[action.id] === code) return action.id
  }
  return null
}

/**
 * Bind a key to an action and persist it. Reserved or unknown key codes are
 * rejected. A key already used by another action swaps with that action, so
 * two actions never share one key.
 */
export function bindKey(action: KeyAction, code: string, storage?: SimpleStorage | null): BindResult {
  const map = keyMap()
  if (!isBindableCode(code)) return { ok: false, map, reason: 'reserved' }
  const other = actionFor(code, map)
  if (other === action) return { ok: true, map, swappedWith: null }
  const previous = map[action]
  map[action] = code
  if (other) map[other] = previous
  cachedKeyMap = map
  writeKeyMap(map, storage)
  return { ok: true, map: { ...map }, swappedWith: other }
}

/** Restore every default key and persist it. */
export function resetKeys(storage?: SimpleStorage | null): KeyMap {
  const map = defaultKeyMap()
  cachedKeyMap = map
  writeKeyMap(map, storage)
  return { ...map }
}

/** Clear the cached keymap (tests only). */
export function resetKeyMapForTests(): void {
  cachedKeyMap = null
}
