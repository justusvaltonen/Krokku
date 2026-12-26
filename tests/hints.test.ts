import { describe, expect, it } from 'vitest'
import { chargeHint, partyHint, replayHint, styleHint, undoHint } from '../src/game/hints'

describe('control hints: keyboard and touch wording (F3/F5)', () => {
  it('shows key names on desktop and plain touch wording on touch screens', () => {
    expect(undoHint('U', false)).toEqual({ text: 'UNDO — U', title: 'Undo the last shot (U)' })
    expect(undoHint('F', false)).toEqual({ text: 'UNDO — F', title: 'Undo the last shot (F)' })
    expect(undoHint('U', true)).toEqual({ text: 'UNDO', title: 'Undo the last shot' })
    expect(replayHint(false)).toEqual({ text: 'REPLAY — B', title: 'Replay the last shot (B)' })
    expect(replayHint(true)).toEqual({ text: 'REPLAY', title: 'Replay the last shot' })
    expect(styleHint('One-Hand', 'H', false)).toBe('HITTING STYLE: ONE-HAND — H TO CYCLE')
    expect(styleHint('One-Hand', 'H', true)).toBe('HITTING STYLE: ONE-HAND — TAP TO CYCLE')
    expect(partyHint(1, 'P', false)).toBe('PARTY: 1 PLAYER — P TO CHANGE')
    expect(partyHint(3, 'P', false)).toBe('PARTY: 3 PLAYERS — P TO CHANGE')
    expect(partyHint(1, 'P', true)).toBe('PARTY: 1 PLAYER — TAP TO CHANGE')
    expect(chargeHint('SPACE', false)).toBe('release SPACE to strike.')
    expect(chargeHint('F', false)).toBe('release F to strike.')
    expect(chargeHint('SPACE', true)).toBe('release to strike.')
  })

  it('never shows a keyboard key name in touch wording', () => {
    const touch = [
      undoHint('U', true).text,
      undoHint('U', true).title,
      replayHint(true).text,
      replayHint(true).title,
      styleHint('One-Hand', 'H', true),
      partyHint(2, 'P', true),
      chargeHint('SPACE', true),
    ].join(' ')
    expect(touch).not.toMatch(/SPACE|— [A-Z] |\([A-Z]\)|\bTO CYCLE\b.*\bH\b/)
    expect(touch).toContain('TAP TO CYCLE')
    expect(touch).toContain('TAP TO CHANGE')
  })
})
