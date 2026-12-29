import { CONFIG } from './config'
import { safeGetItem, safeSetItem, type SimpleStorage } from './tutorial'

export const CARPENTER_CHANCE = 1 / 6.5
export const MALLET_STATS = {
  default: { label: 'Default', speed: 1, stress: 1 },
  special: { label: 'Special', speed: 1.18, stress: 1.25 },
  tuned: { label: 'Carpenter-tuned', speed: 1.10, stress: .65 },
} as const
export type MalletKind = keyof typeof MALLET_STATS
export type MalletKit = {
  equipped: MalletKind
  special: boolean
  tuned: boolean
  scrap: boolean
  carpenter: boolean
}

const newKit = (): MalletKit => ({ equipped: 'default', special: true, tuned: false, scrap: false, carpenter: false })
const key = (playerId: string) => `wembly.mallet.v1.${playerId}`

export function malletAvailable(kit: MalletKit, kind: MalletKind): boolean {
  return kind === 'default' || kit[kind]
}

export function readMalletKit(playerId: string, storage?: SimpleStorage | null): MalletKit {
  const kit = newKit()
  try {
    const stored: unknown = JSON.parse(safeGetItem(key(playerId), storage) ?? 'null')
    if (!stored || typeof stored !== 'object') return kit
    const data = stored as Record<string, unknown>
    kit.special = data.special !== false
    kit.carpenter = data.carpenter === true
    kit.tuned = kit.carpenter && data.tuned === true
    kit.scrap = data.scrap === true
    const kind = data.equipped
    if ((kind === 'special' || kind === 'tuned') && malletAvailable(kit, kind)) kit.equipped = kind
  } catch { /* Corrupt storage falls back to a fresh kit. */ }
  return kit
}

export function saveMalletKit(playerId: string, kit: MalletKit, storage?: SimpleStorage | null): void {
  safeSetItem(key(playerId), JSON.stringify(kit), storage)
}

export function malletBreakRisk(seconds: number, kind: MalletKind): number {
  const excess = seconds - CONFIG.shot.chargeSeconds - CONFIG.shot.overchargeGraceSeconds
  return Math.min(.8, Math.max(0, excess * .5 * MALLET_STATS[kind].stress))
}

/** Called once per actual break. Special mallets never leave repairable parts. */
export function breakMallet(kit: MalletKit, unlockRoll: number): MalletKit {
  const broken = kit.equipped
  return {
    equipped: 'default',
    special: kit.special && broken !== 'special',
    tuned: kit.tuned && broken !== 'tuned',
    scrap: kit.scrap || broken !== 'special',
    carpenter: kit.carpenter || unlockRoll < CARPENTER_CHANCE,
  }
}

/** Repair a broken wooden mallet into a stronger one; never restore a special. */
export function repairMallet(kit: MalletKit): MalletKit {
  return kit.carpenter && kit.scrap && !kit.tuned ? { ...kit, equipped: 'tuned', tuned: true, scrap: false } : kit
}
