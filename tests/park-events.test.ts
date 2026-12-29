import { expect, it } from 'vitest'
import { gooseGrass } from '../src/game/parkEvents'

it('takes two grass ticks without going below marble-smooth', () => {
  expect(gooseGrass('High')).toBe('Trimmed')
  expect(gooseGrass('Lawn')).toBe('Trimmed')
  expect(gooseGrass('Trimmed')).toBe('Trimmed')
})
