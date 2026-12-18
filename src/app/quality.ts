import { signal, type Signal } from '../ui/signals';

export type QualityPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra';

export interface QualityState {
  preset: QualityPreset;
  /** Upper bound on the device pixel ratio used for rendering. */
  dprCap: number;
  /** Fraction of the capped resolution actually rendered (auto-scaled). */
  renderScale: number;
  /** Multiplier for simulation resolution (particle counts, grid sizes). */
  simScale: number;
  bloom: boolean;
}

const PRESETS: Record<Exclude<QualityPreset, 'auto'>, Omit<QualityState, 'preset' | 'renderScale'>> = {
  low: { dprCap: 1, simScale: 0.5, bloom: false },
  medium: { dprCap: 1.25, simScale: 0.75, bloom: true },
  high: { dprCap: 1.5, simScale: 1, bloom: true },
  ultra: { dprCap: 2, simScale: 2, bloom: true },
};

export const QUALITY_PRESETS: QualityPreset[] = ['auto', 'low', 'medium', 'high', 'ultra'];

function presetState(preset: QualityPreset): QualityState {
  const base = PRESETS[preset === 'auto' ? 'high' : preset];
  return { preset, renderScale: 1, ...base };
}

/** Frames slower than this (≈ 54 fps) clearly miss a 60 Hz display. */
const SLOW_MS = 18.5;
/** Frames faster than this (≈ 77 fps) show headroom directly; only displays above 60 Hz deliver them. */
const FAST_MS = 13;
/** Weight of the newest frame in the frame-time average: time constant 1/0.05 = 20 frames. */
const EMA_WEIGHT = 0.05;
/** Frames before the average has forgotten its 16.7 ms seed (0.95⁶⁰ ≈ 5 %). */
const WARMUP_FRAMES = 60;
const DROP_AFTER_MS = 800;
const RAISE_AFTER_MS = 3000;
const MAX_RAISE_WAIT_MS = 60_000;
/** A raise that has not made frames slow within this time is kept for good. */
const PROBE_MS = 5000;
const MIN_SCALE = 0.5;

/**
 * Quality settings plus automatic resolution scaling. In 'auto', the render scale follows
 * the measured frame time: it drops by 0.1 when frames take longer than SLOW_MS for a while,
 * and rises by 0.05 after a few seconds with headroom. Fixed presets keep the render scale at 1.
 *
 * Headroom is hard to see on a vsync-locked display: a 60 Hz screen never delivers frames faster
 * than 16.7 ms, however light the load. So frames at the display's own rate also count as
 * headroom, and a raise is a probe: if it makes frames slow, it is reverted (not dropped by the
 * usual 0.1) and the next probe waits twice as long, up to a minute. That keeps the scale at the
 * largest value that holds the display rate instead of oscillating around it.
 */
export class QualityManager {
  readonly state: Signal<QualityState>;
  private ema = 16.7;
  private frames = 0;
  /** Display refresh interval, estimated as the smallest frame-time average seen. */
  private refreshMs = Infinity;
  private slowFor = 0;
  private fastFor = 0;
  private raiseWait = RAISE_AFTER_MS;
  /** The last raise, while it is still on trial. */
  private probe: { from: number; age: number } | null = null;

  constructor(initial: QualityPreset = 'auto') {
    this.state = signal(presetState(initial));
  }

  setPreset(p: QualityPreset): void {
    this.slowFor = 0;
    this.fastFor = 0;
    this.raiseWait = RAISE_AFTER_MS;
    this.probe = null;
    this.state.value = presetState(p);
  }

  /** Smoothed frame rate (exponential moving average of the frame time, ~20 frames). */
  fps(): number {
    return 1000 / this.ema;
  }

  /** Feed the duration of the last frame in milliseconds. */
  frame(ms: number): void {
    if (!(ms > 0 && ms < 250)) return;
    this.ema += (ms - this.ema) * EMA_WEIGHT;
    if (++this.frames > WARMUP_FRAMES) this.refreshMs = Math.min(this.refreshMs, this.ema);
    const s = this.state.peek();
    if (s.preset !== 'auto') return;
    // At the display rate means within 10 % of the refresh interval: one missed refresh in the
    // ~20-frame average adds 5 % (0.05 · one period), so a single dropped frame still counts.
    const headroom = this.ema < Math.max(FAST_MS, 1.1 * this.refreshMs);
    if (this.ema > SLOW_MS) {
      this.slowFor += ms;
      this.fastFor = 0;
    } else if (headroom) {
      this.fastFor += ms;
      this.slowFor = 0;
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
    if (this.probe && (this.probe.age += ms) > PROBE_MS) {
      this.probe = null;
      this.raiseWait = RAISE_AFTER_MS;
    }
    if (this.slowFor > DROP_AFTER_MS && s.renderScale > MIN_SCALE) {
      let next = Math.max(MIN_SCALE, round2(s.renderScale - 0.1));
      if (this.probe) {
        next = this.probe.from;
        this.probe = null;
        this.raiseWait = Math.min(MAX_RAISE_WAIT_MS, 2 * this.raiseWait);
      }
      this.state.value = { ...s, renderScale: next };
      this.slowFor = 0;
    } else if (this.fastFor > this.raiseWait && s.renderScale < 1) {
      this.probe = { from: s.renderScale, age: 0 };
      this.state.value = { ...s, renderScale: Math.min(1, round2(s.renderScale + 0.05)) };
      this.fastFor = 0;
    }
  }
}

/** Render scales are multiples of 0.05; rounding keeps 0.9 − 0.1 from becoming 0.7999…. */
const round2 = (x: number): number => Math.round(x * 100) / 100;
