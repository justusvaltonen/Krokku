/**
 * F9 performance budget (pure: no DOM, no Three.js).
 *
 * The game loop feeds every frame interval into a `FrameWindow`. The browser
 * smoke `verify-performance.mjs` runs the game under the low-end profile
 * (`LOW_END_PROFILE`: CPU throttled, small viewport) and asserts that
 * `checkFrameBudget(summary).ok` is true.
 */

export type PerfProfile = {
  /** CDP `Emulation.setCPUThrottlingRate` rate: 1 = no throttle. */
  cpuThrottle: number
  /** Viewport of the low-end device, in CSS pixels. */
  width: number
  height: number
  /** How long the smoke plays before it reads the sample window, in milliseconds. */
  runMs: number
}

export type PerfBudget = {
  /** Longest accepted mean frame time, in milliseconds (~12.5 fps). */
  meanMs: number
  /** Longest accepted 95th percentile frame time, in milliseconds. */
  p95Ms: number
  /** Longest accepted single frame, in milliseconds. */
  worstMs: number
  /** Minimum sample count before the budget is judged. */
  minFrames: number
}

export type FrameSummary = {
  count: number
  meanMs: number
  p95Ms: number
  worstMs: number
}

export type BudgetVerdict = { ok: boolean; failures: string[] }

/** Low-end device profile used by the browser smoke. */
export const LOW_END_PROFILE: PerfProfile = { cpuThrottle: 4, width: 960, height: 600, runMs: 6000 }

/**
 * Frame-time limits for that profile. The budget has headroom above the current
 * run (about 57 ms mean on a dev laptop under 4x CPU throttle) so CI load does
 * not flake, while a real slowdown still fails the smoke.
 */
export const PERF_BUDGET: PerfBudget = { meanMs: 80, p95Ms: 110, worstMs: 220, minFrames: 60 }

/** Mean, 95th percentile (nearest rank) and worst frame time. Invalid values are ignored. */
export function summarizeFrameTimes(framesMs: readonly number[]): FrameSummary {
  const valid = framesMs.filter(ms => Number.isFinite(ms) && ms >= 0)
  if (valid.length === 0) return { count: 0, meanMs: 0, p95Ms: 0, worstMs: 0 }
  const sorted = [...valid].sort((a, b) => a - b)
  const sum = sorted.reduce((total, ms) => total + ms, 0)
  const p95Index = Math.max(0, Math.ceil(sorted.length * 0.95) - 1)
  return {
    count: sorted.length,
    meanMs: sum / sorted.length,
    p95Ms: sorted[p95Index],
    worstMs: sorted[sorted.length - 1],
  }
}

/** Judge one sample window against a budget. `ok` is true only with no failures. */
export function checkFrameBudget(summary: FrameSummary, budget: PerfBudget = PERF_BUDGET): BudgetVerdict {
  const failures: string[] = []
  if (summary.count < budget.minFrames) {
    failures.push(`only ${summary.count} frames sampled (need ${budget.minFrames})`)
  }
  if (summary.meanMs > budget.meanMs) {
    failures.push(`mean frame time ${summary.meanMs.toFixed(1)} ms is over the ${budget.meanMs} ms budget`)
  }
  if (summary.p95Ms > budget.p95Ms) {
    failures.push(`p95 frame time ${summary.p95Ms.toFixed(1)} ms is over the ${budget.p95Ms} ms budget`)
  }
  if (summary.worstMs > budget.worstMs) {
    failures.push(`worst frame ${summary.worstMs.toFixed(1)} ms is over the ${budget.worstMs} ms budget`)
  }
  return { ok: failures.length === 0, failures }
}

/** Fixed-size ring buffer of recent frame intervals, oldest first. */
export class FrameWindow {
  private readonly frames: number[] = []

  constructor(private readonly capacity: number = 900) {}

  push(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs < 0) return
    this.frames.push(frameMs)
    if (this.frames.length > this.capacity) this.frames.shift()
  }

  reset(): void {
    this.frames.length = 0
  }

  summary(): FrameSummary {
    return summarizeFrameTimes(this.frames)
  }
}
