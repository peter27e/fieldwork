import { describe, expect, it } from 'vitest';
import { QualityManager } from '../../src/app/quality';

const VSYNC_60 = 1000 / 60;

/**
 * Frame interval on a vsync-locked display with double buffering: a frame whose GPU work takes
 * `work` ms is shown at the next refresh, so the interval is a whole number of refresh periods.
 */
const vsynced =
  (period: number, work: (scale: number) => number) =>
  (scale: number): number =>
    period * Math.max(1, Math.ceil(work(scale) / period - 1e-9));

interface Sample {
  t: number;
  ms: number;
  scale: number;
}

/** Feed `seconds` of frames whose interval depends on the current render scale. */
function run(q: QualityManager, seconds: number, interval: (scale: number) => number): Sample[] {
  const out: Sample[] = [];
  let t = 0;
  while (t < seconds * 1000) {
    const scale = q.state.peek().renderScale;
    const ms = interval(scale);
    q.frame(ms);
    t += ms;
    out.push({ t, ms, scale });
  }
  return out;
}

describe('QualityManager (auto render scale)', () => {
  it('lowers the render scale while frames are slow, down to 0.5', () => {
    const q = new QualityManager('auto');
    run(q, 20, () => 40);
    expect(q.state.peek().renderScale).toBe(0.5);
  });

  it('never changes the render scale under a fixed preset', () => {
    const q = new QualityManager('high');
    run(q, 10, () => 40);
    run(q, 30, () => 5);
    expect(q.state.peek().renderScale).toBe(1);
  });

  it('recovers on a 120 Hz display once the load is gone', () => {
    const q = new QualityManager('auto');
    run(q, 5, () => 40);
    expect(q.state.peek().renderScale).toBeLessThan(1);
    run(q, 120, vsynced(1000 / 120, () => 3));
    expect(q.state.peek().renderScale).toBe(1);
  });

  it('recovers on a 60 Hz display, where frames never arrive faster than 16.7 ms', () => {
    const q = new QualityManager('auto');
    run(q, 5, () => 40);
    expect(q.state.peek().renderScale).toBeLessThan(1);
    // Light load: the frame waits for vsync at any scale, so the interval is exactly 1/60 s.
    run(q, 120, vsynced(VSYNC_60, () => 3));
    expect(q.state.peek().renderScale).toBe(1);
  });

  it('settles at the largest scale that holds 60 Hz and probes above it only rarely', () => {
    const q = new QualityManager('auto');
    // GPU-bound load, work ∝ pixels ∝ scale²: 22·0.85² = 15.9 ms fits a 16.7 ms refresh,
    // 22·0.9² = 17.8 ms does not, so 0.85 is the best scale that holds 60 fps.
    const interval = vsynced(VSYNC_60, (s) => 22 * s * s);
    run(q, 120, interval);
    const tail = run(q, 600, interval);
    const changes = tail.filter((x, i) => i > 0 && x.scale !== tail[i - 1]!.scale).length;
    const slowMs = tail.filter((x) => x.ms > VSYNC_60 + 1e-9).reduce((a, x) => a + x.ms, 0);
    const at085 = tail.filter((x) => x.scale === 0.85).reduce((a, x) => a + x.ms, 0);
    // A probe to 0.9 makes every frame miss a refresh (33.3 ms). The average then crosses the slow
    // threshold once 33.3 − 16.7·0.95ᵏ > 18.5, i.e. after k = 3 frames (0.1 s), and 800 ms later the
    // probe is reverted to 0.85: ≈ 0.9 s of slow frames per probe. After the first failures the
    // wait between probes sits at its 60 s cap, so 600 s hold about 10 probes: 20 changes and
    // ≈ 9 s of slow frames (1.5 % of the time). The bounds below allow at least twice that.
    expect(changes).toBeLessThanOrEqual(40);
    expect(slowMs / 600_000).toBeLessThan(0.05);
    expect(at085 / 600_000).toBeGreaterThan(0.9);
  });
});
