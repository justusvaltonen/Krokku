/**
 * Sound + haptic feedback (F6): tiny WebAudio beeps made lazily on the first
 * user gesture, plus optional vibration on mobile. Never throws: headless
 * browsers, tests and devices without AudioContext or vibrate just stay silent.
 */
import { readSoundEnabled, writeSoundEnabled } from './tutorial'
import type { SimpleStorage } from './tutorial'

export type SoundEvent = 'strike' | 'contact' | 'handoff' | 'turnEnd'

export const SOUND_EVENTS: readonly SoundEvent[] = ['strike', 'contact', 'handoff', 'turnEnd']

export type SoundSpec = {
  frequency: number
  endFrequency: number
  durationMs: number
  gain: number
  /** Vibration pulse in ms for supported mobile devices (0 = no pulse). */
  vibrateMs: number
}

export const SOUND_SPECS: Record<SoundEvent, SoundSpec> = {
  strike: { frequency: 180, endFrequency: 90, durationMs: 110, gain: 0.16, vibrateMs: 0 },
  contact: { frequency: 620, endFrequency: 320, durationMs: 70, gain: 0.12, vibrateMs: 30 },
  handoff: { frequency: 440, endFrequency: 660, durationMs: 160, gain: 0.1, vibrateMs: 45 },
  turnEnd: { frequency: 300, endFrequency: 220, durationMs: 130, gain: 0.1, vibrateMs: 0 },
}

type AudioContextLike = {
  currentTime: number
  state: string
  destination: AudioNode
  resume?: () => Promise<void>
  createOscillator?: () => OscillatorNode
  createGain?: () => GainNode
}

let enabled: boolean | null = null
let ctx: AudioContextLike | null = null
let audioUnavailable = false

/** Current sound preference (persisted in localStorage `wembly.sound`). */
export function soundOn(): boolean {
  if (enabled === null) enabled = readSoundEnabled()
  return enabled
}

/** Set and persist the sound preference. Returns the new state. */
export function setSoundOn(on: boolean, storage?: SimpleStorage | null): boolean {
  enabled = Boolean(on)
  writeSoundEnabled(enabled, storage)
  return enabled
}

/** Toggle and persist the sound preference. Returns the new state. */
export function toggleSound(storage?: SimpleStorage | null): boolean {
  return setSoundOn(!soundOn(), storage)
}

/** Kill switch for the tests: clears the cached preference. */
export function resetSoundPreferenceForTests(): void {
  enabled = null
}

function getContext(): AudioContextLike | null {
  if (audioUnavailable) return null
  if (ctx) return ctx
  try {
    if (typeof window === 'undefined') {
      audioUnavailable = true
      return null
    }
    const w = window as unknown as { AudioContext?: new () => AudioContextLike; webkitAudioContext?: new () => AudioContextLike }
    const Ctor = w.AudioContext ?? w.webkitAudioContext
    if (!Ctor) {
      audioUnavailable = true
      return null
    }
    ctx = new Ctor()
    return ctx
  } catch {
    audioUnavailable = true
    return null
  }
}

function vibrate(ms: number): void {
  if (ms <= 0) return
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms)
    }
  } catch {
    /* vibration not permitted on this device/browser */
  }
}

/** Play one feedback cue. Silent (and safe) when muted or unsupported. */
export function playSound(event: SoundEvent): void {
  const spec = SOUND_SPECS[event]
  if (!spec) return
  if (!soundOn()) return
  vibrate(spec.vibrateMs)
  try {
    const audio = getContext()
    if (!audio || !audio.createOscillator || !audio.createGain) return
    if (audio.state === 'suspended' && audio.resume) {
      audio.resume().catch(() => {
        /* resume needs a user gesture; the next cue will try again */
      })
    }
    const now = audio.currentTime
    const duration = spec.durationMs / 1000
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(spec.frequency, now)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.endFrequency), now + duration)
    gain.gain.setValueAtTime(spec.gain, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(audio.destination)
    osc.start(now)
    osc.stop(now + duration)
  } catch {
    /* audio is best-effort and must never break play */
  }
}
