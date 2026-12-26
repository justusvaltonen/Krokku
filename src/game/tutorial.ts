/**
 * First-run tutorial + persisted user preferences (F5 tutorial, F6 sound).
 * Pure data and safe storage helpers: no Three.js, no DOM access beyond a
 * guarded localStorage lookup. Everything falls back to defaults when storage
 * is missing, blocked or throws (private mode, headless browsers, tests).
 */

export type TutorialStep = {
  id: string
  /** Short kicker shown above the step title. */
  eyebrow: string
  title: string
  /** Keyboard / mouse wording. */
  body: string
  /** Key caps / actions shown at the bottom of the step. */
  keys: string[]
  /** Wording used when the on-screen touch controls are shown. */
  touchBody: string
  touchKeys: string[]
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'aim',
    eyebrow: 'HOW TO PLAY · 1 / 4',
    title: 'Aim the shot',
    body: 'Turn the aim line toward the next gate. Raise or lower the handle to change the launch angle.',
    keys: ['← →', 'or A D', '↑ ↓', 'or W S'],
    touchBody: 'Tap ← → to turn the aim line toward the next gate. Tap ↓ ↑ to raise or lower the handle.',
    touchKeys: ['← → Aim', '↓ ↑ Handle'],
  },
  {
    id: 'shoot',
    eyebrow: 'HOW TO PLAY · 2 / 4',
    title: 'Charge and strike',
    body: 'Hold SPACE (or the left mouse button) to charge the mallet. Release to swing and strike the ball.',
    keys: ['SPACE', 'hold, then release'],
    touchBody: 'Press and hold HOLD TO STRIKE to charge the mallet. Lift your finger to swing.',
    touchKeys: ['Hold to strike', 'hold, then lift'],
  },
  {
    id: 'style',
    eyebrow: 'HOW TO PLAY · 3 / 4',
    title: 'Pick a hitting style',
    body: 'Press H to cycle the five hitting styles. Each style has its own pose and its own bounded shot physics.',
    keys: ['H'],
    touchBody: 'Each hitting style has its own pose and its own shot physics. On a tablet or wide screen, tap HITTING STYLE to cycle them.',
    touchKeys: ['HITTING STYLE button'],
  },
  {
    id: 'handoff',
    eyebrow: 'HOW TO PLAY · 4 / 4',
    title: 'Party mode: pass the device',
    body: 'With 2–5 players, a PASS THE DEVICE prompt names the next player before each turn. Pass the device, then press START TURN, SPACE or ENTER. Press P to change the party size. Press U to take back your last shot.',
    keys: ['P', 'U', 'SPACE / ENTER'],
    touchBody: 'With 2–5 players, a PASS THE DEVICE prompt names the next player before each turn. Pass the phone, then tap START TURN. Pick the party size on the title screen, and tap UNDO in the HUD to take back a shot.',
    touchKeys: ['START TURN', 'UNDO'],
  },
]

/** Wording for one step: touch text when the touch controls are shown, keyboard text otherwise. */
export function tutorialContent(step: TutorialStep, touch: boolean): { body: string; keys: string[] } {
  return touch ? { body: step.touchBody, keys: step.touchKeys } : { body: step.body, keys: step.keys }
}

export const TUTORIAL_SEEN_KEY = 'wembly.tutorial.seen'
export const SOUND_KEY = 'wembly.sound'

/** Minimal storage surface used by the safe helpers (localStorage in the browser). */
export type SimpleStorage = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): SimpleStorage | null {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null
  } catch {
    return null
  }
}

/**
 * Read one storage key safely. `storage === undefined` means the real
 * localStorage; `null` means "no storage available".
 */
export function safeGetItem(key: string, storage: SimpleStorage | null | undefined = defaultStorage()): string | null {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

/** Write one storage key safely; failures are ignored. */
export function safeSetItem(key: string, value: string, storage: SimpleStorage | null | undefined = defaultStorage()): void {
  if (!storage) return
  try {
    storage.setItem(key, value)
  } catch {
    /* storage is blocked or full: the feature keeps working without persistence */
  }
}

/** True once the player has finished or skipped the tutorial. */
export function readTutorialSeen(storage: SimpleStorage | null | undefined = defaultStorage()): boolean {
  return safeGetItem(TUTORIAL_SEEN_KEY, storage) === '1'
}

/** Remember that the tutorial is done, so it does not open again. */
export function markTutorialSeen(storage: SimpleStorage | null | undefined = defaultStorage()): void {
  safeSetItem(TUTORIAL_SEEN_KEY, '1', storage)
}

/** Clamp a tutorial step index into the valid range. */
export function clampTutorialStep(index: number): number {
  if (!Number.isFinite(index)) return 0
  return Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.floor(index)))
}

/** Next step index (stays on the last step). */
export function nextTutorialStep(index: number): number {
  return clampTutorialStep(index + 1)
}

/** Step data for an index (clamped, never undefined). */
export function tutorialStepAt(index: number): TutorialStep {
  return TUTORIAL_STEPS[clampTutorialStep(index)]
}

/** True unless the player muted sound. Sound is on by default. */
export function readSoundEnabled(storage: SimpleStorage | null | undefined = defaultStorage()): boolean {
  return safeGetItem(SOUND_KEY, storage) !== 'off'
}

/** Persist the sound preference ('on' / 'off'). */
export function writeSoundEnabled(enabled: boolean, storage: SimpleStorage | null | undefined = defaultStorage()): void {
  safeSetItem(SOUND_KEY, enabled ? 'on' : 'off', storage)
}

/** Pure toggle: gives the next sound state. */
export function nextSoundEnabled(current: boolean): boolean {
  return !current
}
