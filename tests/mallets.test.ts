import { expect, it } from 'vitest'
import { breakMallet, CARPENTER_CHANCE, MALLET_STATS, malletBreakRisk, readMalletKit, repairMallet, saveMalletKit } from '../src/game/mallets'

it('only risks breakage beyond full charge, with special mallets more fragile', () => {
  expect(malletBreakRisk(1.6, 'special')).toBe(0)
  expect(malletBreakRisk(2.5, 'special')).toBeGreaterThan(malletBreakRisk(2.5, 'default'))
  expect(malletBreakRisk(50, 'default')).toBe(.8)
})

it('rolls 1-in-6.5 per break, supplies a spare, and never repairs a destroyed special', () => {
  const kit = readMalletKit('a', null)
  expect(kit.carpenter).toBe(false)
  expect(breakMallet(kit, 1 / 6.5).carpenter).toBe(false)
  const brokenWood = breakMallet(kit, CARPENTER_CHANCE - .0001)
  expect(brokenWood).toMatchObject({ equipped: 'default', scrap: true, carpenter: true })
  expect(repairMallet(breakMallet(kit, .99)).tuned).toBe(false)
  const tuned = repairMallet(breakMallet({ ...brokenWood, equipped: 'special' }, 1))
  expect(tuned).toMatchObject({ equipped: 'tuned', special: false, tuned: true, scrap: false })
  expect(MALLET_STATS[tuned.equipped].speed).toBeGreaterThan(MALLET_STATS.default.speed)
  const data = new Map<string, string>()
  const storage = { getItem: (key:string) => data.get(key) ?? null, setItem: (key:string, value:string) => { data.set(key, value) } }
  saveMalletKit('a', tuned, storage)
  expect(readMalletKit('a', storage)).toEqual(tuned)
  expect(readMalletKit('b', storage).carpenter).toBe(false)
})
