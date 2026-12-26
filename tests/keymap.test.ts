import { beforeEach, describe, expect, it } from 'vitest'
import {
  KEYMAP_KEY,
  KEY_ACTIONS,
  actionFor,
  bindKey,
  boundKey,
  defaultKeyMap,
  isBindableCode,
  keyLabel,
  keyMap,
  readKeyMap,
  resetKeyMapForTests,
  resetKeys,
  sanitizeKeyMap,
  writeKeyMap,
} from '../src/game/keymap'

/** Tiny in-memory localStorage stand-in. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

beforeEach(() => {
  resetKeyMapForTests()
})

describe('key remapping (F10)', () => {
  it('starts with the standard keys and maps each key to one action', () => {
    const map = defaultKeyMap()
    expect(map).toEqual({
      'aim-left': 'KeyA',
      'aim-right': 'KeyD',
      'handle-up': 'KeyW',
      'handle-down': 'KeyS',
      strike: 'Space',
      luckshot: 'KeyL',
      style: 'KeyH',
      undo: 'KeyU',
      vectors: 'KeyV',
      party: 'KeyP',
    })
    expect(new Set(Object.values(map)).size).toBe(KEY_ACTIONS.length)
    expect(actionFor('KeyA', map)).toBe('aim-left')
    expect(actionFor('KeyF', map)).toBeNull()
    for (const action of KEY_ACTIONS) expect(boundKey(action.id)).toBe(action.defaultCode)
  })

  it('accepts letters, Space and F-keys, and rejects reserved keys', () => {
    for (const code of ['KeyA', 'KeyX', 'Space', 'F1', 'F12']) expect(isBindableCode(code)).toBe(true)
    for (const code of ['Escape', 'Enter', 'Tab', 'ArrowLeft', 'KeyR', 'KeyG', 'KeyZ', 'KeyC', 'KeyY', 'KeyN', 'KeyB', 'Digit1', 'Numpad2', '', 'KeyAA', 'F13']) {
      expect(isBindableCode(code)).toBe(false)
    }
  })

  it('labels keys for display', () => {
    expect(keyLabel('KeyF')).toBe('F')
    expect(keyLabel('Space')).toBe('SPACE')
    expect(keyLabel('F2')).toBe('F2')
  })

  it('binds a new key, persists it and stops the old key from acting', () => {
    const storage = memoryStorage()
    const result = bindKey('strike', 'KeyF', storage)
    expect(result.ok).toBe(true)
    expect(boundKey('strike')).toBe('KeyF')
    expect(actionFor('KeyF')).toBe('strike')
    expect(actionFor('Space')).toBeNull()
    expect(JSON.parse(storage.getItem(KEYMAP_KEY) ?? '{}').strike).toBe('KeyF')
    expect(readKeyMap(storage).strike).toBe('KeyF')
  })

  it('rejects reserved keys and keeps the old binding', () => {
    const result = bindKey('strike', 'Escape')
    expect(result).toEqual({ ok: false, map: defaultKeyMap(), reason: 'reserved' })
    expect(boundKey('strike')).toBe('Space')
    expect(bindKey('strike', 'ArrowLeft').ok).toBe(false)
  })

  it('swaps keys when the new key already belongs to another action', () => {
    const storage = memoryStorage()
    const result = bindKey('strike', 'KeyH', storage)
    expect(result.ok).toBe(true)
    expect(result.ok && result.swappedWith).toBe('style')
    expect(boundKey('strike')).toBe('KeyH')
    expect(boundKey('style')).toBe('Space')
    expect(actionFor('Space')).toBe('style')
    expect(actionFor('KeyH')).toBe('strike')
  })

  it('binds the same key to the same action without changes', () => {
    const result = bindKey('undo', boundKey('undo'))
    expect(result.ok).toBe(true)
    expect(result.ok && result.swappedWith).toBeNull()
    expect(boundKey('undo')).toBe('KeyU')
  })

  it('sanitizes broken storage, ignores unknown actions and resolves duplicates', () => {
    expect(readKeyMap(memoryStorage({ [KEYMAP_KEY]: '{not json' }))).toEqual(defaultKeyMap())
    const odd = memoryStorage({
      [KEYMAP_KEY]: JSON.stringify({ strike: 'Escape', undo: 'KeyF', bogus: 'KeyB' }),
    })
    expect(readKeyMap(odd)).toEqual({ ...defaultKeyMap(), undo: 'KeyF' })
    const dup = sanitizeKeyMap({ undo: 'KeyH', luckshot: 'KeyH' })
    expect(dup.luckshot).toBe('KeyH')
    expect(dup.undo).toBe('KeyU')
    expect(dup.style).toBe('KeyL')
    expect(new Set(Object.values(dup)).size).toBe(KEY_ACTIONS.length)
  })

  it('resets every key to the defaults', () => {
    const storage = memoryStorage()
    bindKey('strike', 'KeyF', storage)
    bindKey('undo', 'KeyB', storage)
    expect(resetKeys(storage)).toEqual(defaultKeyMap())
    expect(boundKey('strike')).toBe('Space')
    expect(boundKey('undo')).toBe('KeyU')
    expect(readKeyMap(storage)).toEqual(defaultKeyMap())
  })

  it('writes a sanitized map and never throws without storage', () => {
    const storage = memoryStorage()
    writeKeyMap({ ...defaultKeyMap(), strike: 'Escape' }, storage)
    expect(readKeyMap(storage).strike).toBe('Space')
    expect(() => writeKeyMap(defaultKeyMap(), null)).not.toThrow()
    expect(keyMap()).toEqual(defaultKeyMap())
  })
})
