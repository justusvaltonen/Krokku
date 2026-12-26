import { describe, expect, it } from 'vitest'
import {
  FrameWindow,
  LOW_END_PROFILE,
  PERF_BUDGET,
  checkFrameBudget,
  summarizeFrameTimes,
} from '../src/game/perfBudget'

const passBudget = { meanMs: 40, p95Ms: 60, worstMs: 200, minFrames: 10 }

describe('performance budget (F9)', () => {
  it('keeps a low-end profile and a sane budget', () => {
    expect(LOW_END_PROFILE.cpuThrottle).toBeGreaterThan(1)
    expect(LOW_END_PROFILE.runMs).toBeGreaterThan(0)
    expect(PERF_BUDGET.minFrames).toBeGreaterThan(0)
    expect(PERF_BUDGET.meanMs).toBeLessThanOrEqual(PERF_BUDGET.p95Ms)
    expect(PERF_BUDGET.p95Ms).toBeLessThanOrEqual(PERF_BUDGET.worstMs)
  })

  it('summarises mean, p95 and worst frame time', () => {
    const summary = summarizeFrameTimes([10, 20, 30, 40, 100])
    expect(summary.count).toBe(5)
    expect(summary.meanMs).toBe(40)
    expect(summary.p95Ms).toBe(100)
    expect(summary.worstMs).toBe(100)
    expect(summarizeFrameTimes([16]).p95Ms).toBe(16)
  })

  it('ignores non-finite and negative samples and handles an empty window', () => {
    expect(summarizeFrameTimes([])).toEqual({ count: 0, meanMs: 0, p95Ms: 0, worstMs: 0 })
    const summary = summarizeFrameTimes([16, Number.NaN, -4, Number.POSITIVE_INFINITY, 24])
    expect(summary.count).toBe(2)
    expect(summary.meanMs).toBe(20)
    expect(summary.worstMs).toBe(24)
  })

  it('uses the nearest-rank p95 so one slow frame in twenty is caught', () => {
    const frames = Array.from({ length: 20 }, (_, i) => (i === 0 ? 500 : 16))
    const summary = summarizeFrameTimes(frames)
    expect(summary.p95Ms).toBe(16)
    expect(summary.worstMs).toBe(500)
    const verdict = checkFrameBudget(summary, passBudget)
    expect(verdict.ok).toBe(false)
    expect(verdict.failures.some(f => f.includes('worst frame'))).toBe(true)
  })

  it('passes when every limit is met', () => {
    const verdict = checkFrameBudget({ count: 60, meanMs: 20, p95Ms: 30, worstMs: 45 }, passBudget)
    expect(verdict).toEqual({ ok: true, failures: [] })
  })

  it('fails on mean, p95, worst and sample count, one message each', () => {
    const verdict = checkFrameBudget({ count: 4, meanMs: 55, p95Ms: 90, worstMs: 400 }, passBudget)
    expect(verdict.ok).toBe(false)
    expect(verdict.failures).toHaveLength(4)
    expect(verdict.failures[0]).toContain('frames sampled')
    expect(verdict.failures[1]).toContain('mean frame time')
    expect(verdict.failures[2]).toContain('p95 frame time')
    expect(verdict.failures[3]).toContain('worst frame')
  })

  it('treats a value exactly on the limit as passing', () => {
    const verdict = checkFrameBudget({ count: 10, meanMs: 40, p95Ms: 60, worstMs: 200 }, passBudget)
    expect(verdict.ok).toBe(true)
  })

  it('keeps only the newest frames in the ring buffer', () => {
    const window = new FrameWindow(3)
    for (const ms of [10, 11, 12, 13, 14]) window.push(ms)
    expect(window.summary()).toEqual({ count: 3, meanMs: 13, p95Ms: 14, worstMs: 14 })
    window.push(Number.NaN)
    expect(window.summary()).toEqual({ count: 3, meanMs: 13, p95Ms: 14, worstMs: 14 })
  })

  it('resets the window and starts empty', () => {
    const window = new FrameWindow(5)
    window.push(16)
    window.push(20)
    window.reset()
    expect(window.summary().count).toBe(0)
    expect(checkFrameBudget(window.summary(), passBudget).ok).toBe(false)
  })
})
