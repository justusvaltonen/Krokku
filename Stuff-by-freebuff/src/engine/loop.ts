/** Fixed-timestep game loop with background-time capping and safe error handling. */

const STEP = 1 / 60
const MAX_FRAME_TIME = 0.25
const EPSILON = 1e-9

export type GameLoopHooks = {
  /** Advance simulation by one fixed step (seconds). */
  step: (dt: number) => void
  /** Draw the frame. `alpha` is the interpolation factor (0..1, forced to 1 while paused). */
  render: (alpha: number, delta: number) => void
}

export class GameLoop {
  paused = false
  private running = false
  private rafId: number | null = null
  private last = 0
  private accumulator = 0

  constructor(private readonly hooks: GameLoopHooks) {}

  /** Start the loop. Idempotent: calling it while running does not double-schedule. */
  start(): void {
    if (this.running) return
    this.running = true
    this.last = 0
    this.accumulator = 0
    this.schedule()
  }

  stop(): void {
    this.running = false
    if (this.rafId !== null) cancelAnimationFrame(this.rafId)
    this.rafId = null
  }

  private schedule(): void {
    this.rafId = requestAnimationFrame(this.frame)
  }

  private frame = (now: number): void => {
    this.rafId = null
    const delta = Math.max(0, Math.min(MAX_FRAME_TIME, (now - this.last) / 1000))
    this.last = now
    try {
      if (!this.paused) {
        this.accumulator += delta
        while (this.accumulator >= STEP - EPSILON) {
          try {
            this.hooks.step(STEP)
          } catch (error) {
            // Discard the failed frame's time so a throwing step does not accumulate
            // a backlog, then surface the error to the caller.
            this.accumulator = 0
            throw error
          }
          this.accumulator -= STEP
        }
      }
    } finally {
      // Keep exactly one frame scheduled regardless of a step/render error.
      if (this.running) this.schedule()
    }
    const alpha = this.paused ? 1 : Math.min(1, this.accumulator / STEP)
    this.hooks.render(alpha, delta)
  }
}
