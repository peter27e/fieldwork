import { signal } from '../ui/signals';

export const SPEEDS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16] as const;

/**
 * Fixed-timestep accumulator, independent of frame rate.
 * Real time × speed is converted to whole simulation steps; the remainder is
 * carried to the next frame and exposed as `alpha` for render interpolation.
 */
export class SimClock {
  readonly paused = signal(false);
  readonly speedIndex = signal(SPEEDS.indexOf(1));
  readonly reverse = signal(false);
  private accumulator = 0;
  private pendingSingleSteps = 0;
  /** Upper bound on steps per frame, so a slow frame cannot snowball. */
  maxStepsPerFrame = 2000;

  get speed(): number {
    return SPEEDS[this.speedIndex.value] ?? 1;
  }

  /** Single steps requested but not yet taken (they are all taken in the next frame). */
  get pendingSteps(): number {
    return this.pendingSingleSteps;
  }

  singleStep(): void {
    this.paused.value = true;
    this.pendingSingleSteps++;
  }

  reset(): void {
    this.accumulator = 0;
    this.pendingSingleSteps = 0;
  }

  /**
   * Advance by `realSeconds` of wall-clock time. Returns the number of steps to take
   * (signed: negative when running in reverse) and the interpolation fraction.
   */
  advance(realSeconds: number, stepsPerSecond: number, canReverse: boolean): { steps: number; alpha: number } {
    const dir = this.reverse.peek() && canReverse ? -1 : 1;
    if (this.pendingSingleSteps > 0) {
      const n = this.pendingSingleSteps;
      this.pendingSingleSteps = 0;
      return { steps: dir * n, alpha: 1 };
    }
    if (this.paused.peek()) return { steps: 0, alpha: 1 };
    const dt = Math.min(realSeconds, 0.1);
    this.accumulator += dt * stepsPerSecond * this.speed;
    let steps = Math.floor(this.accumulator);
    this.accumulator -= steps;
    if (steps > this.maxStepsPerFrame) {
      steps = this.maxStepsPerFrame;
      this.accumulator = 0;
    }
    return { steps: dir * steps, alpha: this.accumulator };
  }
}
