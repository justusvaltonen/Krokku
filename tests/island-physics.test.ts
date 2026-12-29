import { expect, it } from 'vitest'
import { resolveBallCollision } from '../src/game/touching'

it('uses both ball radii and transfers less speed into a heavier ball', () => {
  const a = { position: { x: 0, z: 0 }, velocity: { x: 5, z: 0 } }
  const b = { position: { x: .6, z: 0 }, velocity: { x: 0, z: 0 } }
  expect(resolveBallCollision(a, b, .25, 1).hit).toBe(false)
  const result = resolveBallCollision(a, b, .25, 1, { radiusA: .25, radiusB: .45, massA: 2, massB: 6 })
  expect(result.hit).toBe(true)
  expect(result.a.velocity.x).toBeCloseTo(-2.5)
  expect(result.b.velocity.x).toBeCloseTo(2.5)
})
