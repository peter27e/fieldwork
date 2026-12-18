import { describe, expect, it } from 'vitest';
import { FixedSteps } from '../../src/app/clock';
import { createPreview } from '../../src/modes/home/previews';

describe('FixedSteps', () => {
  it('takes ⌊rate·T⌋ steps over any frame partition of T', () => {
    const rate = 250;
    const T = 3;
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const partitions: number[][] = [
      Array<number>(Math.round(60 * T)).fill(1 / 60),
      Array<number>(Math.round(144 * T)).fill(1 / 144),
      Array<number>(Math.round(30 * T)).fill(1 / 30),
    ];
    // irregular frames (2–40 ms), the last one trimmed so the total is exactly T
    const irregular: number[] = [];
    let sum = 0;
    while (sum < T) {
      const dt = Math.min(0.002 + 0.038 * rnd(), T - sum);
      irregular.push(dt);
      sum += dt;
    }
    partitions.push(irregular);
    for (const frames of partitions) {
      const s = new FixedSteps(rate);
      let steps = 0;
      for (const dt of frames) steps += s.take(dt);
      // The carried fraction is in [0, 1), so the total is rate·T rounded down; rounding in the
      // running sum (≈ frames · ε · rate·T ≈ 1e-12 here) can only move it across an integer, i.e.
      // by one step.
      expect(Math.abs(steps - rate * T)).toBeLessThanOrEqual(1);
    }
  });

  it('never returns negative steps', () => {
    const s = new FixedSteps(100);
    expect(s.take(-0.5)).toBe(0);
    expect(s.take(0.015)).toBe(1);
  });
});

describe('home previews', () => {
  it('the Tensors preview turns the same way at 60 Hz and at 144 Hz', () => {
    const orientation = (hz: number): number[] => {
      const p = createPreview('tensors');
      for (let i = 0; i < 2 * hz; i++) p.update(1 / hz, i / hz, null);
      const body = p.scene.children[0]!; // the box (the arrow is the second child)
      const q = body.quaternion;
      return [q.x, q.y, q.z, q.w];
    };
    const a = orientation(60);
    const b = orientation(144);
    // Both runs should take 250 steps per second, so they may differ by one step (see FixedSteps).
    // One step turns the body by at most |ω|·h ≤ (|L|/I_min)·h = (3.0/0.4225)·0.004 = 0.028 rad,
    // which moves a unit quaternion by 2·sin(0.028/4) ≈ 0.014. q and −q are the same rotation.
    const d = (s: number): number => Math.hypot(...a.map((x, i) => x - s * b[i]!));
    expect(Math.min(d(1), d(-1))).toBeLessThanOrEqual(0.015);
  });
});
