import { expect, it } from 'vitest'
import { trickshotPoints, trickshotStandings } from '../src/game/trickshots'

it('credits trickshot scoring and caps the distance bonus', () => {
  expect(trickshotPoints(2, true, true, 28)).toBe(34)
  expect(trickshotPoints(0, false, false, 2)).toBe(0)
})

it('separates the crown for wins and points from the third eye for the best strike', () => {
  const shots = [{ round: 1, playerId: 'b', points: 15 }, { round: 2, playerId: 'a', points: 5 }]
  const players = ['a', 'b']
  expect(trickshotStandings(shots, new Map(), players).crown).toBe('b')
  const board = trickshotStandings(shots, new Map([['a', 1]]), players)
  expect(board.crown).toBe('a')
  expect(board.thirdEye?.playerId).toBe('b')
  expect(trickshotStandings([], new Map(), players).crown).toBeNull()
})
