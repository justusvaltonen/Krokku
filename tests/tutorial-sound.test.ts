import { describe, expect, it, afterEach } from 'vitest'
import {
  SOUND_KEY,
  TUTORIAL_SEEN_KEY,
  TUTORIAL_STEPS,
  clampTutorialStep,
  markTutorialSeen,
  nextSoundEnabled,
  nextTutorialStep,
  readSoundEnabled,
  readTutorialSeen,
  safeGetItem,
  safeSetItem,
  tutorialContent,
  tutorialStepAt,
  writeSoundEnabled,
} from '../src/game/tutorial'
import type { SimpleStorage } from '../src/game/tutorial'
import {
  SOUND_EVENTS,
  SOUND_SPECS,
  playSound,
  resetSoundPreferenceForTests,
  setSoundOn,
  soundOn,
  toggleSound,
} from '../src/game/sound'

function memoryStorage(): SimpleStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

const brokenStorage: SimpleStorage = {
  getItem: () => {
    throw new Error('storage blocked')
  },
  setItem: () => {
    throw new Error('storage blocked')
  },
}

afterEach(() => {
  resetSoundPreferenceForTests()
})

describe('first-run tutorial (F5)', () => {
  it('has a short ordered guide covering aim, shot, style and party handoff', () => {
    expect(TUTORIAL_STEPS.length).toBeGreaterThanOrEqual(3)
    expect(TUTORIAL_STEPS.length).toBeLessThanOrEqual(5)
    const ids = TUTORIAL_STEPS.map(step => step.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('aim')
    expect(ids).toContain('handoff')
    for (const step of TUTORIAL_STEPS) {
      expect(step.title.length).toBeGreaterThan(3)
      expect(step.body.length).toBeGreaterThan(10)
      expect(step.keys.length).toBeGreaterThan(0)
      expect(step.touchBody.length).toBeGreaterThan(10)
      expect(step.touchKeys.length).toBeGreaterThan(0)
      expect(step.eyebrow).toMatch(new RegExp(`/ ${TUTORIAL_STEPS.length}`))
    }
    const handoff = TUTORIAL_STEPS.find(step => step.id === 'handoff')!
    expect(handoff.body).toMatch(/PASS THE DEVICE/i)
    expect(handoff.body).toMatch(/START TURN/i)
  })

  it('shows touch wording without keyboard key names when touch controls are shown', () => {
    for (const step of TUTORIAL_STEPS) {
      const desktop = tutorialContent(step, false)
      expect(desktop).toEqual({ body: step.body, keys: step.keys })
      const touch = tutorialContent(step, true)
      expect(touch.body).toBe(step.touchBody)
      expect(touch.keys).toEqual(step.touchKeys)
      const text = `${touch.body} ${touch.keys.join(' ')}`
      expect(text).not.toMatch(/\bSPACE\b|\bENTER\b|Press [A-Z]\b|\bA D\b|\bW S\b/)
    }
    const shoot = tutorialContent(tutorialStepAt(1), true)
    expect(shoot.body).toMatch(/HOLD TO STRIKE/i)
    expect(shoot.keys.join(' ')).toMatch(/Hold to strike/i)
    const handoff = tutorialContent(TUTORIAL_STEPS.find(step => step.id === 'handoff')!, true)
    expect(handoff.body).toMatch(/START TURN/i)
    expect(handoff.body).toMatch(/title screen/i)
    // The desktop wording still names the keys.
    expect(tutorialContent(tutorialStepAt(1), false).body).toMatch(/SPACE/)
  })

  it('clamps step indexes and never returns undefined', () => {
    expect(clampTutorialStep(-5)).toBe(0)
    expect(clampTutorialStep(99)).toBe(TUTORIAL_STEPS.length - 1)
    expect(clampTutorialStep(Number.NaN)).toBe(0)
    expect(tutorialStepAt(1.7).id).toBe(TUTORIAL_STEPS[1].id)
    expect(nextTutorialStep(TUTORIAL_STEPS.length - 1)).toBe(TUTORIAL_STEPS.length - 1)
  })

  it('remembers that the tutorial was seen in storage', () => {
    const store = memoryStorage()
    expect(readTutorialSeen(store)).toBe(false)
    markTutorialSeen(store)
    expect(store.data.get(TUTORIAL_SEEN_KEY)).toBe('1')
    expect(readTutorialSeen(store)).toBe(true)
  })

  it('reads defaults and writes without throwing when storage is null or blocked', () => {
    expect(readTutorialSeen(null)).toBe(false)
    expect(() => markTutorialSeen(null)).not.toThrow()
    expect(readTutorialSeen(brokenStorage)).toBe(false)
    expect(() => markTutorialSeen(brokenStorage)).not.toThrow()
    expect(safeGetItem('x', brokenStorage)).toBeNull()
    expect(() => safeSetItem('x', 'y', brokenStorage)).not.toThrow()
  })
})

describe('sound preference (F6)', () => {
  it('is on by default and persists mute in storage', () => {
    const store = memoryStorage()
    expect(readSoundEnabled(store)).toBe(true)
    expect(readSoundEnabled(null)).toBe(true)
    expect(readSoundEnabled(brokenStorage)).toBe(true)

    writeSoundEnabled(false, store)
    expect(store.data.get(SOUND_KEY)).toBe('off')
    expect(readSoundEnabled(store)).toBe(false)

    writeSoundEnabled(true, store)
    expect(readSoundEnabled(store)).toBe(true)
  })

  it('toggles through the pure helper and the module preference', () => {
    expect(nextSoundEnabled(true)).toBe(false)
    expect(nextSoundEnabled(false)).toBe(true)

    const store = memoryStorage()
    expect(soundOn()).toBe(true)
    expect(setSoundOn(false, store)).toBe(false)
    expect(readSoundEnabled(store)).toBe(false)
    expect(toggleSound(store)).toBe(true)
    expect(readSoundEnabled(store)).toBe(true)
    expect(toggleSound(store)).toBe(false)
    expect(soundOn()).toBe(false)
  })
})

describe('sound cues (F6)', () => {
  it('defines a bounded cue for every event', () => {
    expect(SOUND_EVENTS).toEqual(['strike', 'contact', 'handoff', 'turnEnd'])
    for (const event of SOUND_EVENTS) {
      const spec = SOUND_SPECS[event]
      expect(spec).toBeDefined()
      expect(spec.frequency).toBeGreaterThan(20)
      expect(spec.endFrequency).toBeGreaterThan(20)
      expect(spec.durationMs).toBeGreaterThan(0)
      expect(spec.durationMs).toBeLessThan(500)
      expect(spec.gain).toBeGreaterThan(0)
      expect(spec.gain).toBeLessThan(1)
      expect(spec.vibrateMs).toBeGreaterThanOrEqual(0)
    }
    // Contact and handoff give a haptic pulse; strike and turn end do not.
    expect(SOUND_SPECS.contact.vibrateMs).toBeGreaterThan(0)
    expect(SOUND_SPECS.handoff.vibrateMs).toBeGreaterThan(0)
    expect(SOUND_SPECS.strike.vibrateMs).toBe(0)
    expect(SOUND_SPECS.turnEnd.vibrateMs).toBe(0)
  })

  it('never throws when AudioContext is missing (headless/CI) or muted', () => {
    const store = memoryStorage()
    setSoundOn(true, store)
    expect(() => playSound('strike')).not.toThrow()
    expect(() => playSound('contact')).not.toThrow()
    expect(() => playSound('handoff')).not.toThrow()
    expect(() => playSound('turnEnd')).not.toThrow()
    setSoundOn(false, store)
    expect(() => playSound('strike')).not.toThrow()
  })
})
